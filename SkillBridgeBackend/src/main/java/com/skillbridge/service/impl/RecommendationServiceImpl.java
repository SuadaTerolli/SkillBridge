package com.skillbridge.service.impl;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.openai.client.OpenAIClient;
import com.openai.models.chat.completions.ChatCompletion;
import com.openai.models.chat.completions.ChatCompletionCreateParams;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.skillbridge.service.RecommendationService;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.JobSkillRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.dto.request.RecommendationRequest;
import com.skillbridge.dto.response.JobResponse;
import com.skillbridge.dto.response.RecommendationResponse;
import com.skillbridge.dto.response.SkillResponse;
import com.skillbridge.model.Job;
import com.skillbridge.model.JobSkill;
import com.skillbridge.model.JobStatus;
import com.skillbridge.model.UserSkill;
import com.skillbridge.model.UserType;

import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class RecommendationServiceImpl implements RecommendationService {

    private final OpenAIClient openAIClient;
    private final JobRepository jobRepository;
    private final JobSkillRepository jobSkillRepository;
    private final UserSkillRepository userSkillRepository;
    private final SkillRepository skillRepository;

    @Value("${openai.model}")
    private String modelName;

    @Override
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public List<RecommendationResponse> getRecommendations(UUID userId, String userType, RecommendationRequest request) {
        int limit = (request.getLimit() != null && request.getLimit() > 0) ? request.getLimit() : 10;

        // Step 1 — User skills. Null-safe: a brand-new student with no
        // skills (and no row in user_skills) should still get a list of
        // open jobs back, just unranked. Previously a null userType
        // here NPE'd the whole endpoint and the recommendations page
        // looked permanently empty.
        List<String> skillNames = new ArrayList<>();
        if (userId != null && userType != null && !userType.isBlank()) {
            try {
                UserType ut = UserType.valueOf(userType.toUpperCase());
                List<UserSkill> userSkills =
                    userSkillRepository.findAllByUserIdAndUserType(userId, ut);
                skillNames = userSkills.stream()
                    .map(us -> skillRepository.findById(us.getId().getSkillId())
                        .map(s -> s.getName()).orElse(null))
                    .filter(Objects::nonNull)
                    .collect(Collectors.toList());
            } catch (IllegalArgumentException badType) {
                log.warn("getRecommendations: unknown userType '{}' — falling back to no-skill ranking",
                    userType);
            } catch (Exception ex) {
                log.warn("getRecommendations: user-skill lookup failed — {}",
                    ex.getMessage());
            }
        }
        log.info("getRecommendations: userId={} userType={} skills={} useAi={}",
            userId, userType, skillNames.size(), request.getUseAi());

        // Step 2 — Candidate jobs
        // User wants the recommendations page to rank ONLY OPEN jobs
        // (jobs the worker could actually apply to right now). Hidden:
        // IN_PROGRESS / COMPLETED / CANCELLED. The deadline filter is
        // deliberately NOT applied here for the same reason as
        // listPublicJobs — past-deadline OPEN jobs still rank usefully
        // so the worker doesn't lose visibility of them.
        List<Job> candidateJobs = jobRepository.findAll().stream()
            .filter(j -> j.getStatus() == JobStatus.OPEN)
            .collect(Collectors.toList());

        if (request.getCity() != null && !request.getCity().isBlank()) {
            String lc = request.getCity().toLowerCase();
            candidateJobs = candidateJobs.stream()
                .filter(j -> j.getJobCity() != null && j.getJobCity().toLowerCase().contains(lc))
                .collect(Collectors.toList());
        }
        if (request.getWageType() != null && !request.getWageType().isBlank()) {
            String wt = request.getWageType().toUpperCase();
            candidateJobs = candidateJobs.stream()
                .filter(j -> j.getWageType() != null && j.getWageType().name().equals(wt))
                .collect(Collectors.toList());
        }
        if (request.getMinWage() != null) {
            candidateJobs = candidateJobs.stream()
                .filter(j -> j.getWageAmount() != null && j.getWageAmount().compareTo(request.getMinWage()) >= 0)
                .collect(Collectors.toList());
        }
        if (request.getBusinessName() != null && !request.getBusinessName().isBlank()) {
            String lc = request.getBusinessName().toLowerCase();
            candidateJobs = candidateJobs.stream()
                .filter(j -> j.getBusiness().getBusinessName() != null
                    && j.getBusiness().getBusinessName().toLowerCase().contains(lc))
                .collect(Collectors.toList());
        }
        if (request.getSkillIds() != null && !request.getSkillIds().isEmpty()) {
            Set<UUID> matching = new HashSet<>(
                jobRepository.findJobIdsHavingAllSkills(request.getSkillIds(), request.getSkillIds().size()));
            candidateJobs = candidateJobs.stream()
                .filter(j -> matching.contains(j.getId()))
                .collect(Collectors.toList());
        }

        if (candidateJobs.isEmpty()) {
            return List.of();
        }

        // Build a lookup map for fast access later
        Map<UUID, Job> jobById = candidateJobs.stream()
            .collect(Collectors.toMap(Job::getId, j -> j));

        // ── Quick-rank fast path ─────────────────────────────────────────
        // The recommendations page calls this with useAi=false on initial
        // load so the user sees results in ~50 ms instead of waiting 3–5 s
        // for OpenAI. The page then offers a "Rank with AI" button that
        // re-runs the request with useAi=true.
        if (request.getUseAi() != null && !request.getUseAi()) {
            return quickRank(candidateJobs, skillNames, limit);
        }

        // Step 3 — Build OpenAI prompt
        ObjectMapper mapper = new ObjectMapper();
        List<Map<String, Object>> jobSummaries = new ArrayList<>();
        for (Job job : candidateJobs) {
            List<JobSkill> jobSkillList = jobSkillRepository.findAllByIdJobId(job.getId());
            List<Map<String, Object>> skills = new ArrayList<>();
            for (JobSkill js : jobSkillList) {
                skillRepository.findById(js.getId().getSkillId()).ifPresent(skill -> {
                    Map<String, Object> skillEntry = new LinkedHashMap<>();
                    skillEntry.put("name", skill.getName());
                    skillEntry.put("isRequired", Boolean.TRUE.equals(js.getIsRequired()));
                    skills.add(skillEntry);
                });
            }
            Map<String, Object> summary = new LinkedHashMap<>();
            summary.put("id", job.getId().toString());
            summary.put("title", job.getTitle());
            summary.put("city", job.getJobCity());
            summary.put("wageType", job.getWageType() != null ? job.getWageType().name() : null);
            summary.put("wageAmount", job.getWageAmount());
            summary.put("skills", skills);
            jobSummaries.add(summary);
        }

        // Step 4 — Call OpenAI and parse
        try {
            String jobsJson = mapper.writeValueAsString(jobSummaries);
            String systemMsg = "You are a job recommendation engine. Given a user's skills and a list of job postings, " +
                "rank the jobs from most to least suitable for this user. Return ONLY a JSON array of objects in this " +
                "exact format: [{\"jobId\": \"uuid\", \"score\": 95, \"reason\": \"brief explanation\"}]. " +
                "Include all jobs in the response, ranked best first.";
            String userMsg = "User skills: " + String.join(", ", skillNames) + ". Jobs: " + jobsJson;

            ChatCompletionCreateParams params = new ChatCompletionCreateParams.Builder()
                .model(modelName)
                .addSystemMessage(systemMsg)
                .addUserMessage(userMsg)
                .build();

            ChatCompletion completion = openAIClient.chat().completions().create(params);
            String content = completion.choices().get(0).message().content().orElse("[]");

            // Strip markdown code fences if present
            String jsonContent = content.trim();
            if (jsonContent.startsWith("```")) {
                jsonContent = jsonContent.replaceAll("(?s)```[a-z]*\\s*", "").trim();
                if (jsonContent.endsWith("```")) {
                    jsonContent = jsonContent.substring(0, jsonContent.lastIndexOf("```")).trim();
                }
            }

            List<Map<String, Object>> ranked = mapper.readValue(jsonContent, new TypeReference<>() {});

            List<RecommendationResponse> result = new ArrayList<>();
            int rank = 1;
            for (Map<String, Object> entry : ranked) {
                String jobIdStr = (String) entry.get("jobId");
                if (jobIdStr == null) continue;
                UUID jobId;
                try {
                    jobId = UUID.fromString(jobIdStr);
                } catch (IllegalArgumentException e) {
                    continue;
                }
                Job job = jobById.get(jobId);
                if (job == null) continue;

                int score = entry.get("score") instanceof Number
                    ? ((Number) entry.get("score")).intValue() : 0;
                String reason = entry.get("reason") instanceof String
                    ? (String) entry.get("reason") : "";

                result.add(RecommendationResponse.builder()
                    .rank(rank++)
                    .job(buildJobResponse(job))
                    .matchScore(score)
                    .explanation(reason)
                    .build());

                if (result.size() >= limit) break;
            }
            return result;

        } catch (Exception e) {
            log.error("OpenAI recommendation failed, falling back to unranked results: {}", e.getMessage());
            return candidateJobs.stream()
                .limit(limit)
                .map(job -> RecommendationResponse.builder()
                    .rank(0)
                    .job(buildJobResponse(job))
                    .matchScore(0)
                    .explanation("Ranking unavailable")
                    .build())
                .collect(Collectors.toList());
        }
    }

    /**
     * Fast skill-overlap ranker — no OpenAI call, runs in tens of ms.
     *
     * <p>Scoring per job:
     * <ul>
     *   <li>+3 points for each required skill the user has</li>
     *   <li>+1 point for each nice-to-have skill the user has</li>
     *   <li>−2 points for each required skill the user is missing</li>
     * </ul>
     * The raw score is normalised to a 0–100 matchScore relative to the
     * best-scoring job in the candidate set so the pill on every card
     * stays comparable.
     *
     * <p>Jobs with no skills attached fall through with score 50 (we have
     * no signal — neutral) and rank by recency.
     */
    private List<RecommendationResponse> quickRank(List<Job> candidateJobs,
                                                    List<String> userSkillNames,
                                                    int limit) {
        Set<String> userSkillSet = userSkillNames.stream()
            .filter(Objects::nonNull)
            .map(s -> s.toLowerCase().trim())
            .collect(Collectors.toSet());

        // Pre-fetch each job's skills once and cache the (matched, missing) pair
        // so we don't double-fetch when building the response.
        Map<UUID, int[]> scoreByJob = new HashMap<>();
        Map<UUID, List<String>> matchedByJob = new HashMap<>();
        int bestScore = 0;
        for (Job job : candidateJobs) {
            List<JobSkill> jobSkillList = jobSkillRepository.findAllByIdJobId(job.getId());
            int matchedRequired = 0, missingRequired = 0, matchedNice = 0;
            List<String> matchedNames = new ArrayList<>();
            for (JobSkill js : jobSkillList) {
                String skillName = skillRepository.findById(js.getId().getSkillId())
                    .map(s -> s.getName().toLowerCase().trim()).orElse(null);
                if (skillName == null) continue;
                boolean userHas = userSkillSet.contains(skillName);
                if (Boolean.TRUE.equals(js.getIsRequired())) {
                    if (userHas) { matchedRequired++; matchedNames.add(skillName); }
                    else missingRequired++;
                } else {
                    if (userHas) { matchedNice++; matchedNames.add(skillName); }
                }
            }
            int raw = matchedRequired * 3 + matchedNice - missingRequired * 2;
            // Bias toward not-completely-empty jobs so brand-new jobs with no
            // skills don't dominate. 50 + raw keeps everything positive.
            int score = 50 + raw;
            if (score > bestScore) bestScore = score;
            scoreByJob.put(job.getId(), new int[]{ score, matchedRequired, matchedNice, missingRequired });
            matchedByJob.put(job.getId(), matchedNames);
        }

        // Stable order: best score first, fall back to newest deadline.
        candidateJobs.sort((a, b) -> {
            int diff = scoreByJob.get(b.getId())[0] - scoreByJob.get(a.getId())[0];
            if (diff != 0) return diff;
            if (a.getDeadline() == null && b.getDeadline() == null) return 0;
            if (a.getDeadline() == null) return 1;
            if (b.getDeadline() == null) return -1;
            return b.getDeadline().compareTo(a.getDeadline());
        });

        // Build responses, normalising matchScore to 0–100 against bestScore.
        List<RecommendationResponse> out = new ArrayList<>();
        int rank = 1;
        for (Job job : candidateJobs) {
            int[] sc = scoreByJob.get(job.getId());
            int matchScore = bestScore > 0
                ? (int) Math.min(100, Math.round((sc[0] / (double) Math.max(1, bestScore)) * 100))
                : 50;
            int matchedRequired = sc[1];
            int matchedNice = sc[2];
            int missingRequired = sc[3];
            String reason;
            List<String> matched = matchedByJob.getOrDefault(job.getId(), List.of());
            if (matchedRequired == 0 && matchedNice == 0) {
                reason = missingRequired > 0
                    ? "No skill matches yet — this job is asking for skills not on your profile."
                    : "No required skills listed — this is an open match.";
            } else {
                StringBuilder sb = new StringBuilder("You match ");
                sb.append(matched.size()).append(" skill").append(matched.size() == 1 ? "" : "s");
                if (!matched.isEmpty()) {
                    sb.append(": ");
                    sb.append(String.join(", ",
                        matched.subList(0, Math.min(3, matched.size()))));
                }
                if (missingRequired > 0) {
                    sb.append(". Missing ").append(missingRequired).append(" required.");
                } else {
                    sb.append('.');
                }
                reason = sb.toString();
            }

            out.add(RecommendationResponse.builder()
                .rank(rank++)
                .job(buildJobResponse(job))
                .matchScore(matchScore)
                .explanation(reason)
                .build());
            if (out.size() >= limit) break;
        }
        return out;
    }

    private JobResponse buildJobResponse(Job job) {
        List<JobSkill> jobSkills;
        try {
            jobSkills = jobSkillRepository.findAllByIdJobId(job.getId());
        } catch (Exception ex) {
            log.warn("buildJobResponse: skill lookup failed for job {} — {}",
                job.getId(), ex.getMessage());
            jobSkills = java.util.Collections.emptyList();
        }
        List<SkillResponse> required = jobSkills.stream()
            .filter(js -> Boolean.TRUE.equals(js.getIsRequired()))
            .map(js -> skillRepository.findById(js.getId().getSkillId())
                .map(SkillResponse::fromEntity).orElse(null))
            .filter(Objects::nonNull)
            .collect(Collectors.toList());
        List<SkillResponse> niceToHave = jobSkills.stream()
            .filter(js -> !Boolean.TRUE.equals(js.getIsRequired()))
            .map(js -> skillRepository.findById(js.getId().getSkillId())
                .map(SkillResponse::fromEntity).orElse(null))
            .filter(Objects::nonNull)
            .collect(Collectors.toList());
        String businessName = null;
        String businessLogo = null;
        try {
            if (job.getBusiness() != null) {
                businessName = job.getBusiness().getBusinessName();
                businessLogo = job.getBusiness().getLogoUrl();
            }
        } catch (Exception ignore) { /* lazy proxy on an orphan FK */ }
        return JobResponse.fromEntity(job, businessName, businessLogo, required, niceToHave);
    }
}

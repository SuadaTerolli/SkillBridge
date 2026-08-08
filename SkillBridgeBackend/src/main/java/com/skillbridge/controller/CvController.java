package com.skillbridge.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.pdf.PdfWriter;
import com.openai.client.OpenAIClient;
import com.openai.models.chat.completions.ChatCompletion;
import com.openai.models.chat.completions.ChatCompletionCreateParams;
import com.skillbridge.component.UserTypeResolver;
import com.skillbridge.exception.BadRequestException;
import com.skillbridge.model.OtherUser;
import com.skillbridge.model.Skill;
import com.skillbridge.model.Student;
import com.skillbridge.model.UserSkill;
import com.skillbridge.model.UserType;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.SkillRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.UserSkillRepository;
import com.skillbridge.service.SupabaseAdminService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * CV generation endpoint.
 *
 * <p>POST /api/cv/generate accepts a free-text prompt from the user
 * (e.g. "make a CV for an event-management role, emphasising my
 * volunteering and music skills") and produces a downloadable PDF
 * resume on the fly.
 *
 * <p>Pipeline:
 * <ol>
 *   <li>Pull the caller's profile + skills from the database so the AI
 *       has accurate facts to ground the CV in.</li>
 *   <li>Hand the profile + prompt to OpenAI and ask it to return a
 *       structured JSON CV (summary, education, experience, skills,
 *       references). Strict JSON makes the PDF layout deterministic.</li>
 *   <li>Render the JSON into a one- or two-page PDF using the same
 *       OpenPDF library the project already uses for job-history
 *       exports.</li>
 *   <li>Stream the PDF bytes back as the response body. The frontend
 *       can either show it in a preview, kick off a download, or
 *       re-upload it through /api/uploads/cvs to persist it as the
 *       user's <code>cvUrl</code>.</li>
 * </ol>
 *
 * <p>Auth: required — anonymous callers can't generate a CV (the
 * profile-fetch step has nothing to ground on).
 */
@Slf4j
@RestController
@RequestMapping("/api/cv")
@RequiredArgsConstructor
public class CvController {

    private final OpenAIClient openAIClient;
    private final UserTypeResolver userTypeResolver;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final UserSkillRepository userSkillRepository;
    private final SkillRepository skillRepository;
    private final SupabaseAdminService supabaseAdminService;

    @Value("${openai.model}")
    private String modelName;

    @PostMapping("/generate")
    public ResponseEntity<Map<String, String>> generate(
            @RequestBody Map<String, Object> body,
            Authentication authentication) {
        UUID userId = (UUID) authentication.getPrincipal();
        String userType = userTypeResolver.resolveUserType(userId);
        if (userType == null) {
            throw new BadRequestException(
                "Sign in as a student or skilled user to generate a CV.");
        }
        String prompt = body != null && body.get("prompt") instanceof String
            ? ((String) body.get("prompt")).trim()
            : "";

        // ── Gather facts from the profile so the AI has something to
        // ground the CV in. A purely free-form prompt would invent
        // skills and dates; pinning it to the real profile keeps the
        // output honest.
        Map<String, Object> profileFacts = new LinkedHashMap<>();
        try {
            UserType ut = UserType.valueOf(userType.toUpperCase());
            if (ut == UserType.STUDENT) {
                Student s = studentRepository.findById(userId).orElse(null);
                if (s != null) {
                    profileFacts.put("firstName", s.getFirstName());
                    profileFacts.put("lastName", s.getLastName());
                    profileFacts.put("city", s.getCity());
                    profileFacts.put("country", s.getCountry());
                    profileFacts.put("bio", s.getBio());
                    profileFacts.put("universityName", s.getUniversityName());
                    profileFacts.put("fieldOfStudy", s.getFieldOfStudy());
                    profileFacts.put("degreeLevel", s.getDegreeLevel() != null
                        ? s.getDegreeLevel().name() : null);
                    profileFacts.put("enrollmentYear", s.getEnrollmentYear());
                    profileFacts.put("graduationYear", s.getGraduationYear());
                }
            } else if (ut == UserType.OTHER_USER) {
                OtherUser u = otherUserRepository.findById(userId).orElse(null);
                if (u != null) {
                    profileFacts.put("firstName", u.getFirstName());
                    profileFacts.put("lastName", u.getLastName());
                    profileFacts.put("city", u.getCity());
                    profileFacts.put("country", u.getCountry());
                    profileFacts.put("bio", u.getBio());
                    profileFacts.put("occupation", u.getOccupation());
                }
            }
            // Skills (works for both roles since user_skills is shared).
            List<String> skillNames = new ArrayList<>();
            for (UserSkill us : userSkillRepository
                    .findAllByUserIdAndUserType(userId, ut)) {
                Skill sk = skillRepository.findById(us.getId().getSkillId()).orElse(null);
                if (sk != null && sk.getName() != null) skillNames.add(sk.getName());
            }
            profileFacts.put("skills", skillNames);
        } catch (IllegalArgumentException badType) {
            log.warn("CV generate: unknown userType {}", userType);
        }

        // ── Ask OpenAI for a structured JSON CV. JSON-only output keeps
        // the PDF renderer below trivial.
        ObjectMapper mapper = new ObjectMapper();
        String factsJson;
        try {
            factsJson = mapper.writeValueAsString(profileFacts);
        } catch (Exception e) {
            factsJson = "{}";
        }
        String systemMsg = "You are a professional CV writer. Use ONLY the facts in "
            + "the user's profile JSON; do not invent employers, dates or schools. "
            + "Return STRICT JSON in this shape, with no markdown or commentary:\n"
            + "{\n  \"name\": string,\n  \"headline\": string (1 line),\n  "
            + "\"summary\": string (3-5 sentences),\n  "
            + "\"sections\": [ { \"title\": string, \"items\": [ string ] } ]\n}";
        String userMsg = "Profile facts:\n" + factsJson + "\n\nUser request:\n"
            + (prompt.isBlank() ? "Write a professional CV based on my profile."
                                 : prompt);

        ChatCompletionCreateParams params = new ChatCompletionCreateParams.Builder()
            .model(modelName)
            .addSystemMessage(systemMsg)
            .addUserMessage(userMsg)
            .build();

        JsonNode cv;
        try {
            ChatCompletion completion = openAIClient.chat().completions().create(params);
            String content = completion.choices().get(0).message().content().orElse("{}");
            // Strip ``` fences if the model adds them despite the prompt.
            String json = content.trim();
            if (json.startsWith("```")) {
                json = json.replaceAll("(?s)```[a-z]*\\s*", "").trim();
                if (json.endsWith("```")) {
                    json = json.substring(0, json.lastIndexOf("```")).trim();
                }
            }
            cv = mapper.readTree(json);
        } catch (Exception e) {
            log.error("CV generate: OpenAI call / parse failed — falling back to plain template: {}",
                e.getMessage());
            // Fallback: render a basic template from raw facts so the
            // user still gets a usable PDF even when OpenAI is down.
            cv = fallbackCvFromFacts(profileFacts, prompt, mapper);
        }

        byte[] pdfBytes = renderCvPdf(cv, profileFacts);

        // Upload to the cvs bucket using the SERVICE-ROLE key on the
        // backend — this bypasses Supabase Storage RLS, which was
        // rejecting browser-side uploads with "new row violates
        // row-level security policy". The returned URL is what the
        // frontend writes into the user's cvUrl column on save.
        String storagePath = userId + "/" + System.currentTimeMillis() + "-cv-ai.pdf";
        String publicUrl;
        try {
            publicUrl = supabaseAdminService.uploadToBucket(
                "cvs", storagePath, pdfBytes, "application/pdf");
        } catch (Exception ex) {
            log.error("CV generate: storage upload failed — {}", ex.toString());
            throw new RuntimeException(
                "Generated the CV, but uploading it to storage failed: "
                    + ex.getMessage(),
                ex);
        }

        Map<String, String> response = new LinkedHashMap<>();
        response.put("url", publicUrl);
        return ResponseEntity.ok(response);
    }

    private JsonNode fallbackCvFromFacts(Map<String, Object> facts,
                                          String prompt,
                                          ObjectMapper mapper) {
        Map<String, Object> root = new LinkedHashMap<>();
        String name = String.valueOf(facts.getOrDefault("firstName", "")) + " "
                    + String.valueOf(facts.getOrDefault("lastName", ""));
        root.put("name", name.trim().isEmpty() ? "Your Name" : name.trim());
        root.put("headline", String.valueOf(
            facts.getOrDefault("occupation",
                facts.getOrDefault("fieldOfStudy", "SkillBridge member"))));
        root.put("summary", prompt.isBlank()
            ? "Professional profile generated from SkillBridge data."
            : prompt);
        List<Map<String, Object>> sections = new ArrayList<>();
        Object skills = facts.get("skills");
        if (skills instanceof List<?> && !((List<?>) skills).isEmpty()) {
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("title", "Skills");
            s.put("items", skills);
            sections.add(s);
        }
        if (facts.get("universityName") != null) {
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("title", "Education");
            List<String> items = new ArrayList<>();
            items.add(String.valueOf(facts.get("universityName"))
                + (facts.get("fieldOfStudy") != null
                    ? " — " + facts.get("fieldOfStudy") : ""));
            s.put("items", items);
            sections.add(s);
        }
        root.put("sections", sections);
        return mapper.valueToTree(root);
    }

    /** Render the JSON CV into a single-page PDF using OpenPDF. */
    private byte[] renderCvPdf(JsonNode cv, Map<String, Object> facts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.A4, 48, 48, 56, 48);
        try {
            PdfWriter.getInstance(doc, out);
            doc.open();

            Font nameFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 22f, new Color(16, 5, 37));
            Font headlineFont = FontFactory.getFont(FontFactory.HELVETICA, 12f, new Color(255, 10, 108));
            Font contactFont = FontFactory.getFont(FontFactory.HELVETICA, 9f, new Color(80, 80, 95));
            Font sectionFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 13f, new Color(255, 10, 108));
            Font itemFont = FontFactory.getFont(FontFactory.HELVETICA, 11f, new Color(40, 40, 60));
            Font bodyFont = FontFactory.getFont(FontFactory.HELVETICA, 11f, new Color(40, 40, 60));

            String name = cv.path("name").asText("");
            String headline = cv.path("headline").asText("");
            String summary = cv.path("summary").asText("");

            Paragraph nameP = new Paragraph(name, nameFont);
            nameP.setSpacingAfter(2);
            doc.add(nameP);
            if (!headline.isEmpty()) {
                Paragraph hl = new Paragraph(headline, headlineFont);
                hl.setSpacingAfter(2);
                doc.add(hl);
            }

            String contactLine = String.join(" · ", contactBits(facts));
            if (!contactLine.isBlank()) {
                Paragraph c = new Paragraph(contactLine, contactFont);
                c.setSpacingAfter(14);
                doc.add(c);
            } else {
                doc.add(new Paragraph(" "));
            }

            if (!summary.isBlank()) {
                Paragraph s = new Paragraph(summary, bodyFont);
                s.setAlignment(Element.ALIGN_JUSTIFIED);
                s.setSpacingAfter(14);
                doc.add(s);
            }

            JsonNode sections = cv.path("sections");
            if (sections.isArray()) {
                for (JsonNode section : sections) {
                    String title = section.path("title").asText("");
                    if (!title.isBlank()) {
                        Paragraph t = new Paragraph(title.toUpperCase(), sectionFont);
                        t.setSpacingBefore(8);
                        t.setSpacingAfter(6);
                        doc.add(t);
                    }
                    JsonNode items = section.path("items");
                    if (items.isArray()) {
                        for (JsonNode item : items) {
                            String text = item.isTextual()
                                ? item.asText()
                                : item.toString();
                            Paragraph p = new Paragraph("• " + text, itemFont);
                            p.setIndentationLeft(8);
                            p.setSpacingAfter(3);
                            doc.add(p);
                        }
                    }
                }
            }

            Paragraph footer = new Paragraph(
                "Generated by SkillBridge AI on "
                    + OffsetDateTime.now()
                        .format(DateTimeFormatter.ofPattern("dd MMM yyyy")),
                FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 8f, new Color(160, 160, 180))
            );
            footer.setSpacingBefore(24);
            doc.add(footer);

            doc.close();
        } catch (Exception ex) {
            try { doc.close(); } catch (Exception ignore) { /* already closed */ }
            log.error("renderCvPdf failed", ex);
            throw new RuntimeException("Could not render CV PDF", ex);
        }
        return out.toByteArray();
    }

    private List<String> contactBits(Map<String, Object> facts) {
        List<String> bits = new ArrayList<>();
        Object city = facts.get("city");
        Object country = facts.get("country");
        if (city != null || country != null) {
            String loc = (city == null ? "" : String.valueOf(city))
                + ((city != null && country != null) ? ", " : "")
                + (country == null ? "" : String.valueOf(country));
            if (!loc.isBlank()) bits.add(loc);
        }
        return bits;
    }
}

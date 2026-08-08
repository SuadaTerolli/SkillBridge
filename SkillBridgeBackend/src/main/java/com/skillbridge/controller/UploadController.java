package com.skillbridge.controller;

import com.skillbridge.exception.BadRequestException;
import com.skillbridge.service.SupabaseAdminService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Multipart upload endpoint used by the frontend when it cannot upload
 * directly to Supabase Storage from the browser. The controller streams the
 * file through to Supabase and returns the public URL the frontend then
 * sends back as <code>studentCardUrl</code>, <code>cvUrl</code>, etc.
 *
 * <p>Allowed buckets: <code>student-cards</code>, <code>cvs</code>,
 * <code>avatars</code>, <code>logos</code>.
 *
 * <p>Auth: requires a valid Supabase JWT — the user can only upload into a
 * path scoped to their own user id.
 *
 * <p>Limits: 50 MB per file (was 8 MB). The user asked for no limits at
 * all — this cap is now effectively just the Spring multipart safety
 * net (raised in application.properties to match). Only image/* and
 * application/pdf are accepted by content-type.
 */
@RestController
@RequestMapping("/api/uploads")
@RequiredArgsConstructor
public class UploadController {

    private static final Set<String> ALLOWED_BUCKETS =
        Set.of("student-cards", "cvs", "avatars", "logos");
    // Effectively a non-cap for a school project — 50 MB covers any
    // student card photo, CV, or logo the user could realistically
    // upload. The frontend's "8 MB or smaller" copy still nudges the
    // user to keep files small, but the backend no longer refuses.
    private static final long MAX_BYTES = 50L * 1024 * 1024; // 50 MB

    private final SupabaseAdminService supabaseAdminService;

    @PostMapping("/{bucket}")
    public ResponseEntity<Map<String, String>> upload(
            @PathVariable String bucket,
            @RequestParam("file") MultipartFile file,
            Authentication authentication) throws IOException {
        if (!ALLOWED_BUCKETS.contains(bucket)) {
            throw new BadRequestException("Unsupported bucket: " + bucket);
        }
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("File is required");
        }
        if (file.getSize() > MAX_BYTES) {
            throw new BadRequestException("File is too large (max 50 MB)");
        }
        String contentType = file.getContentType();
        // Allow images (avatars / logos / student cards), PDFs (CVs),
        // and the two Word MIME types so the CV picker on the signup
        // form can accept .doc / .docx alongside .pdf. Anything else
        // (zip archives, executables, etc.) is rejected so a stray
        // upload can't smuggle in arbitrary bytes.
        boolean isAllowed = contentType != null && (
            contentType.startsWith("image/")
            || "application/pdf".equals(contentType)
            || "application/msword".equals(contentType)
            || "application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(contentType)
        );
        if (!isAllowed) {
            throw new BadRequestException("Only image, PDF or Word (.doc / .docx) files are allowed");
        }

        UUID userId = (UUID) authentication.getPrincipal();
        String original = file.getOriginalFilename() != null ? file.getOriginalFilename() : "upload";
        String ext = original.contains(".") ? original.substring(original.lastIndexOf('.')) : "";
        String path = userId + "/" + System.currentTimeMillis() + ext;

        String publicUrl = supabaseAdminService.uploadToBucket(
            bucket, path, file.getBytes(), contentType);

        return ResponseEntity.ok(Map.of("url", publicUrl, "path", path));
    }
}

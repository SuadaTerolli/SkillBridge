package com.skillbridge.service;

import java.util.UUID;

/**
 * Service for generating Word (.docx) job-history exports.
 *
 * Mirrors {@link PdfExportService} but produces a Microsoft Word document via
 * Apache POI XWPF. The same data set is used so both endpoints stay in sync.
 *
 *   GET /api/users/me/history/docx → bytes with content type
 *       application/vnd.openxmlformats-officedocument.wordprocessingml.document
 */
public interface DocxExportService {

    /**
     * Generate the user's completed-job history as a .docx file.
     *
     * @param userId   id of the user the document is for
     * @param userType "student", "other_user", or "business"
     * @return raw bytes of the .docx file
     */
    byte[] generateJobHistoryDocx(UUID userId, String userType);
}

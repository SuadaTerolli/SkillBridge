package com.skillbridge.service.impl;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.skillbridge.service.PdfExportService;
import com.skillbridge.repository.JobRepository;
import com.skillbridge.repository.StudentRepository;
import com.skillbridge.repository.OtherUserRepository;
import com.skillbridge.repository.BusinessRepository;
import com.skillbridge.model.Job;
import com.skillbridge.model.JobStatus;
import com.skillbridge.model.UserType;
import com.skillbridge.exception.NotFoundException;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.time.format.DateTimeFormatter;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class PdfExportServiceImpl implements PdfExportService {

    private final JobRepository jobRepository;
    private final StudentRepository studentRepository;
    private final OtherUserRepository otherUserRepository;
    private final BusinessRepository businessRepository;

    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("dd MMM yyyy");
    // Brand pink (#FF0062) for the table header — was navy blue. Light pink
    // tint (#FFE7EF) for the alternating row stripe so the table stays
    // readable while looking on-brand.
    private static final Color HEADER_BG  = new Color(0xFF, 0x00, 0x62);
    private static final Color ROW_ALT_BG = new Color(0xFF, 0xE7, 0xEF);

    /**
     * Annotated {@code @Transactional(readOnly = true)} so the Hibernate
     * session stays open while we walk each Job's lazy {@code business}
     * association below. Without this we get a
     * {@code LazyInitializationException: Could not initialize proxy …}
     * the moment we touch {@code job.getBusiness().getBusinessName()},
     * which is exactly the "Failed to generate PDF" 500 that admins were
     * hitting on the user-details download button. Read-only because we
     * never mutate anything during PDF rendering.
     */
    @Override
    @Transactional(readOnly = true)
    public byte[] generateJobHistoryPdf(UUID userId, String userType) {
        // Step 1 — Resolve user name
        String userName;
        boolean isBusiness = "business".equalsIgnoreCase(userType);
        if ("student".equalsIgnoreCase(userType)) {
            userName = studentRepository.findById(userId)
                .map(s -> s.getFirstName() + " " + s.getLastName())
                .orElseThrow(() -> new NotFoundException("Student not found"));
        } else if ("other_user".equalsIgnoreCase(userType)) {
            userName = otherUserRepository.findById(userId)
                .map(u -> u.getFirstName() + " " + u.getLastName())
                .orElseThrow(() -> new NotFoundException("User not found"));
        } else {
            userName = businessRepository.findById(userId)
                .map(b -> b.getBusinessName())
                .orElseThrow(() -> new NotFoundException("Business not found"));
        }

        // Step 2 — Fetch completed jobs
        List<Job> jobs = isBusiness
            ? jobRepository.findCompletedByBusinessId(userId, JobStatus.COMPLETED)
            : jobRepository.findCompletedByAssignedUserId(userId, JobStatus.COMPLETED);

        // Step 3 — Build PDF
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            Document document = new Document(PageSize.A4, 40, 40, 60, 50);
            PdfWriter.getInstance(document, baos);
            document.open();

            Font titleFont   = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 18, Font.BOLD, Color.BLACK);
            Font subFont     = FontFactory.getFont(FontFactory.HELVETICA, 10, Font.NORMAL, new Color(80, 80, 80));
            Font colHeadFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, Font.BOLD, Color.WHITE);
            Font cellFont    = FontFactory.getFont(FontFactory.HELVETICA, 9, Font.NORMAL, Color.BLACK);
            Font footerFont  = FontFactory.getFont(FontFactory.HELVETICA, 9, Font.ITALIC, new Color(80, 80, 80));

            // Title
            Paragraph title = new Paragraph("Job History — " + userName, titleFont);
            title.setAlignment(Element.ALIGN_CENTER);
            title.setSpacingAfter(4);
            document.add(title);

            // Generated date
            String today = OffsetDateTime.now().format(DATE_FMT);
            Paragraph dateP = new Paragraph("Generated: " + today, subFont);
            dateP.setAlignment(Element.ALIGN_CENTER);
            dateP.setSpacingAfter(16);
            document.add(dateP);

            // Table — 4 columns
            PdfPTable table = new PdfPTable(4);
            table.setWidthPercentage(100);
            table.setSpacingBefore(4);
            table.setSpacingAfter(12);
            table.setWidths(new float[]{3.5f, 2.5f, 2f, 2f});

            // Header row
            String col2 = isBusiness ? "Worker" : "Business";
            for (String header : new String[]{"Job Title", col2, "Completed Date", "Wage"}) {
                PdfPCell cell = new PdfPCell(new Phrase(header, colHeadFont));
                cell.setBackgroundColor(HEADER_BG);
                cell.setHorizontalAlignment(Element.ALIGN_CENTER);
                cell.setPadding(8);
                table.addCell(cell);
            }

            // Data rows
            for (int i = 0; i < jobs.size(); i++) {
                Job job = jobs.get(i);
                Color rowBg = (i % 2 == 0) ? Color.WHITE : ROW_ALT_BG;

                // Col 1: Job Title
                addCell(table, job.getTitle(), cellFont, rowBg, Element.ALIGN_LEFT);

                // Col 2: Business name (worker view) OR worker name (business view)
                String col2Value;
                if (isBusiness) {
                    col2Value = resolveAssignedUserName(job.getAssignedUserId(), job.getAssignedUserType());
                } else {
                    col2Value = job.getBusiness() != null ? job.getBusiness().getBusinessName() : "";
                }
                addCell(table, col2Value, cellFont, rowBg, Element.ALIGN_LEFT);

                // Col 3: Completed date
                String completedDate = job.getCompletedAt() != null
                    ? job.getCompletedAt().format(DATE_FMT) : "—";
                addCell(table, completedDate, cellFont, rowBg, Element.ALIGN_CENTER);

                // Col 4: Wage
                String wage = job.getWageAmount() != null && job.getWageType() != null
                    ? job.getWageAmount().toPlainString() + " " +
                      (job.getCurrency() != null ? job.getCurrency() : "EUR") +
                      " / " + job.getWageType().name().toLowerCase()
                    : "—";
                addCell(table, wage, cellFont, rowBg, Element.ALIGN_RIGHT);
            }

            document.add(table);

            // Footer
            Paragraph footer = new Paragraph(
                "Total completed jobs: " + jobs.size() + "   |   Generated by SkillBridge",
                footerFont);
            footer.setAlignment(Element.ALIGN_RIGHT);
            document.add(footer);

            document.close();
            return baos.toByteArray();

        } catch (Exception e) {
            throw new RuntimeException("Failed to generate PDF", e);
        }
    }

    private void addCell(PdfPTable table, String text, Font font, Color bg, int alignment) {
        PdfPCell cell = new PdfPCell(new Phrase(text != null ? text : "", font));
        cell.setBackgroundColor(bg);
        cell.setHorizontalAlignment(alignment);
        cell.setPadding(6);
        table.addCell(cell);
    }

    private String resolveAssignedUserName(UUID assignedUserId, UserType assignedUserType) {
        if (assignedUserId == null || assignedUserType == null) return "—";
        return switch (assignedUserType) {
            case STUDENT -> studentRepository.findById(assignedUserId)
                .map(s -> s.getFirstName() + " " + s.getLastName()).orElse("—");
            case OTHER_USER -> otherUserRepository.findById(assignedUserId)
                .map(u -> u.getFirstName() + " " + u.getLastName()).orElse("—");
            default -> "—";
        };
    }
}

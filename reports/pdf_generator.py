"""ReportLab PDF generator for SAHAAYA customer, assistant, and admin reports."""

from io import BytesIO
from xml.sax.saxutils import escape as xml_escape
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


NAVY = colors.HexColor("#0B1F3A")
SKY = colors.HexColor("#0EA5E9")
SKY_PALE = colors.HexColor("#F0F9FF")
BORDER = colors.HexColor("#CBD5E1")
SLATE = colors.HexColor("#475569")


def build_sahaaya_pdf(title, subtitle, generated_by, summary_pairs, table_headers, table_rows):
    """Build a polished Navy & Sky Blue SAHAAYA PDF report in memory."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=title,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "SahaayaTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=16,
        textColor=colors.white,
        spaceAfter=2,
    )
    tagline_style = ParagraphStyle(
        "SahaayaTagline",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        textColor=colors.HexColor("#BAE6FD"),
    )
    section_style = ParagraphStyle(
        "SahaayaSection",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=11.5,
        textColor=NAVY,
        spaceBefore=8,
        spaceAfter=6,
    )
    meta_style = ParagraphStyle(
        "SahaayaMeta",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        textColor=SLATE,
        spaceAfter=8,
    )
    cell_style = ParagraphStyle(
        "SahaayaCell",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        leading=10.5,
        textColor=colors.HexColor("#1E293B"),
    )

    elements = []

    # Navy brand header banner
    header_table = Table(
        [
            [
                Paragraph("SAHAAYA &mdash; " + xml_escape(str(title or "")), title_style),
            ],
            [
                Paragraph(
                    f"More Than Assistance, A Touch of Care. &bull; {xml_escape(str(subtitle or ''))}",
                    tagline_style,
                ),
            ],
        ],
        colWidths=[178 * mm],
    )
    header_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), NAVY),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("TOPPADDING", (0, 0), (0, 0), 10),
                ("BOTTOMPADDING", (0, -1), (0, -1), 10),
            ]
        )
    )
    elements.append(header_table)
    elements.append(Spacer(1, 6))

    timestamp = timezone.localtime().strftime("%Y-%m-%d %I:%M %p")
    elements.append(
        Paragraph(
            f"Generated for: <b>{xml_escape(str(generated_by or ''))}</b> &nbsp;|&nbsp; Generated at: {timestamp}",
            meta_style,
        )
    )

    # Summary KPI table
    if summary_pairs:
        elements.append(Paragraph("Summary Statistics", section_style))
        kpi_headers = [label for label, _ in summary_pairs]
        kpi_values = [str(val) for _, val in summary_pairs]
        col_w = 178 * mm / len(summary_pairs)
        kpi_table = Table([kpi_headers, kpi_values], colWidths=[col_w] * len(summary_pairs))
        kpi_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), SKY_PALE),
                    ("TEXTCOLOR", (0, 0), (-1, 0), NAVY),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, 0), 8),
                    ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 1), (-1, 1), 13),
                    ("TEXTCOLOR", (0, 1), (-1, 1), NAVY),
                    ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("GRID", (0, 0), (-1, -1), 0.6, BORDER),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        elements.append(kpi_table)
        elements.append(Spacer(1, 10))

    # Detailed records table
    elements.append(Paragraph("Detailed Records", section_style))
    if not table_rows:
        elements.append(Paragraph("No records recorded yet in this report scope.", meta_style))
    else:
        formatted_rows = [[xml_escape(str(h)) for h in table_headers]]
        for row in table_rows:
            formatted_rows.append([Paragraph(xml_escape(str(cell or "—")), cell_style) for cell in row])

        col_w = 178 * mm / len(table_headers)
        data_table = Table(formatted_rows, colWidths=[col_w] * len(table_headers), repeatRows=1)
        data_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), NAVY),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, 0), 8.5),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SKY_PALE]),
                    ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("LEFTPADDING", (0, 0), (-1, -1), 5),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        elements.append(data_table)

    doc.build(elements)
    pdf_bytes = buffer.getvalue()
    buffer.close()
    return pdf_bytes

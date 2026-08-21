"""PDF export of a CliniQ visit report using reportlab (no browser needed)."""
from __future__ import annotations

import io
from typing import Optional

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
    HRFlowable,
)


FOREST = colors.HexColor("#1D3D2E")
TERRACOTTA = colors.HexColor("#B2604C")
SAND = colors.HexColor("#F8F5EF")
INK = colors.HexColor("#1D3D2E")
MUTED = colors.HexColor("#7A8778")
BORDER = colors.HexColor("#D9D3C5")


def _styles():
    ss = getSampleStyleSheet()
    return {
        "h1": ParagraphStyle("h1", parent=ss["Heading1"], fontName="Helvetica-Bold",
                             fontSize=22, leading=26, textColor=FOREST, spaceAfter=4),
        "h2": ParagraphStyle("h2", parent=ss["Heading2"], fontName="Helvetica-Bold",
                             fontSize=12, leading=16, textColor=FOREST, spaceBefore=14, spaceAfter=6),
        "meta": ParagraphStyle("meta", parent=ss["Normal"], fontName="Helvetica",
                               fontSize=9, leading=12, textColor=MUTED),
        "body": ParagraphStyle("body", parent=ss["Normal"], fontName="Helvetica",
                               fontSize=10, leading=14, textColor=INK, alignment=TA_LEFT),
        "chip": ParagraphStyle("chip", parent=ss["Normal"], fontName="Helvetica-Bold",
                               fontSize=9, leading=12, textColor=colors.white),
        "small": ParagraphStyle("small", parent=ss["Normal"], fontName="Helvetica",
                                fontSize=8, leading=10, textColor=MUTED),
        "overlap": ParagraphStyle("overlap", parent=ss["Normal"], fontName="Helvetica-Oblique",
                                  fontSize=8, textColor=TERRACOTTA),
    }


def build_report_pdf(report: dict) -> bytes:
    """Return PDF bytes for a `generate_report` payload."""
    S = _styles()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=18 * mm, bottomMargin=18 * mm,
        title=f"CliniQ Visit Report",
    )
    story = []

    # Title
    story.append(Paragraph("CliniQ — Visit Report", S["h1"]))
    meta_bits = []
    if report.get("title"):
        meta_bits.append(f"<b>{report['title']}</b>")
    if report.get("patient_name"):
        meta_bits.append(f"Patient · {report['patient_name']}")
    if report.get("created_at"):
        meta_bits.append(f"Started · {report['created_at']}")
    if report.get("ended_at"):
        meta_bits.append(f"Ended · {report['ended_at']}")
    story.append(Paragraph(" &nbsp;·&nbsp; ".join(meta_bits) or "Consultation", S["meta"]))
    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER, spaceBefore=8, spaceAfter=6))

    # Speakers roster
    story.append(Paragraph("Speakers", S["h2"]))
    sp_rows = [["Speaker", "Label", "Samples", "First seen"]]
    for sp in report.get("speakers", []):
        sp_rows.append([
            sp.get("speaker_id", ""),
            sp.get("label", ""),
            str(sp.get("sample_count", 0)),
            (sp.get("first_seen_at") or "")[:19].replace("T", " "),
        ])
    if len(sp_rows) > 1:
        t = Table(sp_rows, colWidths=[25 * mm, 55 * mm, 25 * mm, 60 * mm])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), FOREST),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
            ("TOPPADDING", (0, 0), (-1, 0), 6),
            ("GRID", (0, 0), (-1, -1), 0.25, BORDER),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SAND]),
            ("TEXTCOLOR", (0, 1), (-1, -1), INK),
        ]))
        story.append(t)
    else:
        story.append(Paragraph("No speakers recorded.", S["small"]))

    # Timeline of speaker-join events
    tl = report.get("timeline") or []
    if tl:
        story.append(Paragraph("Speaker Timeline", S["h2"]))
        for ev in tl:
            when = (ev.get("at") or "")[:19].replace("T", " ")
            story.append(Paragraph(
                f"<font color='#7A8778'>#{ev.get('seq', '')} · {when}</font> "
                f"&nbsp; <b>{ev.get('label', '')}</b> joined the conversation.",
                S["body"],
            ))

    # Languages detected
    langs = report.get("languages_detected") or {}
    if langs:
        story.append(Paragraph("Languages Detected", S["h2"]))
        parts = [f"{code.title()} ({count})" for code, count in langs.items()]
        story.append(Paragraph(" &nbsp; · &nbsp; ".join(parts), S["body"]))

    # Grouped transcript
    story.append(Paragraph("Transcript — Grouped by Speaker", S["h2"]))
    for g in report.get("grouped_transcript") or []:
        header = f"<b>{g.get('label', g.get('speaker_id'))}</b> " \
                 f"<font size=8 color='#7A8778'>&nbsp;·&nbsp; {len(g.get('utterances', []))} utterance(s)</font>"
        story.append(Paragraph(header, S["body"]))
        story.append(HRFlowable(width="30%", thickness=0.4, color=BORDER, spaceBefore=2, spaceAfter=4))
        for u in g.get("utterances", []):
            marker = "  <font color='#B2604C'>[overlap]</font>" if u.get("overlap") else ""
            lang_tag = f" <font size=7 color='#7A8778'>[{u.get('language', '')}]</font>" if u.get("language") else ""
            story.append(Paragraph(
                f"<font size=8 color='#7A8778'>#{u.get('seq', '')}</font>&nbsp; "
                f"{(u.get('text') or '').replace('&', '&amp;').replace('<', '&lt;')}"
                f"{lang_tag}{marker}",
                S["body"],
            ))
        story.append(Spacer(1, 6))

    # Footer
    story.append(HRFlowable(width="100%", thickness=0.4, color=BORDER, spaceBefore=12, spaceAfter=4))
    story.append(Paragraph(
        f"Generated {report.get('generated_at', '')} · CliniQ diarization v1 · Resemblyzer + Whisper",
        S["small"],
    ))

    doc.build(story)
    buf.seek(0)
    return buf.read()

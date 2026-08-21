"""Printable prescription PDF generator (reportlab)."""
from __future__ import annotations

import io
from datetime import datetime, timezone

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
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
                             fontSize=24, leading=28, textColor=FOREST, spaceAfter=2),
        "sub": ParagraphStyle("sub", parent=ss["Normal"], fontName="Helvetica",
                              fontSize=10, leading=14, textColor=MUTED),
        "h2": ParagraphStyle("h2", parent=ss["Heading2"], fontName="Helvetica-Bold",
                             fontSize=11, leading=15, textColor=FOREST, spaceBefore=14, spaceAfter=6),
        "body": ParagraphStyle("body", parent=ss["Normal"], fontName="Helvetica",
                               fontSize=10, leading=14, textColor=INK),
        "big":  ParagraphStyle("big", parent=ss["Normal"], fontName="Helvetica-Bold",
                               fontSize=12, leading=16, textColor=INK),
        "small": ParagraphStyle("small", parent=ss["Normal"], fontName="Helvetica",
                                fontSize=8, leading=11, textColor=MUTED),
    }


def build_rx_pdf(rx: dict) -> bytes:
    S = _styles()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=18 * mm, bottomMargin=18 * mm,
        title="Prescription",
    )
    story = []

    # Header row: clinic mark + Rx number
    story.append(Paragraph("<b>Rx</b> — CliniQ Prescription", S["h1"]))
    meta = []
    if rx.get("doctor_name"):
        meta.append(f"<b>Dr.</b> {rx['doctor_name']}")
    if rx.get("clinic_name"):
        meta.append(rx["clinic_name"])
    meta.append(f"Rx {rx.get('id', '')}")
    story.append(Paragraph(" &nbsp;·&nbsp; ".join(meta), S["sub"]))
    story.append(HRFlowable(width="100%", thickness=0.6, color=BORDER, spaceBefore=8, spaceAfter=8))

    # Patient block
    p_bits = []
    if rx.get("patient_name"):
        p_bits.append(f"<b>Patient</b> · {rx['patient_name']}")
    if rx.get("patient_key"):
        p_bits.append(f"PID · {rx['patient_key'].upper()}")
    when = rx.get("created_at") or datetime.now(timezone.utc).isoformat()
    p_bits.append(f"Date · {when[:10]}")
    story.append(Paragraph(" &nbsp;·&nbsp; ".join(p_bits), S["big"]))

    if rx.get("diagnosis"):
        story.append(Paragraph(f"<b>Diagnosis:</b> {rx['diagnosis']}", S["body"]))

    # Meds table
    story.append(Paragraph("Medications", S["h2"]))
    meds = rx.get("meds") or []
    if not meds:
        story.append(Paragraph("<i>No medications listed.</i>", S["small"]))
    else:
        rows = [["#", "Medication", "Dose", "Frequency", "Duration", "Note"]]
        for i, m in enumerate(meds, 1):
            rows.append([
                str(i),
                m.get("name", ""),
                m.get("dose", ""),
                m.get("frequency", ""),
                m.get("duration", ""),
                m.get("note", ""),
            ])
        t = Table(rows, colWidths=[8*mm, 45*mm, 22*mm, 30*mm, 25*mm, 40*mm])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0,0), (-1,0), FOREST),
            ("TEXTCOLOR",  (0,0), (-1,0), colors.white),
            ("FONTNAME",   (0,0), (-1,0), "Helvetica-Bold"),
            ("FONTSIZE",   (0,0), (-1,-1), 9),
            ("BOTTOMPADDING", (0,0), (-1,0), 6),
            ("TOPPADDING",    (0,0), (-1,0), 6),
            ("GRID", (0,0), (-1,-1), 0.25, BORDER),
            ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, SAND]),
            ("TEXTCOLOR", (0,1), (-1,-1), INK),
            ("VALIGN", (0,0), (-1,-1), "MIDDLE"),
        ]))
        story.append(t)

    # Instructions
    if rx.get("instructions"):
        story.append(Paragraph("Instructions", S["h2"]))
        story.append(Paragraph(rx["instructions"].replace("\n", "<br/>"), S["body"]))

    # Follow-up
    if rx.get("follow_up"):
        story.append(Paragraph("Follow-up", S["h2"]))
        story.append(Paragraph(rx["follow_up"], S["body"]))

    # Signature
    story.append(Spacer(1, 28))
    story.append(HRFlowable(width="40%", thickness=0.4, color=BORDER, spaceBefore=2, spaceAfter=4))
    sig = rx.get("doctor_name") or "Attending Physician"
    story.append(Paragraph(f"<b>{sig}</b>", S["body"]))
    story.append(Paragraph("Signature", S["small"]))

    # Footer
    story.append(HRFlowable(width="100%", thickness=0.4, color=BORDER, spaceBefore=18, spaceAfter=4))
    story.append(Paragraph(
        "Generated by CliniQ — This prescription is issued from a diarized doctor–patient consultation.",
        S["small"]
    ))

    doc.build(story)
    buf.seek(0)
    return buf.read()

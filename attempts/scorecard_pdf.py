"""
Student Assessment Scorecard & Official Statement of Marks PDF Service.

Powered by PyMuPDF Story + the exact shared rendering pipeline from `papers/pdf_export.py`
(`ExamPaperPdfService._render_text_to_html`, `sanitize_latex_text`, MathJax vector SVG,
Phase 1 HTML/Unicode fallback, `ExamPaperDocxService` block/table/caption helpers, and
friendly proficiency tier labels).

Guarantees full parity across Math, Physics, Chemistry (`\\ce{...}`), Biology, Accounting
tables, Match-the-Following tables, SMILES/Cladogram/Map Work, diagrams, case-study
passages, and regional Unicode scripts (Hindi, Sanskrit, Gujarati, Urdu/Arabic RTL).
"""

from __future__ import annotations

import gc
import hashlib
import html
import os
import re
import tempfile
from decimal import Decimal
from typing import Any, Dict, List, Optional

import pymupdf
from django.utils import timezone

from papers.docx_export import ExamPaperDocxService
from papers.pdf_export import ExamPaperPdfService, format_friendly_version_name


def escape_pdf_text(text: Any) -> str:
    """HTML-escape plain text cleanly while preserving Unicode scripts & symbols."""
    if text is None:
        return ""
    s = re.sub(r"[ \t]+", " ", str(text)).strip()
    return html.escape(s)


# Number to Words Converter for official marksheet statements
ONES = [
    "ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE",
    "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN",
    "EIGHTEEN", "NINETEEN",
]
TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"]


def int_to_words(n: int) -> str:
    if n < 0:
        return "MINUS " + int_to_words(-n)
    if n < 20:
        return ONES[n]
    if n < 100:
        rem = n % 10
        return TENS[n // 10] + (" " + ONES[rem] if rem else "")
    if n < 1000:
        rem = n % 100
        return ONES[n // 100] + " HUNDRED" + (" AND " + int_to_words(rem) if rem else "")
    return str(n)


def marks_to_words(marks: float | Decimal | None) -> str:
    """Converts a numerical mark into official uppercase words, e.g. 4.0 -> 'FOUR', 8.5 -> 'EIGHT POINT FIVE'."""
    if marks is None:
        return "ZERO"
    m_f = round(float(marks), 2)
    int_p = int(m_f)
    dec_p = round((m_f - int_p) * 10)
    int_str = int_to_words(int_p)
    if dec_p > 0:
        dec_str = ONES[dec_p] if dec_p < 20 else str(dec_p)
        return f"{int_str} POINT {dec_str}"
    return int_str


def compute_board_grade(percentage: Optional[float]) -> tuple[str, str]:
    """
    Computes official Gujarat Board (GSEB) / CBSE standard grade band and classification.
    Returns (grade_code, result_status_description).
    """
    if percentage is None:
        return ("—", "UNDER EVALUATION")
    pct = round(percentage, 2)
    if pct >= 91.0:
        return ("A1", "QUALIFIED - FIRST CLASS WITH DISTINCTION (OUTSTANDING)")
    if pct >= 81.0:
        return ("A2", "QUALIFIED - FIRST CLASS WITH DISTINCTION (EXCELLENT)")
    if pct >= 71.0:
        return ("B1", "QUALIFIED - FIRST CLASS WITH DISTINCTION (VERY GOOD)")
    if pct >= 61.0:
        return ("B2", "QUALIFIED - FIRST CLASS (GOOD)")
    if pct >= 51.0:
        return ("C1", "QUALIFIED - SECOND CLASS (ABOVE AVERAGE)")
    if pct >= 41.0:
        return ("C2", "QUALIFIED - SECOND CLASS (AVERAGE)")
    if pct >= 33.0:
        return ("D", "QUALIFIED - PASS CLASS")
    return ("E1", "ELIGIBLE FOR IMPROVEMENT")


SCORECARD_CSS = """
* {
    box-sizing: border-box;
}
body {
    font-size: 7.4pt;
    line-height: 1.32;
    color: #0f172a;
    margin: 0;
    padding: 0;
}
.hdr {
    text-align: center;
    border-bottom: 1.2pt solid #0f172a;
    padding-bottom: 4pt;
    margin-bottom: 5pt;
}
.school-name {
    font-size: 12pt;
    font-weight: bold;
    color: #0f172a;
    letter-spacing: 0.4pt;
    text-transform: uppercase;
    margin: 0 0 1.5pt 0;
}
.cert-sub {
    font-size: 9pt;
    font-weight: bold;
    color: #1e293b;
    margin: 0 0 1pt 0;
}
.cert-small {
    font-size: 6.4pt;
    font-weight: bold;
    color: #334155;
    letter-spacing: 0.3pt;
    margin: 0 0 1.5pt 0;
}
.cert-type {
    font-size: 7.6pt;
    font-weight: bold;
    color: #0f172a;
    margin: 0;
}
.board-tbl {
    width: 100%;
    border-collapse: collapse;
    border: 1pt solid #1e293b;
    margin-bottom: 5pt;
}
.board-tbl th,
.board-tbl td {
    border: 0.45pt solid #64748b;
    padding: 2.2pt 3.5pt;
    vertical-align: middle;
}
.lbl-cell {
    background-color: #f1f5f9;
    font-size: 5.9pt;
    font-weight: bold;
    color: #334155;
    text-transform: uppercase;
}
.val-cell {
    font-size: 7.4pt;
    font-weight: bold;
    color: #0f172a;
}
.c { text-align: center; }
.l { text-align: left; }
.r { text-align: right; }
.sum-row-1 {
    background-color: #f8fafc;
    font-size: 6.9pt;
    font-weight: bold;
    color: #0f172a;
    text-align: center;
}
.sum-row-2 {
    background-color: #f1f5f9;
    font-size: 6.9pt;
    font-weight: bold;
    color: #0f172a;
    text-align: center;
}
.marks-tbl {
    width: 100%;
    border-collapse: collapse;
    border: 1pt solid #1e293b;
    margin-bottom: 5pt;
}
.marks-tbl th {
    background-color: #f1f5f9;
    border: 0.45pt solid #64748b;
    padding: 2.5pt 3pt;
    font-size: 6.2pt;
    font-weight: bold;
    color: #0f172a;
    text-transform: uppercase;
    vertical-align: middle;
}
.marks-tbl td {
    border: 0.4pt solid #64748b;
    padding: 2.5pt 3.2pt;
    vertical-align: top;
    font-size: 7.1pt;
    color: #0f172a;
}
.zebra td {
    background-color: #f8fafc;
}
.grand-total td {
    background-color: #f1f5f9;
    border-top: 1pt solid #1e293b;
    font-weight: bold;
    font-size: 7pt;
    color: #0f172a;
    vertical-align: middle;
    padding: 3pt;
}
.q-stem {
    font-size: 7.1pt;
    line-height: 1.35;
    color: #0f172a;
    margin-bottom: 2pt;
}
.q-resp {
    font-size: 6.8pt;
    line-height: 1.32;
    color: #0f172a;
    margin-bottom: 1.5pt;
}
.q-resp-empty {
    font-size: 6.7pt;
    font-style: italic;
    color: #64748b;
    margin-bottom: 1.5pt;
}
.q-key {
    font-size: 6.6pt;
    line-height: 1.3;
    color: #334155;
    margin-top: 1.2pt;
}
.q-feedback {
    font-size: 6.4pt;
    line-height: 1.28;
    color: #475569;
    margin-top: 1pt;
}
.q-neg {
    font-size: 6.2pt;
    color: #842029;
    font-weight: bold;
}
.case-box {
    border-left: 2pt solid #0284c7;
    background-color: #f0f9ff;
    padding: 2.5pt 5pt;
    margin: 2pt 0 2.5pt 0;
    font-size: 6.4pt;
    font-style: italic;
    color: #0f172a;
}
.diagram-wrap {
    text-align: center;
    margin: 2.5pt 0;
}
.diagram-frame-tbl {
    margin: 0 auto;
    border-collapse: collapse;
}
.diagram-frame-tbl td {
    border: 0.5pt solid #cbd5e1;
    padding: 2pt;
    text-align: center;
}
.diagram-caption {
    font-size: 6pt;
    font-style: italic;
    color: #475569;
    margin-top: 1pt;
}
.data-table {
    width: 98%;
    border-collapse: collapse;
    margin: 2pt 0;
    font-size: 6.3pt;
}
.data-table th {
    background-color: #f1f5f9;
    border: 0.4pt solid #94a3b8;
    padding: 1.8pt 3pt;
    font-weight: bold;
    color: #000000;
}
.data-table td {
    border: 0.4pt solid #cbd5e1;
    padding: 1.6pt 3pt;
    color: #000000;
}
.special-box {
    border: 0.5pt solid #cbd5e1;
    background-color: #f8fafc;
    padding: 2.5pt 4pt;
    margin: 2pt 0;
    font-size: 6.4pt;
}
.code-box {
    border: 0.5pt solid #cbd5e1;
    background-color: #f1f5f9;
    padding: 2.5pt 4pt;
    margin: 2pt 0;
    font-family: monospace;
    font-size: 6.2pt;
    white-space: pre-wrap;
}
.legend-box {
    width: 100%;
    border-collapse: collapse;
    border: 0.6pt solid #94a3b8;
    background-color: #f8fafc;
    margin-bottom: 5pt;
}
.legend-box td {
    padding: 2.2pt 4pt;
    font-size: 6pt;
    color: #334155;
    border: none;
}
.sig-tbl {
    width: 100%;
    border-collapse: collapse;
    border: 0.8pt solid #1e293b;
}
.sig-tbl th {
    background-color: #f1f5f9;
    border: 0.45pt solid #64748b;
    padding: 2.2pt 3pt;
    font-size: 6.5pt;
    font-weight: bold;
    color: #0f172a;
    text-align: center;
}
.sig-tbl td {
    border-left: 0.45pt solid #64748b;
    border-right: 0.45pt solid #64748b;
    padding: 4pt;
    text-align: center;
    vertical-align: middle;
    font-size: 6.1pt;
    color: #475569;
}
.seal-box {
    width: 78%;
    margin: 0 auto;
    border-collapse: collapse;
    border: 0.8pt solid #1e293b;
    background-color: #f1f5f9;
}
.seal-box td {
    border: none;
    padding: 2pt 3pt;
    text-align: center;
    font-size: 5.8pt;
    color: #334155;
}
.statutory-cell {
    background-color: #f1f5f9;
    border-top: 0.5pt solid #1e293b;
    font-size: 5.8pt;
    color: #475569;
    text-align: center;
    padding: 2.5pt 4pt;
}
.rtl {
    direction: rtl;
    text-align: right;
}
.mat-tbl {
    display: inline-table;
    border-collapse: collapse;
    vertical-align: middle;
    margin: 1pt 2pt;
}
.mat-tbl td {
    border: none;
    padding: 0.8pt 2.5pt;
    text-align: center;
    font-size: 6.8pt;
    line-height: 1.1;
    color: #000000;
}
.mat-tbl td.mat-br-l {
    border-left: 1pt solid #000000;
    border-top: 1pt solid #000000;
    border-bottom: 1pt solid #000000;
    width: 2.5pt;
    padding: 0;
}
.mat-tbl td.mat-br-r {
    border-right: 1pt solid #000000;
    border-top: 1pt solid #000000;
    border-bottom: 1pt solid #000000;
    width: 2.5pt;
    padding: 0;
}
.mat-tbl td.mat-det-l {
    border-left: 0.9pt solid #000000;
    width: 2pt;
    padding: 0;
}
.mat-tbl td.mat-det-r {
    border-right: 0.9pt solid #000000;
    width: 2pt;
    padding: 0;
}
.mat-tbl td.mat-dbl-l {
    border-left: 1.8pt double #000000;
    width: 2.5pt;
    padding: 0;
}
.mat-tbl td.mat-dbl-r {
    border-right: 1.8pt double #000000;
    width: 2.5pt;
    padding: 0;
}
.mat-tbl td.mat-case-l {
    border-left: 1.2pt solid #000000;
    width: 3pt;
    padding: 0;
}
.mat-tbl td.mat-case-cell {
    text-align: left;
    padding: 0.8pt 3.5pt;
}
.math-block-tbl {
    border-collapse: collapse;
    margin: 2pt 0;
}
.math-block-tbl td {
    border: none;
    padding: 1pt 0;
    vertical-align: middle;
}
"""


class StudentScorecardPdfService:
    """
    Compiles an official, state-board style Statement of Marks and Certificate
    using PyMuPDF Story + the shared `ExamPaperPdfService` math/table/diagram pipeline.
    """

    def __init__(self, attempt: Any):
        self.attempt = attempt
        self.delivery = attempt.delivery
        self.paper_version = self.delivery.paper_version
        self.paper = self.paper_version.paper
        self.student = attempt.student
        self._pdf_helper = ExamPaperPdfService()

    def _render_rich(self, text: Any, *, font_size_pt: float = 7.1) -> str:
        return ExamPaperPdfService._render_text_to_html(
            text,
            asset_dir=self._pdf_helper._ensure_asset_dir(),
            font_size_pt=font_size_pt,
        )

    def _render_blocks(self, text: str, *, font_size_pt: float = 7.1, is_rtl: bool = False) -> str:
        """Render prose + Markdown tables + 2-col Match tables + code + SMILES/cladogram/map blocks."""
        blocks = self._pdf_helper.docx_helper._parse_content_blocks(text or "")
        if not blocks or (len(blocks) == 1 and blocks[0].get("type") == "text"):
            return self._render_rich(text, font_size_pt=font_size_pt)

        rtl_cls = " rtl" if is_rtl else ""
        parts: List[str] = []
        for idx, blk in enumerate(blocks):
            btype = blk.get("type")
            if btype == "table":
                headers = blk.get("headers") or []
                rows = blk.get("rows") or []
                ths = "".join(f"<th>{self._render_rich(h, font_size_pt=6.4)}</th>" for h in headers)
                trs = []
                for row in rows:
                    tds = "".join(
                        f"<td>{self._render_rich(row[i] if i < len(row) else '', font_size_pt=6.3)}</td>"
                        for i in range(len(headers))
                    )
                    trs.append(f"<tr>{tds}</tr>")
                parts.append(
                    f'<table class="data-table"><thead><tr>{ths}</tr></thead>'
                    f'<tbody>{"".join(trs)}</tbody></table>'
                )
            elif btype == "code":
                lang = str(blk.get("lang") or "").strip().upper()
                hdr = f"<div><b>[{html.escape(lang)} CODE]</b></div>" if lang else ""
                parts.append(f'<div class="code-box">{hdr}{html.escape(blk.get("content", ""))}</div>')
            elif btype == "chemical":
                smiles = str(blk.get("content") or "").strip()
                parts.append(
                    f'<div class="special-box"><b>Chemical Structure (SMILES):</b> '
                    f"<code>{html.escape(smiles)}</code></div>"
                )
            elif btype in ("cladogram", "map"):
                title = "Cladogram / Lineage" if btype == "cladogram" else "Map Work Features"
                parts.append(
                    f'<div class="special-box"><b>{title}:</b><br/>'
                    f'{self._render_rich(blk.get("content", ""), font_size_pt=6.4)}</div>'
                )
            elif idx == 0:
                # Keep lead prose inline with Q01. / Reference Key: label
                parts.append(self._render_rich(blk.get("content", ""), font_size_pt=font_size_pt))
            else:
                parts.append(
                    f'<div class="{rtl_cls.strip()}">'
                    f'{self._render_rich(blk.get("content", ""), font_size_pt=font_size_pt)}</div>'
                )
        return "".join(parts)

    def _format_answer_value(
        self,
        raw_val: Any,
        *,
        options: Optional[Dict[str, Any]] = None,
        question_type: str = "",
        font_size_pt: float = 6.7,
    ) -> str:
        """Format MCQ keys, dict/Match pairs, or free-form math/chem/table responses."""
        if isinstance(raw_val, dict):
            rows = [
                f"<b>{html.escape(str(k))}</b> &rarr; {self._render_rich(v, font_size_pt=font_size_pt)}"
                for k, v in raw_val.items()
            ]
            return "<br/>".join(rows)

        s = str(raw_val or "").strip()
        if not s:
            return ""

        norm_key = re.sub(r"[().\s]+$", "", s.upper())
        if isinstance(options, dict) and (question_type == "MCQ" or s in options or norm_key in options):
            matched = options.get(s) if s in options else options.get(norm_key)
            if matched is not None:
                return f"Option ({html.escape(norm_key)}) &mdash; {self._render_rich(matched, font_size_pt=font_size_pt)}"

        return self._render_blocks(s, font_size_pt=font_size_pt, is_rtl=self._pdf_helper.docx_helper._is_rtl_text(s))

    def _build_header_html(self) -> str:
        school = getattr(self.paper, "school", None) or getattr(self.delivery.target_class, "school", None)
        school_name = (school.name if school else "GUJARAT SECONDARY & HIGHER SECONDARY EDUCATION BOARD").upper()
        return (
            '<div class="hdr">'
            f'<div class="school-name">{html.escape(school_name)}</div>'
            '<div class="cert-sub">STATEMENT OF MARKS &amp; ACADEMIC PERFORMANCE CERTIFICATE</div>'
            '<div class="cert-small">STATE EXAMINATION BOARD &bull; OFFICIAL ACADEMIC EVALUATION RECORD</div>'
            '<div class="cert-type">SECONDARY / SENIOR SECONDARY SUMMATIVE EXAMINATION &mdash; ACADEMIC SESSION 2025&ndash;2026</div>'
            "</div>"
        )

    def _build_candidate_grid_html(self) -> str:
        full_name = (self.student.get_full_name() or self.student.username).upper()
        roll_no = getattr(self.student, "roll_number", None) or str(self.student.id)
        gr_no = getattr(self.student, "gr_number", None) or f"GR-{self.student.id:04d}"

        class_sec = (
            getattr(self.student, "class_section", None)
            or getattr(self.delivery, "target_class", None)
        )
        class_name = class_sec.name.upper() if class_sec else "CLASS X - GENERAL"
        paper_title = ExamPaperDocxService.clean_paper_title(
            getattr(self.paper, "title", "EXAMINATION PAPER"),
            subjects=getattr(self.paper, "subjects", []),
        ).upper()

        friendly_set, _ = format_friendly_version_name(
            self.paper_version.version_label,
            proficiency_tier=getattr(self.paper_version, "proficiency_tier", None),
            proficiency_label=getattr(self.paper_version, "proficiency_label", None),
            variant_index=getattr(self.paper_version, "variant_index", None),
        )
        mode_label = str(self.delivery.mode or "ONLINE").upper()
        exam_date = (
            self.attempt.submitted_at.strftime("%d-%b-%Y").upper()
            if self.attempt.submitted_at
            else timezone.now().strftime("%d-%b-%Y").upper()
        )

        return (
            '<table class="board-tbl">'
            "<tr>"
            '<td class="lbl-cell c" width="20%">SEAT / ROLL NO.</td>'
            '<td class="lbl-cell c" width="16%">CENTRE CODE</td>'
            '<td class="lbl-cell c" width="20%">SCHOOL INDEX</td>'
            '<td class="lbl-cell c" width="24%">REGISTRATION NO. (G.R.)</td>'
            '<td class="lbl-cell c" width="20%">CANDIDATE TYPE</td>'
            "</tr>"
            "<tr>"
            f'<td class="val-cell c">{html.escape(str(roll_no))}</td>'
            '<td class="val-cell c">012</td>'
            '<td class="val-cell c">54.012</td>'
            f'<td class="val-cell c">{html.escape(str(gr_no))}</td>'
            '<td class="val-cell c">REGULAR</td>'
            "</tr>"
            "<tr>"
            '<td class="lbl-cell l" colspan="3">CANDIDATE\'S FULL NAME (SURNAME FIRST)</td>'
            '<td class="lbl-cell c">CLASS &amp; DIVISION</td>'
            '<td class="lbl-cell c">EXAM MEDIUM</td>'
            "</tr>"
            "<tr>"
            f'<td class="val-cell l" colspan="3">{html.escape(full_name)}</td>'
            f'<td class="val-cell c">{html.escape(class_name)}</td>'
            '<td class="val-cell c">ENGLISH</td>'
            "</tr>"
            "<tr>"
            '<td class="lbl-cell l" colspan="3">SUBJECT / EXAMINATION PAPER</td>'
            '<td class="lbl-cell c">DELIVERY / VERSION</td>'
            '<td class="lbl-cell c">DATE OF EXAM</td>'
            "</tr>"
            "<tr>"
            f'<td class="val-cell l" colspan="3">{html.escape(paper_title)}</td>'
            f'<td class="val-cell c">{html.escape(f"{friendly_set} • {mode_label}".upper())}</td>'
            f'<td class="val-cell c">{html.escape(exam_date)}</td>'
            "</tr>"
            "</table>"
        )

    def _build_summary_html(self) -> str:
        score_val = float(self.attempt.score) if self.attempt.score is not None else 0.0
        max_score = float(self.attempt.max_score) if self.attempt.max_score else 0.0
        min_pass = round(max_score * 0.33, 2)
        pct = (score_val / max_score * 100.0) if max_score > 0 else 0.0
        grade_code, result_classification = compute_board_grade(pct)

        words_scored = marks_to_words(score_val)
        words_max = marks_to_words(max_score)
        status_label = "QUALIFIED" if score_val >= min_pass else "ELIGIBLE FOR IMPROVEMENT"

        return (
            '<table class="board-tbl">'
            "<tr>"
            '<td class="lbl-cell c" width="19%">TOTAL MARKS OBTAINED</td>'
            '<td class="lbl-cell c" width="15%">MAXIMUM MARKS</td>'
            '<td class="lbl-cell c" width="15%">MIN. PASS (33%)</td>'
            '<td class="lbl-cell c" width="15%">PERCENTAGE</td>'
            '<td class="lbl-cell c" width="11%">GRADE</td>'
            '<td class="lbl-cell c" width="25%">EXAMINATION STATUS</td>'
            "</tr>"
            "<tr>"
            f'<td class="val-cell c">{score_val:g}</td>'
            f'<td class="val-cell c">{max_score:g}</td>'
            f'<td class="val-cell c">{min_pass:g}</td>'
            f'<td class="val-cell c">{pct:.2f}%</td>'
            f'<td class="val-cell c">{html.escape(grade_code)}</td>'
            f'<td class="val-cell c">{html.escape(status_label)}</td>'
            "</tr>"
            f'<tr><td class="sum-row-1" colspan="6">TOTAL MARKS IN WORDS : {html.escape(words_scored)} OUT OF {html.escape(words_max)}</td></tr>'
            f'<tr><td class="sum-row-2" colspan="6">FINAL CLASSIFICATION : {html.escape(result_classification)}</td></tr>'
            "</table>"
        )

    def _build_marks_table_html(self) -> str:
        answers_list = list(self.attempt.answers.all().order_by("id"))
        answers_by_qid: Dict[int, Any] = {
            int(ans.question_id): ans for ans in answers_list if ans.question_id is not None
        }
        snapshot = self.paper_version.question_snapshot or []
        if not snapshot and answers_list:
            snapshot = [ans.question_snapshot for ans in answers_list if ans.question_snapshot]

        rows_html: List[str] = []
        total_max_marks = 0.0
        total_scored_marks = 0.0

        for idx, q in enumerate(snapshot, start=1):
            raw_qid = q.get("question_id") or q.get("id")
            qid_int = int(raw_qid) if raw_qid is not None else None

            ans = None
            if qid_int is not None and qid_int in answers_by_qid:
                ans = answers_by_qid[qid_int]
            elif idx - 1 < len(answers_list):
                ans = answers_list[idx - 1]

            ans_snap = getattr(ans, "question_snapshot", None) or {}
            q_type = str(q.get("question_type") or ans_snap.get("question_type") or "").upper()
            q_text_raw = str(q.get("question_text") or ans_snap.get("question_text") or "")
            is_rtl = self._pdf_helper.docx_helper._is_rtl_text(q_text_raw)
            rtl_cls = " rtl" if is_rtl else ""

            max_m = float(q.get("marks", ans_snap.get("marks", 1)))
            min_m = round(max_m * 0.33, 2)
            total_max_marks += max_m

            options = q.get("options") if isinstance(q.get("options"), dict) else ans_snap.get("options")
            passage = str(q.get("case_study_passage") or ans_snap.get("case_study_passage") or "").strip()
            diagram = q.get("diagram") if isinstance(q.get("diagram"), dict) else ans_snap.get("diagram")
            if not isinstance(diagram, dict):
                diag_url = q.get("diagram_url") or ans_snap.get("diagram_url")
                if isinstance(diag_url, str) and diag_url.strip():
                    diagram = {"image_url": diag_url.strip(), "title": q.get("diagram_title") or ""}

            # Case study passage
            detail_parts: List[str] = []
            if passage:
                p_rtl = self._pdf_helper.docx_helper._is_rtl_text(passage)
                p_lbl = "مطالعہ عبارت / CASE STUDY:" if p_rtl else "CASE STUDY PASSAGE:"
                detail_parts.append(
                    f'<div class="case-box{" rtl" if p_rtl else ""}">'
                    f"<b>{p_lbl}</b> {self._render_rich(passage, font_size_pt=6.4)}</div>"
                )

            # Question prompt with full math/chemistry/table rendering
            detail_parts.append(
                f'<div class="q-stem{rtl_cls}"><b>Q{idx:02d}.</b> '
                f"{self._render_blocks(q_text_raw, font_size_pt=7.1, is_rtl=is_rtl)}</div>"
            )

            # Attached diagram (if any)
            if isinstance(diagram, dict):
                cap = ExamPaperDocxService.clean_academic_caption(
                    diagram.get("title") or diagram.get("caption") or ""
                )
                cached = self._pdf_helper._resolve_and_cache_diagram(diagram)
                if cached:
                    rel_name, w_pt, h_pt = cached
                    # Keep diagram compact inside marksheet table cell
                    if w_pt > 180:
                        scale = 180.0 / w_pt
                        w_pt = int(round(w_pt * scale))
                        h_pt = max(30, int(round(h_pt * scale)))
                    cap_html = (
                        f'<div class="diagram-caption">{self._render_rich(cap, font_size_pt=6.0)}</div>'
                        if cap
                        else ""
                    )
                    detail_parts.append(
                        '<div class="diagram-wrap">'
                        '<table class="diagram-frame-tbl" align="center"><tr><td>'
                        f'<img src="{html.escape(rel_name)}" width="{w_pt}" height="{h_pt}"/>'
                        f"</td></tr></table>{cap_html}</div>"
                    )

            # Student response
            student_resp_raw = (ans.student_response if ans else "") or ""
            has_attempted = len(str(student_resp_raw).strip()) > 0
            if has_attempted:
                resp_html = self._format_answer_value(
                    student_resp_raw,
                    options=options if isinstance(options, dict) else None,
                    question_type=q_type,
                    font_size_pt=6.7,
                )
                detail_parts.append(
                    f'<div class="q-resp{rtl_cls}"><b>Candidate\'s Response:</b> {resp_html}</div>'
                )
            else:
                detail_parts.append(
                    '<div class="q-resp-empty"><b>Candidate\'s Response:</b> Not Attempted</div>'
                )

            # Reference Key
            correct_key_raw = q.get("correct_answer")
            if correct_key_raw is None or str(correct_key_raw).strip() == "":
                correct_key_raw = ans_snap.get("correct_answer")
            if correct_key_raw is not None and str(correct_key_raw).strip() not in ("", "—"):
                key_html = self._format_answer_value(
                    correct_key_raw,
                    options=options if isinstance(options, dict) else None,
                    question_type=q_type,
                    font_size_pt=6.6,
                )
                detail_parts.append(
                    f'<div class="q-key{rtl_cls}"><b>Reference Key:</b> {key_html}</div>'
                )

            # Optional negative marking deduction / AI remark
            neg_ded = float(getattr(ans, "negative_deduction", 0) or 0) if ans else 0.0
            if neg_ded > 0:
                detail_parts.append(
                    f'<div class="q-neg">Negative Marking Deduction: &minus;{neg_ded:g}</div>'
                )
            ai_fb = str(getattr(ans, "ai_feedback", "") or "").strip() if ans else ""
            if ai_fb and ai_fb.lower() not in ("unanswered", "queued for automated rubric evaluation."):
                detail_parts.append(
                    f'<div class="q-feedback"><b>Evaluation Note:</b> '
                    f"{self._render_rich(ai_fb, font_size_pt=6.3)}</div>"
                )

            awarded = float(ans.marks_awarded) if (ans and ans.marks_awarded is not None) else None
            if awarded is not None:
                total_scored_marks += awarded - neg_ded
                score_str = f"{awarded:g}" if awarded % 1 == 0 else f"{awarded:.1f}"
                if neg_ded > 0:
                    score_str = f"{score_str}<br/><span class=\"q-neg\">(&minus;{neg_ded:g})</span>"
                words_str = marks_to_words(awarded)
            elif not has_attempted:
                score_str = "0"
                words_str = "ZERO"
            else:
                score_str = "&mdash;"
                words_str = "PENDING"

            type_short = "MCQ" if "MCQ" in q_type else ("SHORT" if "SHORT" in q_type else "LONG")
            row_cls = ' class="zebra"' if idx % 2 == 0 else ""
            rows_html.append(
                f"<tr{row_cls}>"
                f'<td class="c"><b>{idx:02d}</b></td>'
                f'<td>{"".join(detail_parts)}</td>'
                f'<td class="c">{type_short}</td>'
                f'<td class="c"><b>{max_m:g}</b></td>'
                f'<td class="c">{min_m:g}</td>'
                f'<td class="c"><b>{score_str}</b></td>'
                f'<td class="c">{html.escape(words_str)}</td>'
                "</tr>"
            )

        total_scored_marks = max(0.0, total_scored_marks)
        total_min_pass = round(total_max_marks * 0.33, 2)
        total_words = marks_to_words(total_scored_marks)

        return (
            '<table class="marks-tbl">'
            "<thead><tr>"
            '<th width="5%">SR.</th>'
            '<th width="57%" class="l">QUESTION SPECIFICATION &amp; CANDIDATE RESPONSE</th>'
            '<th width="7%">TYPE</th>'
            '<th width="6%">MAX</th>'
            '<th width="6%">MIN</th>'
            '<th width="9%">OBTAINED</th>'
            '<th width="10%">IN WORDS</th>'
            "</tr></thead>"
            f'<tbody>{"".join(rows_html)}'
            '<tr class="grand-total">'
            '<td colspan="2" class="l">GRAND TOTAL STATEMENT OF MARKS</td>'
            '<td class="c">&mdash;</td>'
            f'<td class="c">{total_max_marks:g}</td>'
            f'<td class="c">{total_min_pass:g}</td>'
            f'<td class="c">{total_scored_marks:g}</td>'
            f'<td class="c">{html.escape(total_words)}</td>'
            "</tr>"
            "</tbody></table>"
        )

    def _build_legend_html(self) -> str:
        return (
            '<table class="legend-box">'
            "<tr><td><b>GSEB / CBSE STATUTORY GRADING SCALE REFERENCE :</b></td></tr>"
            '<tr><td class="c">'
            "<b>A1:</b> 91&ndash;100% (Outstanding) &nbsp;|&nbsp; "
            "<b>A2:</b> 81&ndash;90% (Excellent) &nbsp;|&nbsp; "
            "<b>B1:</b> 71&ndash;80% (Very Good) &nbsp;|&nbsp; "
            "<b>B2:</b> 61&ndash;70% (Good) &nbsp;|&nbsp; "
            "<b>C1:</b> 51&ndash;60% (Above Average) &nbsp;|&nbsp; "
            "<b>C2:</b> 41&ndash;50% (Average) &nbsp;|&nbsp; "
            "<b>D:</b> 33&ndash;40% (Pass Standard) &nbsp;|&nbsp; "
            "<b>E1:</b> Below 33% (Eligible for Improvement)"
            "</td></tr></table>"
        )

    def _build_signatures_html(self) -> str:
        teacher = self.delivery.created_by
        teacher_name = (teacher.get_full_name() or teacher.username if teacher else "FACULTY EXAMINER").upper()
        now_date = timezone.now().strftime("%d-%b-%Y").upper()

        return (
            '<table class="sig-tbl">'
            "<tr>"
            '<th width="33.3%">PREPARED &amp; CHECKED BY</th>'
            '<th width="33.4%">INSTITUTIONAL SEAL</th>'
            '<th width="33.3%">CONTROLLER OF EXAMINATIONS</th>'
            "</tr>"
            "<tr>"
            f"<td><br/><br/>____________________________<br/><b>{html.escape(teacher_name)}</b><br/>Faculty Examiner / Scrutinizer<br/>Date: {now_date}</td>"
            '<td><table class="seal-box"><tr><td><b>OFFICIAL BOARD SEAL</b></td></tr><tr><td>GOVT. RECOGNIZED</td></tr><tr><td>EXAMINATION DIVISION</td></tr></table></td>'
            "<td><br/><br/>____________________________<br/><b>HEAD OF INSTITUTION</b><br/>Secretary / Principal<br/>Official Authority</td>"
            "</tr>"
            '<tr><td class="statutory-cell" colspan="3">'
            "<b>IMPORTANT STATUTORY NOTICE:</b> This statement of marks is issued under the authority "
            "of the Examination Regulations. Any alteration, erasure, or unauthorized tampering renders "
            "this transcript completely null and void. Candidates must retain this document for official records."
            "</td></tr></table>"
        )

    def generate(self) -> bytes:
        fd, raw_tmp = tempfile.mkstemp(prefix="qgs_scorecard_raw_", suffix=".pdf")
        os.close(fd)
        fd2, out_tmp = tempfile.mkstemp(prefix="qgs_scorecard_out_", suffix=".pdf")
        os.close(fd2)
        writer = None
        doc = None
        try:
            body_html = (
                self._build_header_html()
                + self._build_candidate_grid_html()
                + self._build_summary_html()
                + self._build_marks_table_html()
                + self._build_legend_html()
                + self._build_signatures_html()
            )
            full_html = (
                f"<!DOCTYPE html><html><head><meta charset='utf-8'/>"
                f"<style>{SCORECARD_CSS}</style></head><body>{body_html}</body></html>"
            )

            asset_dir = self._pdf_helper._ensure_asset_dir()
            archive = pymupdf.Archive(asset_dir) if os.path.isdir(asset_dir) else None
            story = pymupdf.Story(html=full_html, archive=archive) if archive else pymupdf.Story(html=full_html)

            mediabox = pymupdf.paper_rect("a4")  # 595 x 842 pt
            content_rect = pymupdf.Rect(38, 38, mediabox.width - 38, mediabox.height - 38)

            writer = pymupdf.DocumentWriter(raw_tmp)
            more = 1
            while more:
                dev = writer.begin_page(mediabox)
                more, _ = story.place(content_rect)
                story.draw(dev, pymupdf.Matrix(1, 1))
                writer.end_page()
            writer.close()
            writer = None

            doc = pymupdf.open(raw_tmp)
            total_pages = len(doc)

            hash_src = f"{self.attempt.id}:{self.student.id}:{self.attempt.score}:{self.attempt.submitted_at}"
            v_hash = hashlib.sha256(hash_src.encode("utf-8")).hexdigest()[:12].upper()
            school = getattr(self.paper, "school", None) or getattr(self.delivery.target_class, "school", None)
            school_abbr = "".join(
                w[0] for w in (school.name if school else "GSEB").split() if w.isalnum()
            )[:5].upper()
            footer_stamp = (
                f"GOVERNMENT OF GUJARAT • {school_abbr} STATUTORY EXAMINATION RECORD • CERT. ID: {school_abbr}-{v_hash}"
            )
            paper_title = ExamPaperDocxService.clean_paper_title(
                getattr(self.paper, "title", "STATEMENT OF MARKS"),
                subjects=getattr(self.paper, "subjects", []),
            ).upper()
            hdr_left = f"{paper_title} — STATEMENT OF MARKS"[:68]
            roll_str = f"Roll #{self.student.roll_number}" if getattr(self.student, "roll_number", None) else ""
            hdr_right = f"{self.student.get_full_name() or self.student.username} {roll_str}".strip()

            outer_m = 22.6  # ~8mm
            inner_m = 27.2  # ~9.6mm

            for p_idx, page in enumerate(doc):
                w = page.rect.width
                h = page.rect.height

                # Authentic double state board border
                page.draw_rect(
                    pymupdf.Rect(outer_m, outer_m, w - outer_m, h - outer_m),
                    color=(0.06, 0.09, 0.16),
                    width=1.4,
                )
                page.draw_rect(
                    pymupdf.Rect(inner_m, inner_m, w - inner_m, h - inner_m),
                    color=(0.20, 0.25, 0.33),
                    width=0.6,
                )

                # Running header (page 2 onwards)
                if p_idx > 0:
                    page.insert_text(
                        pymupdf.Point(inner_m + 6, inner_m - 6),
                        hdr_left,
                        fontsize=7.2,
                        color=(0.06, 0.09, 0.16),
                    )
                    page.insert_text(
                        pymupdf.Point(w - inner_m - 6 - len(hdr_right) * 3.8, inner_m - 6),
                        hdr_right,
                        fontsize=7.2,
                        color=(0.28, 0.33, 0.41),
                    )

                # Running footer (all pages)
                page.insert_text(
                    pymupdf.Point(inner_m + 6, h - inner_m + 11),
                    footer_stamp,
                    fontsize=6.5,
                    color=(0.28, 0.33, 0.41),
                )
                page_str = f"Page {p_idx + 1} of {total_pages}"
                page.insert_text(
                    pymupdf.Point(w - inner_m - 6 - len(page_str) * 3.4, h - inner_m + 11),
                    page_str,
                    fontsize=6.5,
                    color=(0.28, 0.33, 0.41),
                )

            try:
                doc.subset_fonts()
            except Exception:
                pass

            doc.save(out_tmp, garbage=4, deflate=True)
            doc.close()
            doc = None

            with open(out_tmp, "rb") as f:
                return f.read()
        finally:
            if writer is not None:
                try:
                    writer.close()
                except Exception:
                    pass
            if doc is not None:
                try:
                    doc.close()
                except Exception:
                    pass
            for path in (raw_tmp, out_tmp):
                if os.path.exists(path):
                    try:
                        os.remove(path)
                    except OSError:
                        pass
            self._pdf_helper.cleanup_assets()
            gc.collect()


def build_attempt_scorecard_pdf(attempt: Any) -> bytes:
    """Convenience helper function to generate the official scorecard PDF for an Attempt."""
    service = StudentScorecardPdfService(attempt=attempt)
    return service.generate()

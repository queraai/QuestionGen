"""
Precision Multi-Layer Auto-Evaluation Engine (Phase 1: Layers 0, 1 & 2).

Covers deterministic, zero-API-cost grading with 0.25-step fractional marks:
  - Layer 0: Unanswered handling
  - Layer 1: Rule engine for MCQ, MSQ (partial credit), TRUE_FALSE,
             ASSERTION_REASON, MATCH_THE_FOLLOWING (per-pair partial credit),
             ONE_WORD, FILL_IN_THE_BLANKS (normalized + fuzzy typo tolerance),
             and NUMERICAL (unit-aware with relative & absolute tolerance)
  - Layer 2: Safe symbolic/algebraic math equivalence (LaTeX & Unicode
             normalization, AST-sandboxed multi-point numerical equivalence)

Any ambiguous or subjective response returns MANUAL_PENDING so Phase 2's
batched AI rubric grader (Gemini Flash -> Groq failover) handles it.
"""

from __future__ import annotations

import ast
import json
import math
import operator
import re
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple


def round_to_quarter(value: Decimal | float | int, *, min_val: Optional[Decimal] = None, max_val: Optional[Decimal] = None) -> Decimal:
    """Snap a numeric mark strictly to the nearest 0.25 step."""
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    snapped = (dec * Decimal("4")).quantize(Decimal("1"), rounding=ROUND_HALF_UP) / Decimal("4")
    snapped = snapped.quantize(Decimal("0.01"))
    if min_val is not None and snapped < min_val:
        snapped = min_val.quantize(Decimal("0.01"))
    if max_val is not None and snapped > max_val:
        snapped = max_val.quantize(Decimal("0.01"))
    return snapped


@dataclass
class GradingResult:
    """Outcome of automated answer grading."""

    is_correct: Optional[bool]
    marks_awarded: Optional[Decimal]
    feedback: str = ""
    matched_rule: str = "MANUAL_PENDING"
    confidence: float = 0.0
    grading_source: str = "MANUAL_PENDING"  # "AUTO_RULE" | "AUTO_MATH" | "MANUAL_PENDING"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "is_correct": self.is_correct,
            "marks_awarded": float(self.marks_awarded) if self.marks_awarded is not None else None,
            "feedback": self.feedback,
            "matched_rule": self.matched_rule,
            "confidence": round(float(self.confidence), 3),
            "grading_source": self.grading_source,
        }


# Unit conversion table normalized to SI base units (factor, canonical_group)
_UNIT_MAP: Dict[str, Tuple[float, str]] = {
    "mm": (0.001, "length"),
    "cm": (0.01, "length"),
    "m": (1.0, "length"),
    "meter": (1.0, "length"),
    "meters": (1.0, "length"),
    "metre": (1.0, "length"),
    "metres": (1.0, "length"),
    "km": (1000.0, "length"),
    "mg": (0.000001, "mass"),
    "g": (0.001, "mass"),
    "gm": (0.001, "mass"),
    "gram": (0.001, "mass"),
    "grams": (0.001, "mass"),
    "kg": (1.0, "mass"),
    "ms": (0.001, "time"),
    "s": (1.0, "time"),
    "sec": (1.0, "time"),
    "second": (1.0, "time"),
    "seconds": (1.0, "time"),
    "min": (60.0, "time"),
    "hr": (3600.0, "time"),
    "h": (3600.0, "time"),
    "ml": (0.001, "volume"),
    "l": (1.0, "volume"),
    "litre": (1.0, "volume"),
    "liter": (1.0, "volume"),
    "m/s^2": (1.0, "acceleration"),
    "m/s²": (1.0, "acceleration"),
    "m/s2": (1.0, "acceleration"),
    "m/s": (1.0, "speed"),
    "km/h": (1.0 / 3.6, "speed"),
    "km/hr": (1.0 / 3.6, "speed"),
    "n": (1.0, "force"),
    "j": (1.0, "energy"),
    "w": (1.0, "power"),
    "pa": (1.0, "pressure"),
}

_OBJECTIVE_TYPES = {
    "MCQ",
    "MSQ",
    "TRUE_FALSE",
    "ASSERTION_REASON",
    "MATCH_THE_FOLLOWING",
    "ONE_WORD",
    "FILL_IN_THE_BLANKS",
    "NUMERICAL",
}

_SAFE_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Pow: operator.pow,
}
_SAFE_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}
_SAFE_FUNCS = {
    "sqrt": math.sqrt,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "abs": abs,
}


def _safe_eval_ast(node: ast.AST, env: Dict[str, float]) -> float:
    if isinstance(node, ast.Expression):
        return _safe_eval_ast(node.body, env)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id in env:
            return env[node.id]
        if node.id == "pi":
            return math.pi
        if node.id == "e":
            return math.e
        raise ValueError(f"Unknown symbol: {node.id}")
    if isinstance(node, ast.BinOp) and type(node.op) in _SAFE_BIN_OPS:
        left = _safe_eval_ast(node.left, env)
        right = _safe_eval_ast(node.right, env)
        if isinstance(node.op, ast.Pow) and abs(right) > 12:
            raise ValueError("Exponent too large")
        return _SAFE_BIN_OPS[type(node.op)](left, right)
    if isinstance(node, ast.UnaryOp) and type(node.op) in _SAFE_UNARY_OPS:
        return _SAFE_UNARY_OPS[type(node.op)](_safe_eval_ast(node.operand, env))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _SAFE_FUNCS:
        if len(node.args) != 1:
            raise ValueError("Invalid arg count")
        return float(_SAFE_FUNCS[node.func.id](_safe_eval_ast(node.args[0], env)))
    raise ValueError("Unsupported AST node")


def _normalize_math_expr(raw: str) -> str:
    """Normalize LaTeX and Unicode math notation into Python-parseable arithmetic."""
    s = (raw or "").strip()
    # Strip surrounding math delimiters
    s = s.replace("$$", "").replace("$", "").strip()
    # Remove leading 'x =' style wrapper only if both sides aren't equations
    s = s.replace("²", "^2").replace("³", "^3").replace("×", "*").replace("·", "*").replace("÷", "/")
    s = s.replace("−", "-").replace("π", "pi")
    # Convert √(expr) / √number / √var -> sqrt(...)
    s = re.sub(r"√\s*\(([^()]+)\)", r"sqrt(\1)", s)
    s = re.sub(r"√\s*(\d+(?:\.\d+)?|[a-zA-Z]+)", r"sqrt(\1)", s)
    s = s.replace("√", "sqrt")
    s = s.replace("\\times", "*").replace("\\cdot", "*").replace("\\div", "/").replace("\\pi", "pi")
    s = s.replace("\\left", "").replace("\\right", "")
    # Convert \frac{a}{b} -> ((a)/(b)) iteratively for non-nested forms
    for _ in range(3):
        next_s = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"((\1)/(\2))", s)
        if next_s == s:
            break
        s = next_s
    # Convert \sqrt{a} -> sqrt(a)
    s = re.sub(r"\\sqrt\{([^{}]+)\}", r"sqrt(\1)", s)
    # Convert ^ to **
    s = s.replace("^", "**")
    # Convert implicit multiplication: 2x -> 2*x, 2(x+1) -> 2*(x+1), )x -> )*x, )( -> )*(
    s = re.sub(r"(\d)\s*([a-zA-Z(])", r"\1*\2", s)
    s = re.sub(r"(\))\s*([a-zA-Z\d(])", r"\1*\2", s)
    return s.strip()


def _extract_math_vars(tree: ast.AST) -> List[str]:
    names = sorted(
        {
            node.id
            for node in ast.walk(tree)
            if isinstance(node, ast.Name) and node.id not in ("pi", "e") and node.id not in _SAFE_FUNCS
        }
    )
    return names


def check_math_equivalence(expected_raw: str, student_raw: str, tol: float = 1e-4) -> Optional[bool]:
    """
    Safely check algebraic/numerical equivalence of two math expressions using
    AST evaluation across deterministic test points (no eval()).
    Returns True if equivalent, False if both parse cleanly and differ, or None if unparseable.
    """
    try:
        exp_norm = _normalize_math_expr(expected_raw)
        stu_norm = _normalize_math_expr(student_raw)
        if not exp_norm or not stu_norm:
            return None
        exp_tree = ast.parse(exp_norm, mode="eval")
        stu_tree = ast.parse(stu_norm, mode="eval")
    except (SyntaxError, ValueError):
        return None

    vars_exp = set(_extract_math_vars(exp_tree))
    vars_stu = set(_extract_math_vars(stu_tree))
    all_vars = sorted(vars_exp | vars_stu)
    if len(all_vars) > 3:
        return None

    # Deterministic non-trivial sample vectors avoiding 0 and 1 singularities
    sample_points = [
        [1.3, 2.1, 0.7],
        [2.7, -1.5, 3.2],
        [-1.9, 3.4, 1.1],
        [0.6, 1.8, -2.3],
        [3.1, 0.9, 2.5],
        [-2.4, -0.8, 1.7],
        [4.2, 2.3, -1.4],
    ]
    valid_checks = 0
    for vec in sample_points:
        env = {name: vec[idx] for idx, name in enumerate(all_vars)}
        try:
            v_exp = _safe_eval_ast(exp_tree, env)
            v_stu = _safe_eval_ast(stu_tree, env)
        except (ValueError, ZeroDivisionError, OverflowError):
            continue
        if not (math.isfinite(v_exp) and math.isfinite(v_stu)):
            continue
        valid_checks += 1
        if not math.isclose(v_exp, v_stu, rel_tol=tol, abs_tol=tol):
            return False

    return True if valid_checks >= 3 else None


def _normalize_text(raw: str) -> str:
    text = (raw or "").strip().lower()
    text = re.sub(r"[^\w\s]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _strip_leading_article(text: str) -> str:
    return re.sub(r"^(a|an|the)\s+", "", text).strip()


def _parse_bool_choice(raw: str, options: Dict[str, Any]) -> Optional[bool]:
    val = (raw or "").strip().lower()
    if val in ("true", "t", "yes", "y", "1"):
        return True
    if val in ("false", "f", "no", "n", "0"):
        return False
    # Map option key (e.g. "A" -> "True")
    upper = (raw or "").strip().upper()
    if upper in options:
        opt_text = str(options[upper]).strip().lower()
        if opt_text in ("true", "t", "yes"):
            return True
        if opt_text in ("false", "f", "no"):
            return False
    return None


def _parse_key_set(raw: str) -> List[str]:
    text = (raw or "").strip()
    if not text:
        return []
    if text.startswith("["):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return sorted({str(x).strip().upper() for x in parsed if str(x).strip()})
        except json.JSONDecodeError:
            pass
    parts = re.split(r"[,;/\s]+", text.upper())
    return sorted({p.strip() for p in parts if p.strip()})


def _parse_match_pairs(raw: str) -> Dict[str, str]:
    text = (raw or "").strip()
    if not text:
        return {}
    if text.startswith("{"):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, dict):
                return {
                    _normalize_text(str(k)): _normalize_text(str(v))
                    for k, v in parsed.items()
                }
        except json.JSONDecodeError:
            pass
    pairs: Dict[str, str] = {}
    for chunk in re.split(r"[,;\n]+", text):
        m = re.match(r"^\s*([^:=\->]+?)\s*(?:->|:|=|-)\s*(.+?)\s*$", chunk)
        if m:
            pairs[_normalize_text(m.group(1))] = _normalize_text(m.group(2))
    return pairs


class ExamEvaluationEngine:
    """
    Evaluates student exam responses across Layers 0, 1 & 2 with 0.25-step marks.
    """

    NUMERICAL_REGEX = re.compile(r"[-+]?(?:\d*\.\d+|\d+)")
    NUM_WITH_UNIT_REGEX = re.compile(r"^\s*([-+]?(?:\d*\.\d+|\d+))\s*([a-zA-Z°/%²\^0-9]+)?\s*$")
    MCQ_KEY_REGEX = re.compile(r"^[\(\[]?\s*([A-Za-z])\s*[\)\].:]?$")

    def __init__(
        self,
        default_numerical_rel_tol: float = 0.015,
        default_numerical_abs_tol: float = 0.05,
        fuzzy_match_threshold: float = 0.88,
    ):
        self.rel_tol = default_numerical_rel_tol
        self.abs_tol = default_numerical_abs_tol
        self.fuzzy_threshold = fuzzy_match_threshold

    def evaluate_answer(
        self,
        question_snapshot: Dict[str, Any],
        student_response: str,
        negative_marking_penalty: float = 0.0,
    ) -> GradingResult:
        """
        Evaluate a student response against question snapshot specifications.
        """
        q_type = str(question_snapshot.get("question_type", "")).upper()
        raw_marks = question_snapshot.get("marks", 1.0)
        max_marks = Decimal(str(raw_marks)) if raw_marks is not None else Decimal("1.0")
        correct_answer = str(question_snapshot.get("correct_answer", "")).strip()
        response_clean = (student_response or "").strip()

        # Layer 0: Unanswered (both objective & subjective blank answers score 0.00 immediately)
        if not response_clean:
            return GradingResult(
                is_correct=False,
                marks_awarded=Decimal("0.00"),
                feedback="Unanswered",
                matched_rule="UNANSWERED",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )

        # Layer 1: Deterministic Objective Formats
        if q_type in ("MCQ", "ASSERTION_REASON"):
            return self._evaluate_mcq(question_snapshot, response_clean, max_marks, negative_marking_penalty)

        if q_type == "TRUE_FALSE":
            return self._evaluate_true_false(question_snapshot, response_clean, max_marks, negative_marking_penalty)

        if q_type == "MSQ":
            return self._evaluate_msq(correct_answer, response_clean, max_marks)

        if q_type == "MATCH_THE_FOLLOWING":
            return self._evaluate_match(correct_answer, response_clean, max_marks)

        if q_type == "NUMERICAL":
            num_res = self._try_numerical_evaluation(correct_answer, response_clean, max_marks)
            if num_res is not None:
                return num_res
            math_res = self._try_math_equivalence(correct_answer, response_clean, max_marks)
            if math_res is not None:
                return math_res

        if q_type in ("ONE_WORD", "FILL_IN_THE_BLANKS"):
            concise_res = self._try_canonical_text_evaluation(correct_answer, response_clean, max_marks, allow_fuzzy=True)
            if concise_res is not None:
                return concise_res
            num_res = self._try_numerical_evaluation(correct_answer, response_clean, max_marks)
            if num_res is not None:
                return num_res
            return GradingResult(
                is_correct=None,
                marks_awarded=None,
                feedback="Answer needs semantic review",
                matched_rule="MANUAL_PENDING",
                confidence=0.0,
                grading_source="MANUAL_PENDING",
            )

        # Short Answer: try numerical -> symbolic math -> canonical/fuzzy 1-3 word match
        if q_type == "SHORT_ANSWER":
            num_result = self._try_numerical_evaluation(correct_answer, response_clean, max_marks)
            if num_result is not None:
                return num_result

            math_result = self._try_math_equivalence(correct_answer, response_clean, max_marks)
            if math_result is not None:
                return math_result

            text_result = self._try_canonical_text_evaluation(correct_answer, response_clean, max_marks, allow_fuzzy=True)
            if text_result is not None:
                return text_result

            return GradingResult(
                is_correct=None,
                marks_awarded=None,
                feedback="Pending teacher evaluation",
                matched_rule="MANUAL_PENDING",
                confidence=0.0,
                grading_source="MANUAL_PENDING",
            )

        # Long / Diagram / Case Study / Custom formats -> AI / Teacher rubric grading (Phase 2)
        return GradingResult(
            is_correct=None,
            marks_awarded=None,
            feedback="Subjective question pending teacher manual grading",
            matched_rule="MANUAL_PENDING",
            confidence=0.0,
            grading_source="MANUAL_PENDING",
        )

    def _evaluate_mcq(
        self,
        question_snapshot: Dict[str, Any],
        student_response: str,
        max_marks: Decimal,
        penalty: float = 0.0,
    ) -> GradingResult:
        options: Dict[str, str] = question_snapshot.get("options") or {}
        correct_raw = str(question_snapshot.get("correct_answer", "")).strip()

        student_norm = student_response.strip().upper()
        correct_norm = correct_raw.upper()

        m_stu = self.MCQ_KEY_REGEX.match(student_response.strip())
        if m_stu:
            student_norm = m_stu.group(1).upper()
        m_cor = self.MCQ_KEY_REGEX.match(correct_raw)
        if m_cor:
            correct_norm = m_cor.group(1).upper()

        if student_norm == correct_norm:
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback="Correct choice selected",
                matched_rule="MCQ_LETTER",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )

        correct_text = ""
        if correct_raw in options:
            correct_text = str(options[correct_raw]).strip().lower()
        elif correct_norm in options:
            correct_text = str(options[correct_norm]).strip().lower()

        if correct_text and student_response.strip().lower() == correct_text:
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback="Correct option text matched",
                matched_rule="MCQ_TEXT",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )

        if not correct_text:
            for opt_key, opt_val in options.items():
                if str(opt_val).strip().lower() == correct_raw.lower():
                    if student_norm == opt_key.upper():
                        return GradingResult(
                            is_correct=True,
                            marks_awarded=round_to_quarter(max_marks),
                            feedback="Correct option key matched",
                            matched_rule="MCQ_KEY_FROM_TEXT",
                            confidence=1.0,
                            grading_source="AUTO_RULE",
                        )

        deduction = Decimal(str(abs(penalty))) if penalty > 0 else Decimal("0.00")
        awarded = Decimal("0.00") if penalty <= 0 else -round_to_quarter(deduction)

        return GradingResult(
            is_correct=False,
            marks_awarded=awarded,
            feedback=f"Incorrect choice. Expected '{correct_raw}'"
            + (f" (-{deduction} penalty applied)" if penalty > 0 else ""),
            matched_rule="MCQ_INCORRECT",
            confidence=1.0,
            grading_source="AUTO_RULE",
        )

    def _evaluate_true_false(
        self,
        question_snapshot: Dict[str, Any],
        student_response: str,
        max_marks: Decimal,
        penalty: float = 0.0,
    ) -> GradingResult:
        options = question_snapshot.get("options") or {}
        correct_bool = _parse_bool_choice(str(question_snapshot.get("correct_answer", "")), options)
        student_bool = _parse_bool_choice(student_response, options)
        if correct_bool is None or student_bool is None:
            return self._evaluate_mcq(question_snapshot, student_response, max_marks, penalty)
        if student_bool == correct_bool:
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback="Correct True/False response",
                matched_rule="TRUE_FALSE",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )
        deduction = Decimal(str(abs(penalty))) if penalty > 0 else Decimal("0.00")
        return GradingResult(
            is_correct=False,
            marks_awarded=Decimal("0.00") if penalty <= 0 else -round_to_quarter(deduction),
            feedback=f"Incorrect. Expected {'True' if correct_bool else 'False'}.",
            matched_rule="TRUE_FALSE_INCORRECT",
            confidence=1.0,
            grading_source="AUTO_RULE",
        )

    def _evaluate_msq(
        self,
        correct_raw: str,
        student_response: str,
        max_marks: Decimal,
    ) -> GradingResult:
        """
        Partial-credit MSQ grading snapped to 0.25:
        fraction = (correct_selected - wrong_selected) / total_correct, clamped [0, 1].
        """
        expected = set(_parse_key_set(correct_raw))
        chosen = set(_parse_key_set(student_response))
        if not expected:
            return GradingResult(None, None, "No reference keys defined", "MANUAL_PENDING", 0.0, "MANUAL_PENDING")

        correct_hits = len(expected & chosen)
        wrong_hits = len(chosen - expected)
        if chosen == expected:
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback="All correct options selected",
                matched_rule="MSQ_EXACT",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )
        net_ratio = max(0.0, (correct_hits - wrong_hits) / len(expected))
        awarded = round_to_quarter(max_marks * Decimal(str(net_ratio)), min_val=Decimal("0.00"), max_val=max_marks)
        return GradingResult(
            is_correct=False,
            marks_awarded=awarded,
            feedback=f"Partial MSQ match: {correct_hits}/{len(expected)} correct"
            + (f", {wrong_hits} incorrect" if wrong_hits else ""),
            matched_rule="MSQ_PARTIAL" if awarded > 0 else "MSQ_INCORRECT",
            confidence=1.0,
            grading_source="AUTO_RULE",
        )

    def _evaluate_match(
        self,
        correct_raw: str,
        student_response: str,
        max_marks: Decimal,
    ) -> GradingResult:
        """Per-pair partial credit snapped to 0.25 steps."""
        expected = _parse_match_pairs(correct_raw)
        chosen = _parse_match_pairs(student_response)
        if not expected:
            return GradingResult(None, None, "Pending teacher evaluation", "MANUAL_PENDING", 0.0, "MANUAL_PENDING")

        matched = sum(1 for k, v in expected.items() if chosen.get(k) == v)
        ratio = Decimal(matched) / Decimal(len(expected))
        awarded = round_to_quarter(max_marks * ratio, min_val=Decimal("0.00"), max_val=max_marks)
        is_exact = matched == len(expected)
        return GradingResult(
            is_correct=is_exact,
            marks_awarded=awarded,
            feedback=f"Matched {matched} of {len(expected)} pairs correctly",
            matched_rule="MATCH_EXACT" if is_exact else "MATCH_PARTIAL",
            confidence=1.0,
            grading_source="AUTO_RULE",
        )

    def _extract_num_and_unit(self, text: str) -> Optional[Tuple[float, Optional[str]]]:
        cleaned = (text or "").replace(",", "").strip()
        m = self.NUM_WITH_UNIT_REGEX.match(cleaned)
        if not m:
            return None
        try:
            val = float(m.group(1))
        except ValueError:
            return None
        unit = (m.group(2) or "").strip().lower() or None
        return val, unit

    def _try_numerical_evaluation(
        self,
        correct_str: str,
        student_str: str,
        max_marks: Decimal,
    ) -> Optional[GradingResult]:
        """
        Strict full-answer numerical matcher: ONLY matches when BOTH expected and
        student answers are a single numeric value with an optional unit/percent.
        Never picks the first number out of prose or chemical equations.
        Unknown units or mismatched unit presence route to AI/teacher review (None).
        """
        exp_pair = self._extract_num_and_unit(correct_str)
        stu_pair = self._extract_num_and_unit(student_str)
        if not exp_pair or not stu_pair:
            return None

        exp_val, exp_unit = exp_pair
        stu_val, stu_unit = stu_pair

        # Normalize percentage equivalence (e.g. "50%" <-> "0.5")
        if exp_unit == "%" and stu_unit == "%":
            is_match = math.isclose(exp_val, stu_val, rel_tol=self.rel_tol, abs_tol=self.abs_tol)
            return GradingResult(
                is_correct=is_match,
                marks_awarded=round_to_quarter(max_marks) if is_match else Decimal("0.00"),
                feedback="Correct percentage answer" if is_match else f"Expected {exp_val}%, got {stu_val}%",
                matched_rule="NUMERICAL_PERCENT" if is_match else "NUMERICAL_INCORRECT",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )
        if stu_unit == "%" and exp_unit is None:
            stu_val = stu_val / 100.0
            stu_unit = None
        elif exp_unit == "%" and stu_unit is None:
            exp_val = exp_val / 100.0
            exp_unit = None

        # Pure numbers (no units on either side)
        if not exp_unit and not stu_unit:
            is_match = math.isclose(exp_val, stu_val, rel_tol=self.rel_tol, abs_tol=self.abs_tol)
            return GradingResult(
                is_correct=is_match,
                marks_awarded=round_to_quarter(max_marks) if is_match else Decimal("0.00"),
                feedback=f"Correct numerical solution: {stu_val}" if is_match else f"Numerical mismatch. Expected {exp_val}, got {stu_val}",
                matched_rule="NUMERICAL" if is_match else "NUMERICAL_INCORRECT",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )

        # Normalize superscript squared unit alias for matching
        def _canon_unit(u: Optional[str]) -> Optional[str]:
            if not u:
                return None
            return u.replace("²", "^2").strip().lower()

        eu = _canon_unit(exp_unit)
        su = _canon_unit(stu_unit)

        # If either side has an unknown unit or unit is missing on one side -> AI/teacher review
        if not eu or not su or eu not in _UNIT_MAP or su not in _UNIT_MAP:
            return None

        exp_factor, exp_group = _UNIT_MAP[eu]
        stu_factor, stu_group = _UNIT_MAP[su]
        if exp_group != stu_group:
            return GradingResult(
                is_correct=False,
                marks_awarded=Decimal("0.00"),
                feedback=f"Unit mismatch: expected {exp_group} unit ({exp_unit}), got {stu_group} unit ({stu_unit}).",
                matched_rule="NUMERICAL_UNIT_MISMATCH",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )

        exp_si = exp_val * exp_factor
        stu_si = stu_val * stu_factor
        if math.isclose(exp_si, stu_si, rel_tol=self.rel_tol, abs_tol=self.abs_tol):
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback=f"Correct numerical answer (unit-verified: {stu_val} {stu_unit})",
                matched_rule="NUMERICAL_UNIT",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )
        return GradingResult(
            is_correct=False,
            marks_awarded=Decimal("0.00"),
            feedback=f"Numerical mismatch after unit conversion. Expected {exp_val} {exp_unit}.",
            matched_rule="NUMERICAL_INCORRECT",
            confidence=1.0,
            grading_source="AUTO_RULE",
        )

    def _try_math_equivalence(
        self,
        correct_str: str,
        student_str: str,
        max_marks: Decimal,
    ) -> Optional[GradingResult]:
        # Only run when at least one side contains math operators/symbols
        if not re.search(r"[\^*/+\-\\]|sqrt|frac|²|³|×|÷", correct_str + student_str):
            return None
        eq = check_math_equivalence(correct_str, student_str)
        if eq is True:
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback="Mathematically equivalent expression",
                matched_rule="MATH_EQUIVALENT",
                confidence=1.0,
                grading_source="AUTO_MATH",
            )
        return None

    def _try_canonical_text_evaluation(
        self,
        correct_str: str,
        student_str: str,
        max_marks: Decimal,
        *,
        allow_fuzzy: bool = False,
    ) -> Optional[GradingResult]:
        # Chemical equations / formulas: normalize subscripts & arrows for EXACT match only; never fuzzy-match
        is_chem_or_formula = bool(re.search(r"->|→|⟶|\+|=", correct_str + student_str)) or bool(
            re.search(r"[₀-₉]", correct_str + student_str)
        )
        if is_chem_or_formula:
            sub_map = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")
            def _norm_eq(val: str) -> str:
                s = (val or "").translate(sub_map).replace("→", "->").replace("⟶", "->")
                return re.sub(r"\s+", "", s).strip().lower()
            if _norm_eq(correct_str) == _norm_eq(student_str):
                return GradingResult(
                    is_correct=True,
                    marks_awarded=round_to_quarter(max_marks),
                    feedback="Exact equation/formula match",
                    matched_rule="EXACT_EQUATION",
                    confidence=1.0,
                    grading_source="AUTO_RULE",
                )
            return None

        norm_correct = _strip_leading_article(_normalize_text(correct_str))
        norm_student = _strip_leading_article(_normalize_text(student_str))

        words_correct = norm_correct.split()
        if not (1 <= len(words_correct) <= 4):
            return None

        if norm_correct == norm_student:
            return GradingResult(
                is_correct=True,
                marks_awarded=round_to_quarter(max_marks),
                feedback="Exact canonical answer matched",
                matched_rule="CANONICAL_TEXT",
                confidence=1.0,
                grading_source="AUTO_RULE",
            )

        # Never fuzzy-match strings containing digits (e.g. formulas/numbers)
        if allow_fuzzy and not re.search(r"\d", norm_correct + norm_student) and len(norm_correct) >= 5 and len(norm_student) >= 4:
            sim = SequenceMatcher(None, norm_correct, norm_student).ratio()
            if sim >= self.fuzzy_threshold:
                return GradingResult(
                    is_correct=True,
                    marks_awarded=round_to_quarter(max_marks),
                    feedback=f"Accepted close spelling match ({sim * 100:.0f}% similar to '{correct_str}')",
                    matched_rule="FUZZY_TEXT",
                    confidence=round(min(0.95, sim), 3),
                    grading_source="AUTO_RULE",
                )

        return None

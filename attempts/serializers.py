"""
Serializers for the attempts app.

Handles:
- Attempt start & resume (student exam sitting representation WITHOUT correct answers)
- Incremental answer saves
- Attempt submit response
- Student vs Teacher result representations
- Delivery results roster for teachers
- Manual evaluation / grading
"""

from __future__ import annotations

from typing import Any

from rest_framework import serializers

from .models import Answer, Attempt, AttemptStatus


class AttemptQuestionStudentSerializer(serializers.Serializer):
    """
    Representation of a question during an active sitting.
    STRICTLY EXCLUDES correct_answer.
    """

    question_id = serializers.IntegerField()
    question_text = serializers.CharField()
    question_type = serializers.CharField()
    marks = serializers.FloatField()
    options = serializers.JSONField(allow_null=True)
    student_response = serializers.CharField(allow_blank=True, default="")


class AttemptStartResponseSerializer(serializers.Serializer):
    """
    Response for GET /api/deliveries/{id}/start/
    """

    attempt_id = serializers.IntegerField(source="id")
    delivery_id = serializers.IntegerField()
    paper_title = serializers.CharField(source="delivery.paper_version.paper.title")
    instructions = serializers.CharField(source="delivery.paper_version.paper.instructions")
    version_label = serializers.CharField(source="delivery.paper_version.version_label")
    total_marks = serializers.DecimalField(source="max_score", max_digits=6, decimal_places=2)
    status = serializers.CharField()
    started_at = serializers.DateTimeField()
    duration_minutes = serializers.IntegerField(source="delivery.paper_version.paper.duration_minutes", default=60)
    warning_count = serializers.IntegerField(default=0)
    exam_security_enabled = serializers.SerializerMethodField()
    available_until = serializers.DateTimeField(source="delivery.available_until", allow_null=True)
    questions = serializers.SerializerMethodField()

    def get_exam_security_enabled(self, obj: Attempt) -> bool:
        school_id = getattr(obj.student, "school_id", None)
        if not school_id:
            return True
        from schools.models import School
        cfg = School.objects.filter(pk=school_id).values_list("config", flat=True).first()
        if isinstance(cfg, dict):
            return bool(cfg.get("exam_security_enabled", True))
        return True

    def get_questions(self, obj: Attempt) -> list[dict[str, Any]]:
        # Map existing answers by question_id for student_response
        answers_by_qid = {a.question_id: a.student_response for a in obj.answers.all()}
        snapshot_list = obj.delivery.paper_version.question_snapshot

        questions = []
        for q in snapshot_list:
            qid = q.get("question_id")
            questions.append({
                "question_id": qid,
                "question_text": q.get("question_text"),
                "question_type": q.get("question_type"),
                "marks": float(q.get("marks", 0)),
                "options": q.get("options"),
                "student_response": answers_by_qid.get(qid, ""),
            })
        return questions


class AnswerUpdateSerializer(serializers.Serializer):
    student_response = serializers.CharField(
        allow_blank=True,
        required=True,
        help_text="Student's answer text or selected option key.",
    )


class AttemptSubmitResponseSerializer(serializers.ModelSerializer):
    paper_title = serializers.CharField(source="delivery.paper_version.paper.title", read_only=True)
    score = serializers.FloatField(read_only=True, allow_null=True)
    max_score = serializers.FloatField(read_only=True)
    message = serializers.SerializerMethodField()

    class Meta:
        model = Attempt
        fields = [
            "id",
            "delivery",
            "paper_title",
            "status",
            "score",
            "max_score",
            "started_at",
            "submitted_at",
            "progression_outcome",
            "message",
        ]

    def get_message(self, obj: Attempt) -> str:
        if obj.status == AttemptStatus.EVALUATED:
            return "Attempt submitted and fully evaluated."
        return (
            "Attempt submitted successfully. Objective questions auto-graded; "
            "descriptive questions are pending manual review."
        )


def _extract_snapshot_diagram(snap: dict[str, Any]) -> dict[str, Any] | None:
    """Return diagram metadata dict from a question snapshot, supporting both structured and legacy shapes."""
    diag = snap.get("diagram")
    if isinstance(diag, dict) and (diag.get("image_url") or diag.get("title") or diag.get("caption")):
        return diag
    diag_url = snap.get("diagram_url")
    if isinstance(diag_url, str) and diag_url.strip():
        return {"image_url": diag_url.strip(), "title": snap.get("diagram_title") or ""}
    return None


class StudentAttemptResultSerializer(serializers.ModelSerializer):
    paper_title = serializers.CharField(source="delivery.paper_version.paper.title", read_only=True)
    score = serializers.SerializerMethodField()
    max_score = serializers.FloatField(read_only=True)
    is_evaluation_pending = serializers.SerializerMethodField()
    evaluation_message = serializers.SerializerMethodField()
    answers = serializers.SerializerMethodField()

    class Meta:
        model = Attempt
        fields = [
            "id",
            "delivery",
            "paper_title",
            "status",
            "score",
            "max_score",
            "warning_count",
            "is_evaluation_pending",
            "evaluation_message",
            "progression_outcome",
            "started_at",
            "submitted_at",
            "answers",
        ]

    def get_is_evaluation_pending(self, obj: Attempt) -> bool:
        return obj.status != AttemptStatus.EVALUATED

    def get_evaluation_message(self, obj: Attempt) -> str | None:
        if obj.status != AttemptStatus.EVALUATED:
            return (
                "Your test has been submitted. Evaluation is currently in progress by your teacher. "
                "Detailed marks and solutions will be made visible once all questions are graded."
            )
        return None

    def get_score(self, obj: Attempt) -> float | None:
        return float(obj.score) if obj.score is not None else 0.0

    def get_answers(self, obj: Attempt) -> list[dict[str, Any]]:
        is_pending = obj.status != AttemptStatus.EVALUATED
        results = []
        for ans in obj.answers.all().order_by("id"):
            snap = ans.question_snapshot
            q_type = snap.get("question_type")
            ans_pending = (q_type in ["SHORT_ANSWER", "LONG_ANSWER"] and ans.marks_awarded is None) or is_pending

            item: dict[str, Any] = {
                "question_id": ans.question_id,
                "question_text": snap.get("question_text"),
                "question_type": q_type,
                "max_marks": float(snap.get("marks", 0)),
                "options": snap.get("options"),
                "diagram": _extract_snapshot_diagram(snap),
                "case_study_passage": snap.get("case_study_passage") or "",
                "student_response": ans.student_response,
                "is_correct": None if is_pending else ans.is_correct,
                "marks_awarded": None if is_pending else (float(ans.marks_awarded) if ans.marks_awarded is not None else None),
                "pending_manual_review": ans_pending,
                "grading_source": ans.grading_source,
                "ai_confidence": ans.ai_confidence,
                "ai_feedback": "" if is_pending else ans.ai_feedback,
                "teacher_overridden": ans.teacher_overridden,
            }
            if not is_pending:
                item["correct_answer"] = snap.get("correct_answer")
            results.append(item)
        return results


class TeacherAttemptResultSerializer(StudentAttemptResultSerializer):
    student_id = serializers.IntegerField(source="student.id", read_only=True)
    student_username = serializers.CharField(source="student.username", read_only=True)

    class Meta(StudentAttemptResultSerializer.Meta):
        fields = StudentAttemptResultSerializer.Meta.fields + [
            "student_id",
            "student_username",
            "proctoring_logs",
        ]

    def get_score(self, obj: Attempt) -> float | None:
        return float(obj.score) if obj.score is not None else 0.0

    def get_answers(self, obj: Attempt) -> list[dict[str, Any]]:
        results = []
        for ans in obj.answers.all().order_by("id"):
            snap = ans.question_snapshot
            q_type = snap.get("question_type")
            needs_grading = q_type in ["SHORT_ANSWER", "LONG_ANSWER"] and ans.marks_awarded is None

            results.append({
                "answer_id": ans.id,
                "question_id": ans.question_id,
                "question_text": snap.get("question_text"),
                "question_type": q_type,
                "max_marks": float(snap.get("marks", 0)),
                "student_response": ans.student_response,
                "correct_answer": snap.get("correct_answer"),
                "options": snap.get("options"),
                "diagram": _extract_snapshot_diagram(snap),
                "case_study_passage": snap.get("case_study_passage") or "",
                "is_correct": ans.is_correct,
                "marks_awarded": float(ans.marks_awarded) if ans.marks_awarded is not None else None,
                "negative_deduction": float(ans.negative_deduction or 0),
                "needs_grading": needs_grading,
                "grading_source": ans.grading_source,
                "ai_marks_suggested": float(ans.ai_marks_suggested) if ans.ai_marks_suggested is not None else None,
                "ai_confidence": ans.ai_confidence,
                "ai_feedback": ans.ai_feedback,
                "rubric_breakdown": ans.rubric_breakdown or [],
                "teacher_overridden": ans.teacher_overridden,
                "needs_review": ans.grading_source == "AI_NEEDS_REVIEW",
            })
        return results


from decimal import Decimal

class ManualGradeSerializer(serializers.Serializer):
    marks_awarded = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=Decimal("0.0"),
        required=True,
        help_text="Marks awarded to this response.",
    )
    is_correct = serializers.BooleanField(
        required=False,
        allow_null=True,
        help_text="Whether the answer is considered correct (optional).",
    )


class DeliveryResultsRosterSerializer(serializers.Serializer):
    delivery_id = serializers.IntegerField()
    paper_title = serializers.CharField()
    version_label = serializers.CharField()
    total_marks = serializers.IntegerField()
    total_students_assigned = serializers.IntegerField()
    attempts_count = serializers.IntegerField()
    submitted_count = serializers.IntegerField()
    evaluated_count = serializers.IntegerField()
    attempts = serializers.ListField(child=serializers.DictField())

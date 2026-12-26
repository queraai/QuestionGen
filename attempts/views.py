"""
Views for the attempts app.

Endpoints:
1. GET   /api/deliveries/{id}/start/                 -> AttemptStartResumeView
2. PATCH /api/attempts/{id}/answers/{question_id}/   -> AttemptAnswerSaveView
3. POST  /api/attempts/{id}/submit/                  -> AttemptSubmitView
4. GET   /api/attempts/{id}/result/                  -> AttemptResultView
5. GET   /api/deliveries/{id}/results/               -> DeliveryResultsView
6. POST  /api/attempts/{id}/answers/{question_id}/grade/ -> AttemptAnswerGradeView
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from django.core.cache import cache
from django.db import transaction
from django.db.models.signals import m2m_changed, post_save
from django.dispatch import receiver
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.audit import log_action
from core.models import NotificationCategory
from core.notifications import notify_user
from core.throttles import ExamSubmitRateThrottle
from papers.models import Delivery, DeliveryMode
from .models import Answer, Attempt, AttemptStatus
from .progression import evaluate_student_progression
from .permissions import (
    CanAttemptTest,
    can_access_attempt_result,
    can_teacher_access_delivery_results,
)
from .serializers import (
    AnswerUpdateSerializer,
    AttemptStartResponseSerializer,
    AttemptSubmitResponseSerializer,
    DeliveryResultsRosterSerializer,
    ManualGradeSerializer,
    StudentAttemptResultSerializer,
    TeacherAttemptResultSerializer,
)


# ---------------------------------------------------------------------------
# 1. Start or Resume Attempt View
# ---------------------------------------------------------------------------

class AttemptStartResumeView(APIView):
    """
    GET /api/deliveries/{id}/start/

    Student starts (or resumes) an attempt for an ONLINE delivery they are assigned to.
    - Mode must be ONLINE (PRINT mode returns 400).
    - Checks availability window (available_from / available_until).
    - Checks student membership in assigned_students.
    - Idempotent: returns existing in-progress attempt if already started.
    - Blocks starting if attempt was already SUBMITTED or EVALUATED.
    """

    permission_classes = [IsAuthenticated, CanAttemptTest]

    def get(self, request, pk):
        cache_key = f"delivery_start_meta_{pk}"
        delivery_meta = cache.get(cache_key)

        if delivery_meta is None:
            delivery = Delivery.objects.select_related(
                "paper_version", "paper_version__paper"
            ).filter(pk=pk).first()

            if not delivery:
                return Response({"detail": "Delivery not found."}, status=status.HTTP_404_NOT_FOUND)

            assigned_student_ids = set(delivery.assigned_students.values_list("id", flat=True))
            delivery_meta = {
                "delivery": delivery,
                "assigned_student_ids": assigned_student_ids,
            }
            cache.set(cache_key, delivery_meta, timeout=120)
        else:
            delivery = delivery_meta["delivery"]
            assigned_student_ids = delivery_meta["assigned_student_ids"]

        if delivery.mode != DeliveryMode.ONLINE:
            return Response(
                {"detail": "Attempts can only be started for ONLINE deliveries."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if delivery.status == "CLOSED":
            return Response(
                {"detail": "This delivery is closed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check assigned students via in-memory set (0 queries)
        if request.user.id not in assigned_student_ids:
            return Response(
                {"detail": "You are not assigned to this test."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Time window check
        now = timezone.now()
        if delivery.available_from and now < delivery.available_from:
            return Response(
                {"detail": "This test is not available yet."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if delivery.available_until and now > delivery.available_until:
            return Response(
                {"detail": "This test has expired."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Existing attempt check with relations prefetched for fast serialization
        attempt = (
            Attempt.objects.select_related("delivery__paper_version__paper")
            .prefetch_related("answers")
            .filter(delivery=delivery, student=request.user)
            .first()
        )
        if attempt:
            if attempt.status in [AttemptStatus.SUBMITTED, AttemptStatus.EVALUATED]:
                return Response(
                    {
                        "detail": "You have already submitted this test.",
                        "attempt_id": attempt.id,
                        "status": attempt.status,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if attempt.warning_count >= 5:
                if attempt.status == AttemptStatus.IN_PROGRESS:
                    attempt.status = AttemptStatus.SUBMITTED
                    attempt.submitted_at = now
                    attempt.save(update_fields=["status", "submitted_at", "updated_at"])
                return Response(
                    {
                        "detail": "This test has been locked due to proctoring violations.",
                        "attempt_id": attempt.id,
                        "status": attempt.status,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            # Resume existing in-progress attempt
            serializer = AttemptStartResponseSerializer(attempt)
            return Response(serializer.data, status=status.HTTP_200_OK)

        # Fresh attempt creation
        snapshot_questions = delivery.paper_version.question_snapshot
        if not snapshot_questions:
            return Response(
                {"detail": "No questions available in this test version."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            attempt = Attempt.objects.create(
                delivery=delivery,
                student=request.user,
                status=AttemptStatus.IN_PROGRESS,
                started_at=now,
                max_score=delivery.paper_version.total_marks,
            )

            # Create blank answers from snapshot
            answers_to_create = [
                Answer(
                    attempt=attempt,
                    question_id=q["question_id"],
                    question_snapshot=q,
                    student_response="",
                )
                for q in snapshot_questions
            ]
            Answer.objects.bulk_create(answers_to_create)
            attempt._prefetched_objects_cache = {"answers": answers_to_create}

            log_action(
                user=request.user,
                action="attempt.started",
                target=attempt,
                metadata={
                    "attempt_id": attempt.id,
                    "delivery_id": delivery.id,
                    "paper_id": delivery.paper_version.paper_id,
                },
            )

        serializer = AttemptStartResponseSerializer(attempt)
        return Response(serializer.data, status=status.HTTP_200_OK)


@receiver(post_save, sender=Delivery)
def _invalidate_delivery_cache(sender, instance, **kwargs):
    cache.delete(f"delivery_start_meta_{instance.pk}")


@receiver(m2m_changed)
def _invalidate_delivery_students_cache(sender, instance, **kwargs):
    if isinstance(instance, Delivery):
        cache.delete(f"delivery_start_meta_{instance.pk}")


# ---------------------------------------------------------------------------
# 2. Incremental Answer Save View
# ---------------------------------------------------------------------------

class AttemptAnswerSaveView(APIView):
    """
    PATCH /api/attempts/{id}/answers/{question_id}/

    Save/update a single question's student response during an in-progress attempt.
    """

    permission_classes = [IsAuthenticated]

    def patch(self, request, pk, question_id):
        attempt = Attempt.objects.select_related("delivery").filter(pk=pk).first()
        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)

        # Only the owning student can save answers
        if attempt.student_id != request.user.id:
            return Response(
                {"detail": "You cannot modify answers for another student's attempt."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if attempt.status != AttemptStatus.IN_PROGRESS:
            return Response(
                {"detail": "Cannot modify answers on a submitted or evaluated attempt."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if attempt.warning_count >= 5:
            return Response(
                {"detail": "Proctoring violation limit reached. This attempt has been locked."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Availability window check
        now = timezone.now()
        if attempt.delivery.available_until and now > attempt.delivery.available_until:
            return Response(
                {"detail": "Delivery time window has closed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        answer = attempt.answers.filter(question_id=question_id).first()
        if not answer:
            return Response(
                {"detail": f"Question {question_id} not found in this attempt."},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = AnswerUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        answer.student_response = serializer.validated_data["student_response"]
        answer.save()

        return Response(
            {
                "attempt_id": attempt.id,
                "question_id": question_id,
                "student_response": answer.student_response,
                "updated_at": answer.updated_at,
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# 3. Submit Attempt View
# ---------------------------------------------------------------------------

class AttemptSubmitView(APIView):
    """
    POST /api/attempts/{id}/submit/

    Finalizes an in-progress attempt:
    - Auto-grades MCQ answers against the snapshot correct_answer.
    - Sets SHORT/LONG answers to pending review.
    - Computes total score so far.
    - Prevents double-submission.
    """

    permission_classes = [IsAuthenticated]
    throttle_classes = [ExamSubmitRateThrottle]

    def post(self, request, pk):
        attempt = Attempt.objects.select_related(
            "delivery", "delivery__paper_version", "delivery__paper_version__paper"
        ).filter(pk=pk).first()

        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)

        if attempt.student_id != request.user.id:
            return Response(
                {"detail": "You cannot submit an attempt that does not belong to you."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if attempt.status in [AttemptStatus.SUBMITTED, AttemptStatus.EVALUATED]:
            return Response(
                {"detail": "Attempt has already been submitted."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Auto-grade objective layers immediately & queue subjective answers for batched AI grading
        from .ai_grader import enqueue_auto_grading
        from .evaluator import ExamEvaluationEngine
        from .models import GradingSource
        engine = ExamEvaluationEngine()

        constraints = getattr(attempt.delivery.paper_version, "constraints_used", {}) or {}
        penalty_rate = float(constraints.get("negative_marking_rate", 0.0) or 0.0)

        with transaction.atomic():
            answers = list(attempt.answers.all())
            has_pending = False
            running_score = 0.0

            for ans in answers:
                snap = ans.question_snapshot
                eval_res = engine.evaluate_answer(
                    question_snapshot=snap,
                    student_response=ans.student_response,
                    negative_marking_penalty=penalty_rate,
                )

                if eval_res.is_correct is None:
                    ans.is_correct = None
                    ans.marks_awarded = None
                    ans.grading_source = GradingSource.AI_QUEUED
                    ans.ai_feedback = "Queued for automated rubric evaluation."
                    ans.save()
                    has_pending = True
                else:
                    raw_awarded = eval_res.marks_awarded or Decimal("0.00")
                    ans.is_correct = eval_res.is_correct
                    if raw_awarded < 0:
                        ans.marks_awarded = Decimal("0.00")
                        ans.negative_deduction = abs(raw_awarded).quantize(Decimal("0.01"))
                    else:
                        ans.marks_awarded = raw_awarded.quantize(Decimal("0.01"))
                        ans.negative_deduction = Decimal("0.00")
                    ans.ai_marks_suggested = ans.marks_awarded
                    ans.ai_confidence = eval_res.confidence
                    ans.ai_feedback = eval_res.feedback
                    ans.grading_source = (
                        GradingSource.AUTO_MATH
                        if eval_res.grading_source == "AUTO_MATH"
                        else GradingSource.AUTO_RULE
                    )
                    ans.save()
                    running_score += float(ans.marks_awarded) - float(ans.negative_deduction)

            attempt.score = max(0.0, running_score)
            attempt.submitted_at = timezone.now()
            attempt.status = (
                AttemptStatus.SUBMITTED if has_pending else AttemptStatus.EVALUATED
            )
            attempt.save()

            if has_pending:
                enqueue_auto_grading(attempt)

            if attempt.status == AttemptStatus.EVALUATED:
                outcome = evaluate_student_progression(attempt)
                if outcome is not None:
                    attempt.progression_outcome = outcome

            log_action(
                user=request.user,
                action="attempt.submitted",
                target=attempt,
                metadata={
                    "attempt_id": attempt.id,
                    "score": float(attempt.score),
                    "status": attempt.status,
                },
            )
            delivery_owner = attempt.delivery.created_by
            paper_title = getattr(attempt.delivery.paper_version.paper, "title", "Exam")
            is_challenge = attempt.delivery.tier_requests.exists()
            stu_name = request.user.get_full_name() or request.user.username
            if delivery_owner:
                notify_user(
                    delivery_owner,
                    title=(
                        f"Challenge Exam Submitted: {paper_title}"
                        if is_challenge
                        else f"Exam Submitted: {paper_title}"
                    ),
                    message=(
                        f"{stu_name} submitted their "
                        f"{'level-upgrade challenge exam' if is_challenge else 'exam'}. "
                        f"{'Ready for grading.' if has_pending else f'Auto-scored {float(attempt.score)}/{float(attempt.max_score)}.'}"
                    ),
                    category=NotificationCategory.EXAM,
                    event_type="attempt.submitted_challenge" if is_challenge else "attempt.submitted",
                    action_url=f"/attempts/{attempt.id}/grade",
                    target_type="attempt",
                    target_id=attempt.id,
                )
            if attempt.status == AttemptStatus.EVALUATED:
                notify_user(
                    attempt.student,
                    title=f"Result Ready: {paper_title}",
                    message=f"You scored {float(attempt.score)}/{float(attempt.max_score)}.",
                    category=NotificationCategory.RESULT,
                    event_type="attempt.evaluated",
                    action_url=f"/attempts/{attempt.id}/result",
                    target_type="attempt",
                    target_id=attempt.id,
                )

        serializer = AttemptSubmitResponseSerializer(attempt)
        return Response(serializer.data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# 4. View Attempt Result
# ---------------------------------------------------------------------------

class AttemptResultView(APIView):
    """
    GET /api/attempts/{id}/result/

    View attempt results:
    - Student sees their own result.
    - Teacher sees results for deliveries they created.
    - Super Admin / School Admin see within their scope.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        attempt = (
            Attempt.objects.select_related(
                "student",
                "delivery",
                "delivery__paper_version",
                "delivery__paper_version__paper",
            )
            .prefetch_related("answers")
            .filter(pk=pk)
            .first()
        )

        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_access_attempt_result(request.user, attempt):
            return Response(
                {"detail": "You do not have permission to view this test result."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if attempt.status == AttemptStatus.IN_PROGRESS:
            return Response(
                {"detail": "Test is still in progress."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Self-heal any queued or stuck auto-grading job after server restarts/deploys
        if attempt.status == AttemptStatus.SUBMITTED:
            from .ai_grader import ensure_worker_running_for_pending
            ensure_worker_running_for_pending()

        # Differentiate student vs teacher response
        if attempt.student_id == request.user.id and request.user.school_id is not None and not request.user.has_capability("VIEW_SCHOOL_WIDE_CONTROLS"):
            serializer = StudentAttemptResultSerializer(attempt)
        else:
            serializer = TeacherAttemptResultSerializer(attempt)

        return Response(serializer.data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# 4b. Download Student Scorecard PDF View (Student / Teacher / Admin)
# ---------------------------------------------------------------------------

class AttemptScorecardPdfView(APIView):
    """
    GET /api/attempts/{id}/download-scorecard/

    Generates and downloads a publication-grade institutional PDF scorecard for an Attempt.
    - Accessible by: owning student, delivery creator teacher, school admin, or super admin.
    - Requires attempt status to be SUBMITTED or EVALUATED (IN_PROGRESS returns 400).
    - Returns application/pdf with Content-Disposition header.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        attempt = (
            Attempt.objects.select_related(
                "student",
                "student__class_section",
                "delivery",
                "delivery__target_class",
                "delivery__paper_version",
                "delivery__paper_version__paper",
                "delivery__paper_version__paper__school",
                "delivery__created_by",
            )
            .prefetch_related("answers")
            .filter(pk=pk)
            .first()
        )

        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_access_attempt_result(request.user, attempt):
            return Response(
                {"detail": "You do not have permission to download this scorecard."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if attempt.status == AttemptStatus.IN_PROGRESS:
            return Response(
                {"detail": "Cannot download scorecard while test is in progress."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from .scorecard_pdf import StudentScorecardPdfService
        service = StudentScorecardPdfService(attempt=attempt)
        pdf_bytes = service.generate()

        student_name = "".join(
            c if c.isalnum() or c in ("-", "_") else "_"
            for c in (attempt.student.get_full_name() or attempt.student.username)
        ).strip("_") or "Student"
        paper_title = "".join(
            c if c.isalnum() or c in ("-", "_") else "_"
            for c in attempt.delivery.paper_version.paper.title
        ).strip("_") or "Exam"

        filename = f"Scorecard_{student_name}_{paper_title}_Attempt{attempt.id}.pdf"

        log_action(
            user=request.user,
            action="attempt.scorecard_downloaded",
            target=attempt,
            metadata={
                "attempt_id": attempt.id,
                "student_id": attempt.student_id,
                "score": float(attempt.score) if attempt.score is not None else None,
                "status": attempt.status,
            },
        )

        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Access-Control-Expose-Headers"] = "Content-Disposition"
        return response


# ---------------------------------------------------------------------------
# 5. Delivery Results Roster View (Teacher)
# ---------------------------------------------------------------------------

class DeliveryResultsView(APIView):
    """
    GET /api/deliveries/{id}/results/

    Teacher roster view: list all students' attempts and scores for a given delivery.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        delivery = (
            Delivery.objects.select_related(
                "paper_version", "paper_version__paper"
            )
            .prefetch_related("assigned_students", "attempts", "attempts__student")
            .filter(pk=pk)
            .first()
        )

        if not delivery:
            return Response({"detail": "Delivery not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_teacher_access_delivery_results(request.user, delivery):
            return Response(
                {"detail": "You do not have permission to view results for this delivery."},
                status=status.HTTP_403_FORBIDDEN,
            )

        attempts_list = list(delivery.attempts.select_related("student").prefetch_related("answers", "grading_jobs").all())
        submitted_count = sum(1 for a in attempts_list if a.status == AttemptStatus.SUBMITTED)
        evaluated_count = sum(1 for a in attempts_list if a.status == AttemptStatus.EVALUATED)

        from .models import GradingJobStatus
        attempt_data = [
            {
                "attempt_id": a.id,
                "student_id": a.student.id,
                "student_username": a.student.username,
                "status": a.status,
                "score": float(a.score) if a.score is not None else None,
                "max_score": float(a.max_score),
                "submitted_at": a.submitted_at,
                "ungraded_count": sum(1 for ans in a.answers.all() if ans.marks_awarded is None),
                "failed_grading_jobs": sum(1 for j in a.grading_jobs.all() if j.status == GradingJobStatus.FAILED),
            }
            for a in attempts_list
        ]

        roster_data = {
            "delivery_id": delivery.id,
            "paper_title": delivery.paper_version.paper.title,
            "version_label": delivery.paper_version.version_label,
            "total_marks": delivery.paper_version.total_marks,
            "total_students_assigned": delivery.assigned_students.count(),
            "attempts_count": len(attempts_list),
            "submitted_count": submitted_count,
            "evaluated_count": evaluated_count,
            "attempts": attempt_data,
        }

        serializer = DeliveryResultsRosterSerializer(roster_data)
        return Response(serializer.data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# 5b. Delivery Gradebook Export View (Teacher/Admin - .xlsx)
# ---------------------------------------------------------------------------

class DeliveryGradebookExportView(APIView):
    """
    GET /api/deliveries/{id}/export-gradebook/

    Exports the complete classroom gradebook for a delivery into a formatted .xlsx file.
    Includes all assigned students, separate MCQ and descriptive marks, and class statistics.
    Query params:
        sort_by: 'roll_number' (default) | 'name' | 'score'
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        delivery = (
            Delivery.objects.select_related(
                "paper_version",
                "paper_version__paper",
                "paper_version__paper__school",
                "target_class",
                "target_class__school",
                "created_by",
            )
            .prefetch_related(
                "assigned_students",
                "assigned_students__class_section",
                "attempts",
                "attempts__student",
                "attempts__answers",
            )
            .filter(pk=pk)
            .first()
        )

        if not delivery:
            return Response({"detail": "Delivery not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_teacher_access_delivery_results(request.user, delivery):
            return Response(
                {"detail": "You do not have permission to export the gradebook for this delivery."},
                status=status.HTTP_403_FORBIDDEN,
            )

        sort_by = request.query_params.get("sort_by", "roll_number")

        from .gradebook_export import GradebookExcelExportService
        service = GradebookExcelExportService(delivery=delivery, sort_by=sort_by)
        xlsx_bytes = service.generate()

        paper = delivery.paper_version.paper
        safe_title = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in paper.title).strip("_") or "Exam"
        class_name = ("_" + delivery.target_class.name.replace(" ", "_")) if delivery.target_class else ""
        filename = f"Gradebook_{safe_title}{class_name}_v{delivery.paper_version.version_label}.xlsx"

        response = HttpResponse(
            xlsx_bytes,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Access-Control-Expose-Headers"] = "Content-Disposition"
        return response


# ---------------------------------------------------------------------------
# 6. Manual Grade View (Teacher)
# ---------------------------------------------------------------------------

class AttemptAnswerGradeView(APIView):
    """
    POST /api/attempts/{id}/answers/{question_id}/grade/

    Teacher manually grades a SHORT_ANSWER or LONG_ANSWER response:
    - Updates marks_awarded and is_correct.
    - Recalculates parent Attempt total score.
    - Sets status = EVALUATED if all questions have been graded.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk, question_id):
        attempt = (
            Attempt.objects.select_related(
                "delivery", "delivery__paper_version", "delivery__paper_version__paper"
            )
            .filter(pk=pk)
            .first()
        )

        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_teacher_access_delivery_results(request.user, attempt.delivery):
            return Response(
                {"detail": "You do not have permission to grade this attempt."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if attempt.status == AttemptStatus.IN_PROGRESS:
            return Response(
                {"detail": "Cannot grade an attempt that is still in progress."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        answer = attempt.answers.filter(question_id=question_id).first()
        if not answer:
            return Response(
                {"detail": f"Question {question_id} not found in this attempt."},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = ManualGradeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        max_marks = float(answer.question_snapshot.get("marks", 0))
        marks_awarded = float(data["marks_awarded"])

        if marks_awarded > max_marks:
            return Response(
                {
                    "marks_awarded": (
                        f"Marks awarded ({marks_awarded}) cannot exceed maximum question marks ({max_marks})."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        is_correct = data.get("is_correct")
        if is_correct is None:
            is_correct = marks_awarded > 0

        with transaction.atomic():
            from .ai_grader import record_teacher_override_example
            from .models import GradingSource

            was_auto = answer.grading_source in (
                GradingSource.AI_GRADED,
                GradingSource.AI_NEEDS_REVIEW,
                GradingSource.AUTO_RULE,
                GradingSource.AUTO_MATH,
            )
            prev_ai_marks = answer.ai_marks_suggested
            answer.marks_awarded = marks_awarded
            answer.negative_deduction = Decimal("0.00")  # Teacher override replaces any prior deduction
            answer.is_correct = is_correct
            answer.grading_source = GradingSource.TEACHER_VERIFIED
            if was_auto:
                answer.teacher_overridden = True
            answer.save()

            if was_auto and (answer.student_response or "").strip():
                school_id = getattr(attempt.delivery.paper_version.paper, "school_id", None)
                record_teacher_override_example(
                    question_snapshot=answer.question_snapshot,
                    student_response=answer.student_response,
                    ai_marks=prev_ai_marks,
                    teacher_marks=Decimal(str(marks_awarded)),
                    school_id=school_id,
                )

            # Recalculate parent score including remaining negative deductions, clamped >= 0
            graded_answers = attempt.answers.all()
            new_score = sum(
                float(a.marks_awarded) - float(a.negative_deduction or Decimal("0.00"))
                for a in graded_answers
                if a.marks_awarded is not None
            )
            attempt.score = max(0.0, new_score)

            # Check if all answers are graded
            all_graded = not graded_answers.filter(marks_awarded__isnull=True).exists()
            if all_graded:
                attempt.status = AttemptStatus.EVALUATED
            attempt.save()

            progression_outcome = None
            if attempt.status == AttemptStatus.EVALUATED:
                progression_outcome = evaluate_student_progression(attempt)

            log_action(
                user=request.user,
                action="answer.graded",
                target=answer,
                metadata={
                    "attempt_id": attempt.id,
                    "question_id": question_id,
                    "marks_awarded": marks_awarded,
                    "attempt_status": attempt.status,
                    "attempt_score": float(attempt.score),
                },
            )
            if attempt.status == AttemptStatus.EVALUATED:
                p_title = getattr(attempt.delivery.paper_version.paper, "title", "Exam")
                notify_user(
                    attempt.student,
                    title=f"Exam Graded: {p_title}",
                    message=f"Final score: {float(attempt.score)}/{float(attempt.max_score)}. Tap to view your result.",
                    category=NotificationCategory.RESULT,
                    event_type="attempt.evaluated",
                    action_url=f"/attempts/{attempt.id}/result",
                    target_type="attempt",
                    target_id=attempt.id,
                )

        return Response(
            {
                "attempt_id": attempt.id,
                "question_id": question_id,
                "marks_awarded": float(answer.marks_awarded),
                "is_correct": answer.is_correct,
                "attempt_score": float(attempt.score),
                "attempt_status": attempt.status,
                "progression_outcome": progression_outcome,
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# 7. Record Proctoring Warning View
# ---------------------------------------------------------------------------

class AttemptProctoringWarningView(APIView):
    """
    POST /api/attempts/{id}/proctoring-warning/

    Logs an anti-cheating proctoring warning during an active test:
    - Verifies attempt belongs to authenticated student and is IN_PROGRESS.
    - Records event_type (e.g. TAB_SWITCH, WINDOW_BLUR, FULLSCREEN_EXIT).
    - Increments warning_count and logs audit trail.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        attempt = Attempt.objects.select_related(
            "student", "delivery", "delivery__paper_version", "delivery__paper_version__paper"
        ).filter(pk=pk).first()

        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)

        if attempt.student_id != request.user.id and not request.user.is_superuser:
            return Response(
                {"detail": "You do not have permission to record proctoring events for this attempt."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Silently ignore proctoring events when Super Admin disabled exam security for this school (testing mode)
        student_school_id = getattr(attempt.student, "school_id", None)
        if student_school_id:
            from schools.models import School
            cfg = School.objects.filter(pk=student_school_id).values_list("config", flat=True).first()
            if isinstance(cfg, dict) and cfg.get("exam_security_enabled", True) is False:
                return Response(
                    {"warning_count": attempt.warning_count, "auto_submitted": False},
                    status=status.HTTP_200_OK,
                )

        event_type = request.data.get("event_type", "TAB_SWITCH")
        details = request.data.get("details", "Student switched tab or window lost focus.")

        attempt.warning_count += 1
        log_entry = {
            "timestamp": timezone.now().isoformat(),
            "warning_number": attempt.warning_count,
            "event_type": event_type,
            "details": details,
        }
        current_logs = list(attempt.proctoring_logs or [])
        current_logs.append(log_entry)
        attempt.proctoring_logs = current_logs

        auto_submitted = False
        if attempt.warning_count >= 5 and attempt.status == AttemptStatus.IN_PROGRESS:
            answers = list(attempt.answers.all())
            has_pending = False
            running_score = 0.0

            from .evaluator import ExamEvaluationEngine
            engine = ExamEvaluationEngine()
            for ans in answers:
                snap = ans.question_snapshot
                eval_res = engine.evaluate_answer(snap, ans.student_response)
                if eval_res.is_correct is None:
                    ans.is_correct = None
                    ans.marks_awarded = None
                    ans.save()
                    has_pending = True
                else:
                    raw_awarded = eval_res.marks_awarded or Decimal("0.00")
                    ans.is_correct = eval_res.is_correct
                    if raw_awarded < 0:
                        ans.marks_awarded = Decimal("0.00")
                        ans.negative_deduction = abs(raw_awarded).quantize(Decimal("0.01"))
                    else:
                        ans.marks_awarded = raw_awarded.quantize(Decimal("0.01"))
                        ans.negative_deduction = Decimal("0.00")
                    ans.save()
                    running_score += float(ans.marks_awarded) - float(ans.negative_deduction)

            attempt.score = max(0.0, running_score)
            attempt.submitted_at = timezone.now()
            attempt.status = (
                AttemptStatus.SUBMITTED if has_pending else AttemptStatus.EVALUATED
            )
            auto_submitted = True

        attempt.save()

        if auto_submitted and attempt.status == AttemptStatus.EVALUATED:
            evaluate_student_progression(attempt)

        # Write immutable audit log entry for Super Admin
        log_action(
            user=request.user,
            action="exam.proctoring_warning",
            target=attempt,
            metadata={
                "attempt_id": attempt.id,
                "student_id": attempt.student_id,
                "student_username": attempt.student.username,
                "delivery_id": attempt.delivery_id,
                "paper_title": getattr(attempt.delivery.paper_version.paper, "title", ""),
                "warning_count": attempt.warning_count,
                "event_type": event_type,
                "details": details,
                "auto_submitted": auto_submitted,
            },
        )
        if attempt.warning_count >= 2 and attempt.delivery.created_by:
            stu_lbl = attempt.student.get_full_name() or attempt.student.username
            p_lbl = getattr(attempt.delivery.paper_version.paper, "title", "Exam")
            notify_user(
                attempt.delivery.created_by,
                title=f"Proctoring Alert: {stu_lbl}",
                message=f"{attempt.warning_count} warnings recorded during {p_lbl}{' (auto-submitted)' if auto_submitted else ''}.",
                category=NotificationCategory.INTEGRITY,
                event_type="exam.proctoring_warning",
                action_url=f"/deliveries/{attempt.delivery_id}/results",
                target_type="delivery",
                target_id=attempt.delivery_id,
            )

        return Response(
            {
                "attempt_id": attempt.id,
                "warning_count": attempt.warning_count,
                "event_type": event_type,
                "details": details,
                "auto_submitted": auto_submitted,
                "status": attempt.status,
                "message": f"Proctoring warning recorded (#{attempt.warning_count}).",
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# 7. Delivery Proctoring Analytics Report View
# ---------------------------------------------------------------------------

class DeliveryProctoringReportView(APIView):
    """
    GET /api/deliveries/{id}/proctoring-report/

    Classroom-wide integrity audit and proctoring anomaly report for teachers & admins.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        delivery = Delivery.objects.select_related("paper_version", "paper_version__paper").filter(pk=pk).first()
        if not delivery:
            return Response({"detail": "Delivery not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_teacher_access_delivery_results(request.user, delivery):
            return Response(
                {"detail": "You do not have permission to view proctoring reports for this delivery."},
                status=status.HTTP_403_FORBIDDEN,
            )

        from .proctoring import ProctoringAnalyticsService
        service = ProctoringAnalyticsService()
        report = service.generate_delivery_report(delivery)
        return Response(report, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# 8. Delivery Batch Evaluation & Gradebook Finalization View
# ---------------------------------------------------------------------------

class DeliveryBatchEvaluateView(APIView):
    """
    POST /api/deliveries/{id}/batch-evaluate/

    Evaluates or re-grades all submitted student attempts for a delivery:
    - Auto-grades objective and numerical questions using ExamEvaluationEngine.
    - Calculates aggregate metrics: mean score, median score, highest, lowest, pass rate.
    - Scoped to Delivery creator teacher, School Admin, or Super Admin.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        delivery = Delivery.objects.select_related("paper_version", "paper_version__paper").filter(pk=pk).first()
        if not delivery:
            return Response({"detail": "Delivery not found."}, status=status.HTTP_404_NOT_FOUND)

        if not can_teacher_access_delivery_results(request.user, delivery):
            return Response(
                {"detail": "You do not have permission to evaluate this delivery."},
                status=status.HTTP_403_FORBIDDEN,
            )

        from .evaluator import ExamEvaluationEngine
        engine = ExamEvaluationEngine()
        constraints = getattr(delivery.paper_version, "constraints_used", {}) or {}
        penalty_rate = float(constraints.get("negative_marking_rate", 0.0) or 0.0)

        attempts = delivery.attempts.filter(status__in=[AttemptStatus.SUBMITTED, AttemptStatus.EVALUATED])
        evaluated_count = 0
        scores: list[float] = []

        with transaction.atomic():
            for att in attempts:
                running_score = 0.0
                has_pending = False
                for ans in att.answers.all():
                    if ans.marks_awarded is not None and ans.is_correct is not None:
                        running_score += float(ans.marks_awarded) - float(ans.negative_deduction or Decimal("0.00"))
                    else:
                        eval_res = engine.evaluate_answer(
                            ans.question_snapshot,
                            ans.student_response,
                            negative_marking_penalty=penalty_rate,
                        )
                        if eval_res.is_correct is None:
                            has_pending = True
                        else:
                            raw_awarded = eval_res.marks_awarded or Decimal("0.00")
                            ans.is_correct = eval_res.is_correct
                            if raw_awarded < 0:
                                ans.marks_awarded = Decimal("0.00")
                                ans.negative_deduction = abs(raw_awarded).quantize(Decimal("0.01"))
                            else:
                                ans.marks_awarded = raw_awarded.quantize(Decimal("0.01"))
                                ans.negative_deduction = Decimal("0.00")
                            ans.save()
                            running_score += float(ans.marks_awarded) - float(ans.negative_deduction)

                att.score = max(0.0, running_score)
                att.status = AttemptStatus.SUBMITTED if has_pending else AttemptStatus.EVALUATED
                att.save()
                if att.status == AttemptStatus.EVALUATED:
                    evaluate_student_progression(att)
                evaluated_count += 1
                scores.append(att.score)

        # Calculate statistics
        total = len(scores)
        mean_score = round(sum(scores) / total, 2) if total > 0 else 0.0
        sorted_scores = sorted(scores)
        median_score = sorted_scores[total // 2] if total > 0 else 0.0
        max_possible = float(delivery.paper_version.total_marks or 0.0)
        pass_threshold = max_possible * 0.40
        passed_count = sum(1 for s in scores if s >= pass_threshold)
        pass_rate_pct = round((passed_count / total) * 100.0, 1) if total > 0 else 0.0

        return Response(
            {
                "delivery_id": delivery.id,
                "evaluated_attempts_count": evaluated_count,
                "statistics": {
                    "total_attempts": total,
                    "mean_score": mean_score,
                    "median_score": median_score,
                    "highest_score": max(scores) if scores else 0.0,
                    "lowest_score": min(scores) if scores else 0.0,
                    "pass_rate_percentage": pass_rate_pct,
                    "passing_score_threshold": pass_threshold,
                },
            },
            status=status.HTTP_200_OK,
        )


class AttemptAcceptAIGradesView(APIView):
    """
    POST /api/attempts/{id}/accept-ai-grades/
    One-click teacher confirmation marking all AI-graded answers TEACHER_VERIFIED.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        from .models import GradingSource

        attempt = Attempt.objects.select_related("delivery", "delivery__paper_version__paper").filter(pk=pk).first()
        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)
        if not can_teacher_access_delivery_results(request.user, attempt.delivery):
            return Response({"detail": "Forbidden."}, status=status.HTTP_403_FORBIDDEN)

        updated = attempt.answers.filter(
            grading_source__in=[GradingSource.AI_GRADED, GradingSource.AI_NEEDS_REVIEW],
            marks_awarded__isnull=False,
        ).update(grading_source=GradingSource.TEACHER_VERIFIED)
        log_action(
            user=request.user,
            action="attempt.ai_grades_accepted",
            target=attempt,
            metadata={"accepted_count": updated},
        )
        return Response({"accepted_count": updated, "attempt_id": attempt.id}, status=status.HTTP_200_OK)


class AttemptRerunAIGradeView(APIView):
    """
    POST /api/attempts/{id}/rerun-ai-grade/
    Re-queues subjective answers (unverified) for batched AI grading.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        from .ai_grader import enqueue_auto_grading
        from .models import GradingSource

        attempt = Attempt.objects.select_related("delivery", "delivery__paper_version__paper").filter(pk=pk).first()
        if not attempt:
            return Response({"detail": "Attempt not found."}, status=status.HTTP_404_NOT_FOUND)
        if not can_teacher_access_delivery_results(request.user, attempt.delivery):
            return Response({"detail": "Forbidden."}, status=status.HTTP_403_FORBIDDEN)

        requeued = attempt.answers.filter(
            grading_source__in=[
                GradingSource.MANUAL_PENDING,
                GradingSource.AI_NEEDS_REVIEW,
                GradingSource.AI_GRADED,
            ],
            teacher_overridden=False,
        ).update(
            grading_source=GradingSource.AI_QUEUED,
            marks_awarded=None,
            is_correct=None,
        )
        if requeued == 0:
            return Response({"detail": "No eligible answers to re-grade."}, status=status.HTTP_400_BAD_REQUEST)

        attempt.status = AttemptStatus.SUBMITTED
        attempt.save(update_fields=["status", "updated_at"])
        job = enqueue_auto_grading(attempt)
        return Response(
            {"job_id": job.id, "requeued_count": requeued, "attempt_id": attempt.id},
            status=status.HTTP_202_ACCEPTED,
        )


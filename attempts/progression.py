"""
Approval-Based Per-Subject Student Tier Progression Engine.

Evaluates a student's steady mastery whenever an Attempt enters `EVALUATED` status:
- NEVER automatically changes `proficiency_tier` (neither upgrade nor downgrade).
- Single-subject papers update the student's `StudentSubjectTier` for that subject.
- Multi-subject papers do not distort individual subject streaks.
- When upgrade criteria are met -> sets `eligible_for_upgrade = True` so the student
  can request an upgrade from their assigned class/subject teacher.
- When downgrade criteria are met -> sets `eligible_for_downgrade = True` and creates
  (or refreshes) a pending `DOWNGRADE_REVIEW` TierRequest for teacher approval.
- Teachers can approve a request to ANY tier (1..10) or reject with a custom cooldown
  period (in days, e.g. 0, 2, 7, 14, ...).
- Idempotent per Attempt via `attempt.progression_evaluated`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional

from django.db import transaction
from django.utils import timezone

from attempts.models import Attempt, AttemptStatus
from core.audit import log_action
from core.models import NotificationCategory
from core.notifications import notify_user
from users.models import (
    StudentSubjectTier,
    TierChangeDirection,
    TierProgressionLog,
    TierRequest,
    TierRequestStatus,
    TierRequestType,
    User,
)
from users.tier_routing import (
    extract_paper_single_subject,
    get_or_create_student_subject_tier,
    normalize_subject_key,
    resolve_teacher_for_student_subject,
)
from users.tiers import get_proficiency_label

# Default rules (can be overridden per school via school.config["tier_progression"])
DEFAULT_MIN_SUBSTANTIVE_MARKS = 10.0
DEFAULT_UPGRADE_THRESHOLD_PCT = 82.0
DEFAULT_UPGRADE_STREAK_REQUIRED = 3
DEFAULT_UPGRADE_ROLLING_AVG_MIN = 85.0
DEFAULT_UPGRADE_ROLLING_LATEST_MIN = 78.0
DEFAULT_UPGRADE_ROLLING_EXAMS_MIN = 4
DEFAULT_MAX_WARNINGS_FOR_UPGRADE = 2

DEFAULT_STEADY_THRESHOLD_PCT = 55.0
DEFAULT_DOWNGRADE_THRESHOLD_PCT = 40.0
DEFAULT_SUPPORT_FLAG_STREAK = 3
DEFAULT_DOWNGRADE_STREAK_REQUIRED = 5
DEFAULT_DOWNGRADE_ROLLING_AVG_MAX = 42.0

EWMA_WEIGHTS = (0.35, 0.25, 0.20, 0.12, 0.08)


@dataclass
class ProgressionPolicy:
    min_substantive_marks: float = DEFAULT_MIN_SUBSTANTIVE_MARKS
    upgrade_threshold_pct: float = DEFAULT_UPGRADE_THRESHOLD_PCT
    upgrade_streak_required: int = DEFAULT_UPGRADE_STREAK_REQUIRED
    upgrade_rolling_avg_min: float = DEFAULT_UPGRADE_ROLLING_AVG_MIN
    upgrade_rolling_latest_min: float = DEFAULT_UPGRADE_ROLLING_LATEST_MIN
    upgrade_rolling_exams_min: int = DEFAULT_UPGRADE_ROLLING_EXAMS_MIN
    max_warnings_for_upgrade: int = DEFAULT_MAX_WARNINGS_FOR_UPGRADE
    steady_threshold_pct: float = DEFAULT_STEADY_THRESHOLD_PCT
    downgrade_threshold_pct: float = DEFAULT_DOWNGRADE_THRESHOLD_PCT
    support_flag_streak: int = DEFAULT_SUPPORT_FLAG_STREAK
    downgrade_streak_required: int = DEFAULT_DOWNGRADE_STREAK_REQUIRED
    downgrade_rolling_avg_max: float = DEFAULT_DOWNGRADE_ROLLING_AVG_MAX

    @classmethod
    def for_student(cls, student: User) -> "ProgressionPolicy":
        school_cfg = getattr(getattr(student, "school", None), "config", None) or {}
        tp = school_cfg.get("tier_progression") or {}
        return cls(
            min_substantive_marks=float(tp.get("min_substantive_marks", DEFAULT_MIN_SUBSTANTIVE_MARKS)),
            upgrade_threshold_pct=float(tp.get("upgrade_threshold_pct", DEFAULT_UPGRADE_THRESHOLD_PCT)),
            upgrade_streak_required=int(tp.get("upgrade_streak_required", DEFAULT_UPGRADE_STREAK_REQUIRED)),
            upgrade_rolling_avg_min=float(tp.get("upgrade_rolling_avg_min", DEFAULT_UPGRADE_ROLLING_AVG_MIN)),
            upgrade_rolling_latest_min=float(tp.get("upgrade_rolling_latest_min", DEFAULT_UPGRADE_ROLLING_LATEST_MIN)),
            upgrade_rolling_exams_min=int(tp.get("upgrade_rolling_exams_min", DEFAULT_UPGRADE_ROLLING_EXAMS_MIN)),
            max_warnings_for_upgrade=int(tp.get("max_warnings_for_upgrade", DEFAULT_MAX_WARNINGS_FOR_UPGRADE)),
            steady_threshold_pct=float(tp.get("steady_threshold_pct", DEFAULT_STEADY_THRESHOLD_PCT)),
            downgrade_threshold_pct=float(tp.get("downgrade_threshold_pct", DEFAULT_DOWNGRADE_THRESHOLD_PCT)),
            support_flag_streak=int(tp.get("support_flag_streak", DEFAULT_SUPPORT_FLAG_STREAK)),
            downgrade_streak_required=int(tp.get("downgrade_streak_required", DEFAULT_DOWNGRADE_STREAK_REQUIRED)),
            downgrade_rolling_avg_max=float(tp.get("downgrade_rolling_avg_max", DEFAULT_DOWNGRADE_ROLLING_AVG_MAX)),
        )


def compute_rolling_weighted_average(
    student: User,
    *,
    min_marks: float = DEFAULT_MIN_SUBSTANTIVE_MARKS,
    max_attempts: int = 5,
    subject_key: str = "",
) -> float:
    """
    Compute recency-weighted average percentage across the student's recent
    substantive evaluated attempts (optionally scoped to a single subject).
    """
    limit = max(1, min(5, int(max_attempts or 5)))
    qs = (
        Attempt.objects.filter(
            student=student,
            status=AttemptStatus.EVALUATED,
            max_score__gte=Decimal(str(min_marks)),
        )
        .exclude(score__isnull=True)
        .select_related("delivery__paper_version__paper__chapter__book")
        .order_by("-submitted_at", "-id")
    )
    if not subject_key:
        recent = list(qs[:limit])
    else:
        norm_target = normalize_subject_key(subject_key)
        recent = []
        for att in qs[:30]:
            subj = extract_paper_single_subject(att.delivery.paper_version.paper)
            if subj and normalize_subject_key(subj) == norm_target:
                recent.append(att)
                if len(recent) >= limit:
                    break

    if not recent:
        return 0.0

    weighted_sum = 0.0
    total_w = 0.0
    for idx, att in enumerate(recent):
        m_score = float(att.max_score or 0)
        if m_score <= 0:
            continue
        pct = min(100.0, max(0.0, (float(att.score or 0) / m_score) * 100.0))
        w = EWMA_WEIGHTS[idx] if idx < len(EWMA_WEIGHTS) else EWMA_WEIGHTS[-1]
        weighted_sum += pct * w
        total_w += w

    return round(weighted_sum / total_w, 2) if total_w > 0 else 0.0


def _compute_peer_calibrated_pct(attempt: Attempt, raw_pct: float) -> float:
    """
    Add a bounded (+5 pt) toughness adjustment when >= 3 peers took the same
    delivery and class average was low (< 55%), provided student clearly beat peers (+20 pts).
    Never lowers raw_pct.
    """
    peer_qs = Attempt.objects.filter(
        delivery_id=attempt.delivery_id,
        status=AttemptStatus.EVALUATED,
        max_score__gt=0,
    ).exclude(score__isnull=True)
    peer_pcts: List[float] = []
    for p in peer_qs.only("score", "max_score"):
        ms = float(p.max_score or 0)
        if ms > 0:
            peer_pcts.append((float(p.score or 0) / ms) * 100.0)
    if len(peer_pcts) < 3:
        return raw_pct
    peer_mean = sum(peer_pcts) / len(peer_pcts)
    if peer_mean < 55.0 and raw_pct >= peer_mean + 20.0 and raw_pct >= 75.0:
        return round(min(100.0, raw_pct + 5.0), 2)
    return raw_pct


def _base_outcome(
    *,
    status_code: str,
    subject: str,
    from_tier: int,
    to_tier: int,
    streak_up: int,
    streak_needed_up: int,
    streak_down: int,
    downgrade_needed: int,
    support_flag: bool,
    eligible_for_upgrade: bool,
    eligible_for_downgrade: bool,
    rolling_average: float,
    exam_percentage: float,
    message: str,
    direction: Optional[str] = None,
    downgrade_request_id: Optional[int] = None,
) -> Dict[str, Any]:
    next_tier = min(10, to_tier + 1) if to_tier < 10 else None
    return {
        "status": status_code,
        "subject": subject,
        "direction": direction,
        "from_tier": from_tier,
        "to_tier": to_tier,
        "from_label": get_proficiency_label(from_tier),
        "to_label": get_proficiency_label(to_tier),
        "next_tier": next_tier,
        "next_tier_label": get_proficiency_label(next_tier) if next_tier else None,
        "streak_up": streak_up,
        "streak_needed_up": streak_needed_up,
        "streak_down": streak_down,
        "downgrade_needed": downgrade_needed,
        "support_flag": support_flag,
        "eligible_for_upgrade": eligible_for_upgrade,
        "eligible_for_downgrade": eligible_for_downgrade,
        "rolling_average": rolling_average,
        "exam_percentage": exam_percentage,
        "downgrade_request_id": downgrade_request_id,
        "message": message,
    }


@transaction.atomic
def evaluate_student_progression(attempt_or_id: Attempt | int) -> Optional[Dict[str, Any]]:
    """
    Evaluate approval-based progression eligibility after an Attempt enters `EVALUATED`.
    NEVER auto-upgrades or auto-downgrades any tier.
    """
    att_id = attempt_or_id.pk if isinstance(attempt_or_id, Attempt) else int(attempt_or_id)
    attempt = (
        Attempt.objects.select_for_update(of=("self",))
        .select_related(
            "student",
            "student__school",
            "student__class_section",
            "delivery",
            "delivery__created_by",
            "delivery__paper_version",
            "delivery__paper_version__paper",
            "delivery__paper_version__paper__chapter",
            "delivery__paper_version__paper__chapter__book",
        )
        .filter(pk=att_id)
        .first()
    )
    if not attempt or attempt.status != AttemptStatus.EVALUATED or attempt.progression_evaluated:
        return getattr(attempt, "progression_outcome", None) or None

    student = (
        User.objects.select_for_update(of=("self",))
        .select_related("school", "class_section")
        .get(pk=attempt.student_id)
    )
    policy = ProgressionPolicy.for_student(student)

    max_score = float(attempt.max_score or 0)
    score = float(attempt.score or 0)
    raw_pct = round(min(100.0, max(0.0, (score / max_score) * 100.0)), 2) if max_score > 0 else 0.0

    attempt.progression_evaluated = True

    paper = attempt.delivery.paper_version.paper
    subject_name = extract_paper_single_subject(paper)
    if not subject_name:
        current_tier = max(1, min(10, int(student.proficiency_tier or 1)))
        outcome = _base_outcome(
            status_code="MULTI_SUBJECT_SKIPPED",
            subject="",
            from_tier=current_tier,
            to_tier=current_tier,
            streak_up=0,
            streak_needed_up=policy.upgrade_streak_required,
            streak_down=0,
            downgrade_needed=policy.downgrade_streak_required,
            support_flag=False,
            eligible_for_upgrade=False,
            eligible_for_downgrade=False,
            rolling_average=compute_rolling_weighted_average(student, min_marks=policy.min_substantive_marks),
            exam_percentage=raw_pct,
            message="Multi-subject exam recorded without changing individual subject streaks.",
        )
        attempt.progression_outcome = outcome
        attempt.save(update_fields=["progression_evaluated", "progression_outcome"])
        return outcome

    subject_tier = get_or_create_student_subject_tier(student, subject_name)
    subject_key = subject_tier.subject_key
    current_tier = max(1, min(10, int(subject_tier.proficiency_tier or 1)))

    if student.tier_locked or subject_tier.tier_locked:
        rolling_avg = compute_rolling_weighted_average(
            student,
            min_marks=policy.min_substantive_marks,
            max_attempts=max(1, subject_tier.tier_exams_since_change),
            subject_key=subject_key,
        )
        outcome = _base_outcome(
            status_code="LOCKED",
            subject=subject_tier.subject,
            from_tier=current_tier,
            to_tier=current_tier,
            streak_up=subject_tier.tier_streak_up,
            streak_needed_up=policy.upgrade_streak_required,
            streak_down=subject_tier.tier_streak_down,
            downgrade_needed=policy.downgrade_streak_required,
            support_flag=subject_tier.tier_support_flag,
            eligible_for_upgrade=subject_tier.eligible_for_upgrade,
            eligible_for_downgrade=subject_tier.eligible_for_downgrade,
            rolling_average=rolling_avg,
            exam_percentage=raw_pct,
            message=f"Progression for {subject_tier.subject} is currently paused by your teacher.",
        )
        attempt.progression_outcome = outcome
        attempt.save(update_fields=["progression_evaluated", "progression_outcome"])
        return outcome

    if max_score < policy.min_substantive_marks:
        rolling_avg = compute_rolling_weighted_average(
            student,
            min_marks=policy.min_substantive_marks,
            max_attempts=max(1, subject_tier.tier_exams_since_change),
            subject_key=subject_key,
        )
        outcome = _base_outcome(
            status_code="BELOW_MIN_MARKS",
            subject=subject_tier.subject,
            from_tier=current_tier,
            to_tier=current_tier,
            streak_up=subject_tier.tier_streak_up,
            streak_needed_up=policy.upgrade_streak_required,
            streak_down=subject_tier.tier_streak_down,
            downgrade_needed=policy.downgrade_streak_required,
            support_flag=subject_tier.tier_support_flag,
            eligible_for_upgrade=subject_tier.eligible_for_upgrade,
            eligible_for_downgrade=subject_tier.eligible_for_downgrade,
            rolling_average=rolling_avg,
            exam_percentage=raw_pct,
            message="Practice exercise recorded without impacting milestone streaks.",
        )
        attempt.progression_outcome = outcome
        attempt.save(update_fields=["progression_evaluated", "progression_outcome"])
        return outcome

    effective_pct = _compute_peer_calibrated_pct(attempt, raw_pct)
    version = attempt.delivery.paper_version
    exam_tier = getattr(version, "proficiency_tier", None)
    proctoring_ok = int(attempt.warning_count or 0) <= policy.max_warnings_for_upgrade
    tier_aligned_for_upgrade = exam_tier is None or int(exam_tier) >= current_tier

    subject_tier.tier_exams_since_change += 1
    subject_tier.last_trigger_attempt = attempt
    rolling_avg = compute_rolling_weighted_average(
        student,
        min_marks=policy.min_substantive_marks,
        max_attempts=min(5, max(1, subject_tier.tier_exams_since_change)),
        subject_key=subject_key,
    )

    status_code = "STEADY"
    reason_msg = (
        f"Completed {subject_tier.subject} exam with {raw_pct:.0f}% on "
        f"{get_proficiency_label(current_tier)} track."
    )
    downgrade_request_id: Optional[int] = None

    # 1. Update streaks (per subject)
    qualifies_strong = (
        effective_pct >= policy.upgrade_threshold_pct
        and tier_aligned_for_upgrade
        and proctoring_ok
    )

    if qualifies_strong:
        subject_tier.tier_streak_up += 1
        subject_tier.tier_streak_down = 0
        subject_tier.tier_support_flag = False
        subject_tier.eligible_for_downgrade = False
        subject_tier.eligible_downgrade_reason = ""
    elif raw_pct >= policy.steady_threshold_pct or not proctoring_ok:
        subject_tier.tier_streak_up = 0
        if raw_pct >= policy.steady_threshold_pct:
            subject_tier.tier_streak_down = 0
            subject_tier.tier_support_flag = False
            subject_tier.eligible_for_downgrade = False
            subject_tier.eligible_downgrade_reason = ""
    elif raw_pct < policy.downgrade_threshold_pct:
        subject_tier.tier_streak_up = 0
        subject_tier.tier_streak_down += 1
        subject_tier.eligible_for_upgrade = False
        subject_tier.eligible_upgrade_reason = ""
        if subject_tier.tier_streak_down >= policy.support_flag_streak:
            subject_tier.tier_support_flag = True
    else:
        subject_tier.tier_streak_up = 0
        subject_tier.tier_streak_down = 0
        subject_tier.tier_support_flag = False

    # 2. Check Upgrade Eligibility (NO auto-upgrade — flag for student request)
    cooldown_passed = subject_tier.tier_exams_since_change >= policy.upgrade_streak_required
    rolling_upgrade_ok = (
        subject_tier.tier_exams_since_change >= policy.upgrade_rolling_exams_min
        and rolling_avg >= policy.upgrade_rolling_avg_min
        and raw_pct >= policy.upgrade_rolling_latest_min
        and tier_aligned_for_upgrade
        and proctoring_ok
    )
    if current_tier < 10 and cooldown_passed and (
        subject_tier.tier_streak_up >= policy.upgrade_streak_required or rolling_upgrade_ok
    ):
        next_lbl = get_proficiency_label(min(10, current_tier + 1))
        subject_tier.eligible_for_upgrade = True
        subject_tier.eligible_upgrade_reason = (
            f"Eligible to move from {get_proficiency_label(current_tier)} to {next_lbl} "
            f"in {subject_tier.subject} ({raw_pct:.0f}% latest, {rolling_avg:.0f}% rolling avg). "
            f"Send a request to your teacher for approval."
        )
        status_code = "ELIGIBLE_UPGRADE"
        reason_msg = subject_tier.eligible_upgrade_reason
        log_action(
            user=student,
            action="user.tier_upgrade_eligible",
            target=student,
            metadata={
                "subject": subject_tier.subject,
                "current_tier": current_tier,
                "suggested_tier": min(10, current_tier + 1),
                "attempt_id": attempt.id,
                "exam_percentage": raw_pct,
                "rolling_average": rolling_avg,
            },
        )
        notify_user(
            student,
            title=f"You're Ready for {next_lbl} in {subject_tier.subject}!",
            message=f"Great work! Open My Tracks to send an upgrade request to your teacher.",
            category=NotificationCategory.TRACK,
            event_type="tier.upgrade_eligible",
            action_url="/my-levels",
            target_type="tier_track",
            target_id=subject_key,
        )

    # 3. Check Downgrade Review Eligibility (NO auto-downgrade — create teacher review request)
    elif (
        current_tier > 1
        and subject_tier.tier_exams_since_change >= policy.downgrade_streak_required
        and subject_tier.tier_streak_down >= policy.downgrade_streak_required
        and rolling_avg < policy.downgrade_rolling_avg_max
    ):
        suggested_down = max(1, current_tier - 1)
        down_reason = (
            f"Suggested support review for {subject_tier.subject}: "
            f"{get_proficiency_label(current_tier)} -> {get_proficiency_label(suggested_down)} "
            f"({subject_tier.tier_streak_down} consecutive exams below "
            f"{policy.downgrade_threshold_pct:.0f}%, {rolling_avg:.0f}% rolling avg)."
        )
        subject_tier.eligible_for_downgrade = True
        subject_tier.eligible_downgrade_reason = down_reason
        status_code = "DOWNGRADE_REVIEW_READY"
        reason_msg = (
            f"Support review flagged for your teacher in {subject_tier.subject}. "
            f"Your track stays {get_proficiency_label(current_tier)} unless your teacher approves a change."
        )

        # Create or reuse pending DOWNGRADE_REVIEW request for the assigned subject teacher
        existing_req = TierRequest.objects.filter(
            student=student,
            subject_key=subject_key,
            request_type=TierRequestType.DOWNGRADE_REVIEW,
            status__in=[TierRequestStatus.PENDING, TierRequestStatus.IN_EVALUATION],
        ).first()
        teacher, routing_source = resolve_teacher_for_student_subject(student, subject_tier.subject)
        snapshot = {
            "attempt_id": attempt.id,
            "exam_percentage": raw_pct,
            "rolling_average": rolling_avg,
            "streak_down": subject_tier.tier_streak_down,
            "reason": down_reason,
        }
        if existing_req:
            existing_req.eligibility_snapshot = snapshot
            existing_req.current_tier = current_tier
            existing_req.requested_tier = suggested_down
            if existing_req.assigned_teacher_id is None and teacher is not None:
                existing_req.assigned_teacher = teacher
                existing_req.routing_source = routing_source
            existing_req.save(
                update_fields=[
                    "eligibility_snapshot",
                    "current_tier",
                    "requested_tier",
                    "assigned_teacher",
                    "routing_source",
                    "updated_at",
                ]
            )
            downgrade_request_id = existing_req.id
        else:
            req = TierRequest.objects.create(
                student=student,
                school=student.school,
                class_section=student.class_section,
                subject=subject_tier.subject,
                subject_key=subject_key,
                request_type=TierRequestType.DOWNGRADE_REVIEW,
                status=TierRequestStatus.PENDING,
                current_tier=current_tier,
                requested_tier=suggested_down,
                assigned_teacher=teacher,
                routing_source=routing_source,
                eligibility_snapshot=snapshot,
            )
            downgrade_request_id = req.id

        log_action(
            user=student,
            action="user.tier_downgrade_review_flagged",
            target=student,
            metadata={
                "subject": subject_tier.subject,
                "current_tier": current_tier,
                "suggested_tier": suggested_down,
                "attempt_id": attempt.id,
                "request_id": downgrade_request_id,
                "assigned_teacher_id": teacher.id if teacher else None,
            },
        )
        if teacher is not None and downgrade_request_id:
            notify_user(
                teacher,
                title=f"Support Review Flagged — {subject_tier.subject}",
                message=(
                    f"{student.get_full_name() or student.username} has consecutive low scores "
                    f"({rolling_avg:.0f}% rolling avg). Review before any track change."
                ),
                category=NotificationCategory.REQUEST,
                event_type="tier.downgrade_review",
                action_url="/tier-requests",
                target_type="tier_request",
                target_id=downgrade_request_id,
            )
    else:
        if subject_tier.eligible_for_upgrade and current_tier < 10:
            status_code = "ELIGIBLE_UPGRADE"
            reason_msg = subject_tier.eligible_upgrade_reason
        elif subject_tier.tier_streak_up > 0 and current_tier < 10:
            remaining = max(1, policy.upgrade_streak_required - subject_tier.tier_streak_up)
            next_lbl = get_proficiency_label(current_tier + 1)
            status_code = "STREAK_BUILDING"
            reason_msg = (
                f"{subject_tier.subject} Challenge Streak: {subject_tier.tier_streak_up} of "
                f"{policy.upgrade_streak_required} strong exams complete "
                f"({remaining} more to become eligible for {next_lbl})!"
            )
        elif subject_tier.tier_support_flag:
            status_code = "SUPPORT_BUFFER"
            reason_msg = (
                f"Keep building fundamentals in {subject_tier.subject} on "
                f"{get_proficiency_label(current_tier)} — guided review recommended."
            )
        elif not proctoring_ok:
            status_code = "PROCTORING_HOLD"
            reason_msg = "Attempt excluded from milestone streak due to proctoring warnings."

    subject_tier.save(
        update_fields=[
            "tier_streak_up",
            "tier_streak_down",
            "tier_exams_since_change",
            "tier_support_flag",
            "eligible_for_upgrade",
            "eligible_upgrade_reason",
            "eligible_for_downgrade",
            "eligible_downgrade_reason",
            "last_trigger_attempt",
            "updated_at",
        ]
    )

    outcome = _base_outcome(
        status_code=status_code,
        subject=subject_tier.subject,
        from_tier=current_tier,
        to_tier=current_tier,
        streak_up=subject_tier.tier_streak_up,
        streak_needed_up=policy.upgrade_streak_required,
        streak_down=subject_tier.tier_streak_down,
        downgrade_needed=policy.downgrade_streak_required,
        support_flag=subject_tier.tier_support_flag,
        eligible_for_upgrade=subject_tier.eligible_for_upgrade,
        eligible_for_downgrade=subject_tier.eligible_for_downgrade,
        rolling_average=rolling_avg,
        exam_percentage=raw_pct,
        message=reason_msg,
        direction=None,
        downgrade_request_id=downgrade_request_id,
    )
    attempt.progression_outcome = outcome
    attempt.save(update_fields=["progression_evaluated", "progression_outcome"])
    return outcome


@transaction.atomic
def record_manual_tier_change(
    *,
    student: User,
    new_tier: int,
    changed_by: Optional[User] = None,
    reason: str = "",
    subject: str = "",
    direction: str = TierChangeDirection.TEACHER_MANUAL,
) -> Optional[TierProgressionLog]:
    """
    Record an explicit teacher/admin tier change and reset streaks/eligibility flags.
    If `subject` is provided, updates that `StudentSubjectTier` record; otherwise
    updates the student's fallback `User.proficiency_tier`.
    """
    target_tier = max(1, min(10, int(new_tier)))

    if subject and subject.strip():
        subject_tier = get_or_create_student_subject_tier(student, subject.strip())
        old_tier = max(1, min(10, int(subject_tier.proficiency_tier or 1)))
        if old_tier == target_tier:
            return None
        subject_tier.proficiency_tier = target_tier
        subject_tier.tier_streak_up = 0
        subject_tier.tier_streak_down = 0
        subject_tier.tier_exams_since_change = 0
        subject_tier.tier_support_flag = False
        subject_tier.eligible_for_upgrade = False
        subject_tier.eligible_upgrade_reason = ""
        subject_tier.eligible_for_downgrade = False
        subject_tier.eligible_downgrade_reason = ""
        subject_tier.tier_last_changed_at = timezone.now()
        subject_tier.save(
            update_fields=[
                "proficiency_tier",
                "tier_streak_up",
                "tier_streak_down",
                "tier_exams_since_change",
                "tier_support_flag",
                "eligible_for_upgrade",
                "eligible_upgrade_reason",
                "eligible_for_downgrade",
                "eligible_downgrade_reason",
                "tier_last_changed_at",
                "updated_at",
            ]
        )
        msg = reason.strip() or (
            f"Updated {subject_tier.subject} from {get_proficiency_label(old_tier)} "
            f"to {get_proficiency_label(target_tier)}."
        )
        return TierProgressionLog.objects.create(
            student=student,
            subject=subject_tier.subject,
            from_tier=old_tier,
            to_tier=target_tier,
            direction=direction,
            reason=msg,
            changed_by=changed_by,
            rolling_average=Decimal(
                str(compute_rolling_weighted_average(student, subject_key=subject_tier.subject_key))
            ),
            streak_count=0,
        )

    old_tier = max(1, min(10, int(student.proficiency_tier or 1)))
    if old_tier == target_tier:
        return None

    student.proficiency_tier = target_tier
    student.tier_streak_up = 0
    student.tier_streak_down = 0
    student.tier_exams_since_change = 0
    student.tier_support_flag = False
    student.tier_last_changed_at = timezone.now()
    student.save(
        update_fields=[
            "proficiency_tier",
            "tier_streak_up",
            "tier_streak_down",
            "tier_exams_since_change",
            "tier_support_flag",
            "tier_last_changed_at",
        ]
    )

    msg = reason.strip() or (
        f"Updated by instructor from {get_proficiency_label(old_tier)} "
        f"to {get_proficiency_label(target_tier)}."
    )
    return TierProgressionLog.objects.create(
        student=student,
        subject="",
        from_tier=old_tier,
        to_tier=target_tier,
        direction=direction,
        reason=msg,
        changed_by=changed_by,
        rolling_average=Decimal(str(compute_rolling_weighted_average(student))),
        streak_count=0,
    )


@transaction.atomic
def apply_tier_request_decision(
    *,
    tier_request: TierRequest,
    decided_by: User,
    decision: str,
    target_tier: Optional[int] = None,
    comment: str = "",
    cooldown_days: int = 0,
) -> TierRequest:
    """
    Finalize a TierRequest by either APPROVING (moving student to ANY teacher-chosen
    tier 1..10 for that subject) or REJECTING (with a custom cooldown period in days).
    """
    req = (
        TierRequest.objects.select_for_update(of=("self",))
        .select_related("student")
        .get(pk=tier_request.pk)
    )
    now = timezone.now()
    student = req.student
    subject_tier = get_or_create_student_subject_tier(student, req.subject)

    decision_upper = (decision or "").strip().upper()
    if decision_upper == "APPROVE":
        chosen_tier = int(target_tier if target_tier is not None else req.requested_tier)
        chosen_tier = max(1, min(10, chosen_tier))

        old_tier = subject_tier.proficiency_tier
        reason = comment.strip() or (
            f"Approved {req.get_request_type_display()} for {req.subject}: "
            f"{get_proficiency_label(old_tier)} -> {get_proficiency_label(chosen_tier)}."
        )
        record_manual_tier_change(
            student=student,
            new_tier=chosen_tier,
            changed_by=decided_by,
            reason=reason,
            subject=req.subject,
            direction=TierChangeDirection.REQUEST_APPROVED,
        )
        # Ensure cooldown is cleared on approval
        subject_tier.refresh_from_db()
        subject_tier.cooldown_until = None
        subject_tier.save(update_fields=["cooldown_until", "updated_at"])

        req.status = TierRequestStatus.APPROVED
        req.teacher_decision_tier = chosen_tier
        req.teacher_comment = comment.strip()
        req.decided_by = decided_by
        req.decided_at = now
        req.cooldown_days = 0
        req.cooldown_until = None
        req.save(
            update_fields=[
                "status",
                "teacher_decision_tier",
                "teacher_comment",
                "decided_by",
                "decided_at",
                "cooldown_days",
                "cooldown_until",
                "updated_at",
            ]
        )
        log_action(
            user=decided_by,
            action="user.tier_request_approved",
            target=req,
            metadata={
                "student_id": student.id,
                "subject": req.subject,
                "from_tier": old_tier,
                "to_tier": chosen_tier,
                "request_type": req.request_type,
            },
        )
        notify_user(
            student,
            title=f"Track Request Approved — {req.subject}",
            message=f"Congratulations! Your {req.subject} track is now {get_proficiency_label(chosen_tier)}.",
            category=NotificationCategory.TRACK,
            event_type="tier_request.approved",
            action_url="/my-levels",
            target_type="tier_request",
            target_id=req.id,
        )
        return req

    if decision_upper == "REJECT":
        days = max(0, int(cooldown_days or 0))
        cd_until = (now + timedelta(days=days)) if days > 0 else None

        subject_tier.cooldown_until = cd_until
        if req.request_type == TierRequestType.UPGRADE_ELIGIBLE:
            subject_tier.eligible_for_upgrade = False
            subject_tier.eligible_upgrade_reason = ""
            subject_tier.tier_streak_up = 0
        elif req.request_type == TierRequestType.DOWNGRADE_REVIEW:
            subject_tier.eligible_for_downgrade = False
            subject_tier.eligible_downgrade_reason = ""
            subject_tier.tier_streak_down = 0
            subject_tier.tier_support_flag = False
        subject_tier.save(
            update_fields=[
                "cooldown_until",
                "eligible_for_upgrade",
                "eligible_upgrade_reason",
                "tier_streak_up",
                "eligible_for_downgrade",
                "eligible_downgrade_reason",
                "tier_streak_down",
                "tier_support_flag",
                "updated_at",
            ]
        )

        req.status = TierRequestStatus.REJECTED
        req.teacher_comment = comment.strip()
        req.decided_by = decided_by
        req.decided_at = now
        req.cooldown_days = days
        req.cooldown_until = cd_until
        req.save(
            update_fields=[
                "status",
                "teacher_comment",
                "decided_by",
                "decided_at",
                "cooldown_days",
                "cooldown_until",
                "updated_at",
            ]
        )
        log_action(
            user=decided_by,
            action="user.tier_request_rejected",
            target=req,
            metadata={
                "student_id": student.id,
                "subject": req.subject,
                "cooldown_days": days,
                "request_type": req.request_type,
            },
        )
        cd_text = f" You can submit a new request in {days} day(s)." if days > 0 else ""
        notify_user(
            student,
            title=f"Track Request Not Approved — {req.subject}",
            message=(comment.strip() or f"Your teacher declined the {req.subject} request for now.") + cd_text,
            category=NotificationCategory.TRACK,
            event_type="tier_request.rejected",
            action_url="/my-levels",
            target_type="tier_request",
            target_id=req.id,
        )
        return req

    raise ValueError(f"Unsupported tier request decision: {decision!r}")

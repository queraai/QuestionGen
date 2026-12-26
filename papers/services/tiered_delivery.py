"""
Tier-Matched Class Assignment, Missing-Tier Gap Detection & Random Tier-Locked Delivery (Phase 4).

Supports:
1. Auditing a ClassSection (or explicit student roster) against a Paper's existing finalized
   tiered versions (`proficiency_tier` 1..10):
   - Counts total & unassigned students per tier
   - Identifies `matched_tiers` (ready for immediate assignment/print)
   - Identifies `missing_tiers` (non-blocking informational notice, never an error) so teachers
     can quick-generate missing intermediate tiers (e.g. Tiers 3 & 4 between 2 and 5) using saved
     PDF text or Question Bank without re-scanning PDFs.
2. Strict random tier-locked ONLINE delivery (`execute_tiered_delivery`):
   - Students in Tier T ONLY receive a PaperVersion generated for Tier T.
   - Within Tier T, unassigned students are randomly shuffled and distributed evenly across the
     selected/available finalized paraphrased variants (`T{t}-S1..T{t}-Sk`).
   - All deliveries created in one dispatch share a `batch_id` UUID.
   - Leaves unmatched-tier students cleanly reported in `remaining_unmatched_tiers` so the teacher
     can generate & assign them right afterward without double-assigning already-assigned students.
3. Customizable PRINT pack dispatch (`mode="PRINT"`):
   - Teacher selects which tiers and how many paraphrased sets per tier to include, creating
     tracked PRINT Delivery records sharing `batch_id` and returning printable set metadata.
"""

from __future__ import annotations

import random
import uuid
from collections import defaultdict
from typing import Any, Dict, List, Optional

from django.db import transaction
from django.db.models import Q

from core.audit import log_action
from papers.models import (
    Delivery,
    DeliveryMode,
    DeliveryStatus,
    Paper,
    PaperVersion,
    VersionStatus,
)
from users.models import User
from users.tiers import get_proficiency_label


def resolve_scoped_students(
    *,
    user: Any,
    class_section: Any = None,
    student_ids: Optional[List[int]] = None,
) -> List[User]:
    """
    Resolve active Student users within the caller's scope for a ClassSection and/or explicit IDs.
    Raises ValueError if explicit student_ids include students outside the caller's scope.
    """
    explicit_ids = [int(sid) for sid in (student_ids or []) if sid is not None]
    target_school_id = getattr(user, "school_id", None)

    base_qs = User.objects.filter(role="Student", is_active=True).order_by("id")
    if target_school_id is not None:
        if user.has_capability("VIEW_SCHOOL_WIDE_CONTROLS"):
            scoped_qs = base_qs.filter(school_id=target_school_id)
        else:
            from schools.models import ClassSection  # noqa: PLC0415

            teacher_classes = ClassSection.objects.filter(
                Q(class_teacher=user) | Q(subject_teachers__teacher=user)
            )
            valid_scope = Q(created_by=user) | Q(class_section__in=teacher_classes)
            if class_section and getattr(class_section, "school_id", None) == target_school_id:
                valid_scope |= Q(class_section=class_section)
            scoped_qs = base_qs.filter(school_id=target_school_id).filter(valid_scope)
    else:
        scoped_qs = base_qs

    if explicit_ids:
        matched_explicit = list(scoped_qs.filter(id__in=explicit_ids))
        matched_id_set = {s.id for s in matched_explicit}
        out_of_scope = [sid for sid in explicit_ids if sid not in matched_id_set]
        if out_of_scope:
            raise ValueError(f"Cannot inspect or assign students outside your scope: {out_of_scope}.")
    else:
        matched_explicit = []

    if class_section is not None:
        if target_school_id is not None and getattr(class_section, "school_id", None) != target_school_id:
            raise ValueError("Selected class division belongs to another school.")
        class_students = list(scoped_qs.filter(class_section=class_section))
    else:
        class_students = []

    merged_by_id: Dict[int, User] = {}
    for s in class_students + matched_explicit:
        merged_by_id[s.id] = s
    return [merged_by_id[sid] for sid in sorted(merged_by_id.keys())]


def compute_tier_coverage(
    *,
    paper: Paper,
    user: Any,
    class_section: Any = None,
    student_ids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    """
    Build live coverage breakdown matching student learning tiers (1..10) against finalized
    and draft PaperVersions of `paper`. Never treats missing tiers as an error.
    """
    students = resolve_scoped_students(
        user=user,
        class_section=class_section,
        student_ids=student_ids,
    )
    all_student_ids = [s.id for s in students]

    already_assigned_ids: set[int] = set()
    if all_student_ids:
        already_assigned_ids = set(
            Delivery.objects.filter(
                paper_version__paper=paper,
                mode=DeliveryMode.ONLINE,
                status__in=[DeliveryStatus.ACTIVE, DeliveryStatus.DRAFT],
                assigned_students__id__in=all_student_ids,
            ).values_list("assigned_students__id", flat=True)
        )

    students_by_tier: Dict[int, List[User]] = defaultdict(list)
    unassigned_by_tier: Dict[int, List[User]] = defaultdict(list)
    for st in students:
        t = max(1, min(10, int(getattr(st, "proficiency_tier", 1) or 1)))
        students_by_tier[t].append(st)
        if st.id not in already_assigned_ids:
            unassigned_by_tier[t].append(st)

    finalized_by_tier: Dict[int, List[PaperVersion]] = defaultdict(list)
    draft_by_tier: Dict[int, List[PaperVersion]] = defaultdict(list)
    legacy_finalized_count = 0

    for ver in paper.versions.order_by("proficiency_tier", "variant_index", "id"):
        if ver.proficiency_tier is None:
            if ver.status == VersionStatus.FINALIZED:
                legacy_finalized_count += 1
            continue
        t_num = int(ver.proficiency_tier)
        if ver.status == VersionStatus.FINALIZED:
            finalized_by_tier[t_num].append(ver)
        else:
            draft_by_tier[t_num].append(ver)

    matched_tiers: List[Dict[str, Any]] = []
    missing_tiers: List[Dict[str, Any]] = []
    available_paper_tiers: List[Dict[str, Any]] = []

    for t_num in sorted(finalized_by_tier.keys()):
        vers = finalized_by_tier[t_num]
        total_st = len(students_by_tier.get(t_num, []))
        unassigned_st = len(unassigned_by_tier.get(t_num, []))
        available_paper_tiers.append(
            {
                "tier": t_num,
                "label": get_proficiency_label(t_num),
                "finalized_versions_count": len(vers),
                "draft_versions_count": len(draft_by_tier.get(t_num, [])),
                "total_students": total_st,
                "unassigned_students": unassigned_st,
                "versions": [
                    {
                        "id": v.id,
                        "version_label": v.version_label,
                        "variant_index": v.variant_index,
                        "total_marks": v.total_marks,
                        "question_count": len(v.question_snapshot or []),
                    }
                    for v in vers
                ],
            }
        )

    all_student_tiers = sorted(students_by_tier.keys())
    matched_students_total = 0
    matched_unassigned_total = 0
    missing_students_total = 0
    missing_unassigned_total = 0

    for t_num in all_student_tiers:
        total_st = len(students_by_tier[t_num])
        unassigned_st = len(unassigned_by_tier[t_num])
        fin_vers = finalized_by_tier.get(t_num, [])
        draft_vers = draft_by_tier.get(t_num, [])

        if fin_vers:
            matched_students_total += total_st
            matched_unassigned_total += unassigned_st
            matched_tiers.append(
                {
                    "tier": t_num,
                    "label": get_proficiency_label(t_num),
                    "total_students": total_st,
                    "unassigned_students": unassigned_st,
                    "already_assigned_students": total_st - unassigned_st,
                    "finalized_versions_count": len(fin_vers),
                    "draft_versions_count": len(draft_vers),
                    "recommended_variant_count": len(fin_vers),
                    "students": [
                        {
                            "id": s.id,
                            "username": s.username,
                            "first_name": s.first_name,
                            "last_name": s.last_name,
                            "email": getattr(s, "email", "") or "",
                            "roll_number": str(getattr(s, "roll_number", "") or ""),
                            "already_assigned": s.id in already_assigned_ids,
                        }
                        for s in students_by_tier[t_num]
                    ],
                    "versions": [
                        {
                            "id": v.id,
                            "version_label": v.version_label,
                            "variant_index": v.variant_index,
                            "total_marks": v.total_marks,
                            "question_count": len(v.question_snapshot or []),
                        }
                        for v in fin_vers
                    ],
                }
            )
        else:
            missing_students_total += total_st
            missing_unassigned_total += unassigned_st
            missing_tiers.append(
                {
                    "tier": t_num,
                    "label": get_proficiency_label(t_num),
                    "total_students": total_st,
                    "unassigned_students": unassigned_st,
                    "draft_versions_count": len(draft_vers),
                    "draft_version_ids": [v.id for v in draft_vers],
                    "recommended_variant_count": max(1, min(30, unassigned_st or total_st)),
                    "student_preview": [
                        {
                            "id": s.id,
                            "username": s.username,
                            "first_name": s.first_name,
                            "last_name": s.last_name,
                        }
                        for s in (unassigned_by_tier[t_num] or students_by_tier[t_num])[:6]
                    ],
                    "students": [
                        {
                            "id": s.id,
                            "username": s.username,
                            "first_name": s.first_name,
                            "last_name": s.last_name,
                            "email": getattr(s, "email", "") or "",
                            "roll_number": str(getattr(s, "roll_number", "") or ""),
                            "already_assigned": s.id in already_assigned_ids,
                        }
                        for s in students_by_tier[t_num]
                    ],
                }
            )

    specs = dict(paper.specifications or {})
    source_mode = specs.get("source_mode") or "syllabus"
    has_cached_pdf_text = bool(specs.get("extracted_text"))
    can_quick_generate = bool(has_cached_pdf_text or source_mode != "pdf")

    return {
        "paper_id": paper.id,
        "paper_title": paper.title,
        "class_section_id": class_section.id if class_section else None,
        "class_section_name": getattr(class_section, "name", None),
        "source_mode": source_mode,
        "has_cached_pdf_text": has_cached_pdf_text,
        "base_constraints_ready": bool(specs.get("tiered_base_constraints")),
        "can_quick_generate": can_quick_generate,
        "legacy_finalized_count": legacy_finalized_count,
        "summary": {
            "total_students_in_scope": len(students),
            "already_assigned_count": len(already_assigned_ids),
            "matched_students_count": matched_students_total,
            "unassigned_matched_count": matched_unassigned_total,
            "missing_students_count": missing_students_total,
            "missing_unassigned_count": missing_unassigned_total,
        },
        "matched_tiers": matched_tiers,
        "missing_tiers": missing_tiers,
        "available_paper_tiers": available_paper_tiers,
    }


def _select_versions_for_tier(
    *,
    finalized_versions: List[PaperVersion],
    tier_cfg: Optional[Dict[str, Any]],
) -> List[PaperVersion]:
    """Choose the finalized PaperVersion subset requested for a tier (or all available)."""
    ordered = sorted(finalized_versions, key=lambda v: (int(v.variant_index or 1), v.id))
    if not tier_cfg:
        return ordered

    explicit_ids = [int(vid) for vid in (tier_cfg.get("version_ids") or []) if vid is not None]
    if explicit_ids:
        id_map = {v.id: v for v in ordered}
        chosen = [id_map[vid] for vid in explicit_ids if vid in id_map]
        if chosen:
            return chosen

    variant_cap = tier_cfg.get("variant_count")
    if variant_cap is not None:
        return ordered[: max(1, int(variant_cap))]

    return ordered


def execute_tiered_delivery(
    *,
    paper: Paper,
    user: Any,
    validated_data: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Dispatch either:
    - ONLINE: strictly tier-locked random round-robin assignment across finalized paraphrased sets.
      Leaves students whose tiers lack finalized versions cleanly tracked in `remaining_unmatched_tiers`.
    - PRINT: customizable per-tier print packaging creating tracked PRINT Delivery records.
    """
    mode = validated_data.get("mode", DeliveryMode.ONLINE)
    target_class = validated_data.get("target_class")
    student_ids = validated_data.get("student_ids") or []
    allowed_tiers = set(int(t) for t in (validated_data.get("tiers") or []))
    include_already_assigned = bool(validated_data.get("include_already_assigned", False))
    delivery_status = validated_data.get("status", DeliveryStatus.ACTIVE)
    available_from = validated_data.get("available_from")
    available_until = validated_data.get("available_until")

    cfg_by_tier: Dict[int, Dict[str, Any]] = {
        int(item["tier"]): dict(item) for item in (validated_data.get("tier_configs") or [])
    }

    finalized_by_tier: Dict[int, List[PaperVersion]] = defaultdict(list)
    for ver in paper.versions.filter(
        status=VersionStatus.FINALIZED,
        proficiency_tier__isnull=False,
    ).order_by("proficiency_tier", "variant_index", "id"):
        finalized_by_tier[int(ver.proficiency_tier)].append(ver)

    if not finalized_by_tier:
        raise ValueError(
            "No finalized tiered paper versions found. Please finalize your draft sets first."
        )

    batch_uuid = uuid.uuid4()
    created_deliveries: List[Delivery] = []

    if mode == DeliveryMode.PRINT:
        target_tiers = sorted(allowed_tiers & set(finalized_by_tier.keys())) if allowed_tiers else sorted(finalized_by_tier.keys())
        if not target_tiers:
            raise ValueError("None of the selected tiers have finalized versions available for printing.")

        with transaction.atomic():
            for t_num in target_tiers:
                chosen_vers = _select_versions_for_tier(
                    finalized_versions=finalized_by_tier[t_num],
                    tier_cfg=cfg_by_tier.get(t_num),
                )
                for ver in chosen_vers:
                    d = Delivery.objects.create(
                        paper_version=ver,
                        mode=DeliveryMode.PRINT,
                        status=delivery_status,
                        target_class=target_class,
                        available_from=available_from,
                        available_until=available_until,
                        batch_id=batch_uuid,
                        created_by=user,
                    )
                    created_deliveries.append(d)

            log_action(
                user=user,
                action="delivery.tiered_print_batch_created",
                target=paper,
                metadata={
                    "paper_id": paper.id,
                    "batch_id": str(batch_uuid),
                    "tiers": target_tiers,
                    "deliveries_count": len(created_deliveries),
                    "target_class_id": getattr(target_class, "id", None),
                },
            )

        return {
            "batch_id": str(batch_uuid),
            "mode": mode,
            "deliveries": created_deliveries,
            "assigned_students_total": 0,
            "tier_allocations": [
                {
                    "tier": t_num,
                    "label": get_proficiency_label(t_num),
                    "versions_dispatched": sum(1 for d in created_deliveries if d.paper_version.proficiency_tier == t_num),
                    "students_assigned": 0,
                }
                for t_num in target_tiers
            ],
            "remaining_unmatched_tiers": [],
            "remaining_unmatched_students_count": 0,
        }

    # ONLINE mode: strict tier lock + cryptographic random assignment within each matched tier
    excluded_ids = {int(sid) for sid in (validated_data.get("excluded_student_ids") or []) if sid is not None}
    students = resolve_scoped_students(
        user=user,
        class_section=target_class,
        student_ids=student_ids,
    )
    if excluded_ids:
        students = [s for s in students if s.id not in excluded_ids]
    if not students:
        raise ValueError("No eligible active students found in the selected class or roster.")

    already_assigned_ids: set[int] = set()
    if not include_already_assigned:
        already_assigned_ids = set(
            Delivery.objects.filter(
                paper_version__paper=paper,
                mode=DeliveryMode.ONLINE,
                status__in=[DeliveryStatus.ACTIVE, DeliveryStatus.DRAFT],
                assigned_students__id__in=[s.id for s in students],
            ).values_list("assigned_students__id", flat=True)
        )

    eligible_students = [s for s in students if s.id not in already_assigned_ids]
    if not eligible_students:
        raise ValueError("All students in this class have already been assigned this paper.")

    students_by_tier: Dict[int, List[User]] = defaultdict(list)
    for st in eligible_students:
        t_num = max(1, min(10, int(getattr(st, "proficiency_tier", 1) or 1)))
        students_by_tier[t_num].append(st)

    rng = random.SystemRandom()
    tier_allocations: List[Dict[str, Any]] = []
    remaining_unmatched_tiers: List[Dict[str, Any]] = []
    remaining_unmatched_count = 0
    assigned_total = 0

    with transaction.atomic():
        for t_num in sorted(students_by_tier.keys()):
            tier_students = list(students_by_tier[t_num])

            # Check if teacher excluded this tier or paper lacks finalized sets for this tier
            if (allowed_tiers and t_num not in allowed_tiers) or (t_num not in finalized_by_tier):
                remaining_unmatched_count += len(tier_students)
                remaining_unmatched_tiers.append(
                    {
                        "tier": t_num,
                        "label": get_proficiency_label(t_num),
                        "student_count": len(tier_students),
                        "reason": (
                            "Excluded by tier filter"
                            if (allowed_tiers and t_num not in allowed_tiers and t_num in finalized_by_tier)
                            else "No finalized paper version for this tier yet"
                        ),
                    }
                )
                continue

            chosen_vers = _select_versions_for_tier(
                finalized_versions=finalized_by_tier[t_num],
                tier_cfg=cfg_by_tier.get(t_num),
            )
            if not chosen_vers:
                remaining_unmatched_count += len(tier_students)
                remaining_unmatched_tiers.append(
                    {
                        "tier": t_num,
                        "label": get_proficiency_label(t_num),
                        "student_count": len(tier_students),
                        "reason": "No finalized paper version selected for this tier",
                    }
                )
                continue

            # Randomize student order within the exact tier, then round-robin evenly across variants
            rng.shuffle(tier_students)
            buckets: Dict[int, List[User]] = {v.id: [] for v in chosen_vers}
            for idx, student in enumerate(tier_students):
                target_ver = chosen_vers[idx % len(chosen_vers)]
                buckets[target_ver.id].append(student)

            versions_used_for_tier = 0
            for ver in chosen_vers:
                assigned_group = buckets[ver.id]
                if not assigned_group:
                    continue
                d = Delivery.objects.create(
                    paper_version=ver,
                    mode=DeliveryMode.ONLINE,
                    status=delivery_status,
                    target_class=target_class,
                    available_from=available_from,
                    available_until=available_until,
                    batch_id=batch_uuid,
                    created_by=user,
                )
                d.assigned_students.set(assigned_group)
                created_deliveries.append(d)
                versions_used_for_tier += 1

            assigned_total += len(tier_students)
            tier_allocations.append(
                {
                    "tier": t_num,
                    "label": get_proficiency_label(t_num),
                    "versions_dispatched": versions_used_for_tier,
                    "students_assigned": len(tier_students),
                }
            )

        if not created_deliveries:
            raise ValueError(
                "None of the unassigned students match any finalized tier version on this paper yet. "
                "Generate the missing tiers first and try again."
            )

        log_action(
            user=user,
            action="delivery.tiered_online_batch_created",
            target=paper,
            metadata={
                "paper_id": paper.id,
                "batch_id": str(batch_uuid),
                "target_class_id": getattr(target_class, "id", None),
                "deliveries_count": len(created_deliveries),
                "assigned_students_total": assigned_total,
                "remaining_unmatched_students_count": remaining_unmatched_count,
            },
        )

    return {
        "batch_id": str(batch_uuid),
        "mode": mode,
        "deliveries": created_deliveries,
        "assigned_students_total": assigned_total,
        "already_skipped_count": len(already_assigned_ids),
        "tier_allocations": tier_allocations,
        "remaining_unmatched_tiers": remaining_unmatched_tiers,
        "remaining_unmatched_students_count": remaining_unmatched_count,
    }

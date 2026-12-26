"""Tests for Super Admin per-school feature controls (Upload Material & Exam Security)."""

from __future__ import annotations

from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from attempts.models import Attempt, AttemptStatus
from content_ingestion.views import user_can_upload_material
from papers.models import Delivery, DeliveryMode, DeliveryStatus, Paper, PaperVersion, VersionStatus
from schools.models import ClassSection, School
from users.capability_defaults import grant_student_defaults, grant_super_admin_defaults, grant_teacher_defaults
from users.models import Capability, User, UserCapability


class SchoolFeaturePolicyTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.school = School.objects.create(name="Policy Test School")
        self.super_admin = User.objects.create_user(username="fp_sa", password="pw", role="Super Admin", is_superuser=True)
        grant_super_admin_defaults(self.super_admin)

        self.teacher = User.objects.create_user(username="fp_t", password="pw", school=self.school, role="Teacher")
        grant_teacher_defaults(self.teacher)
        cap, _ = Capability.objects.get_or_create(name="UPLOAD_STUDY_MATERIAL")
        UserCapability.objects.get_or_create(user=self.teacher, capability=cap)

        self.cls = ClassSection.objects.create(school=self.school, standard=10, section="A", class_teacher=self.teacher)
        self.student = User.objects.create_user(username="fp_s", password="pw", school=self.school, role="Student", class_section=self.cls)
        grant_student_defaults(self.student)

    def test_only_super_admin_can_access_feature_policy(self):
        self.client.force_authenticate(user=self.teacher)
        self.assertEqual(self.client.get(f"/api/schools/{self.school.id}/feature-policy/").status_code, 403)
        self.assertEqual(self.client.post(f"/api/schools/{self.school.id}/feature-policy/", {"exam_security_enabled": False}, format="json").status_code, 403)

        self.client.force_authenticate(user=self.student)
        self.assertEqual(self.client.get(f"/api/schools/{self.school.id}/feature-policy/").status_code, 403)

    def test_upload_material_toggle_hides_and_blocks_school_only(self):
        self.assertTrue(user_can_upload_material(self.teacher))

        self.client.force_authenticate(user=self.super_admin)
        res = self.client.post(
            f"/api/schools/{self.school.id}/feature-policy/",
            {"upload_material_enabled": False},
            format="json",
        )
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["upload_material_enabled"])

        self.teacher.refresh_from_db()
        self.assertFalse(user_can_upload_material(self.teacher))
        self.assertTrue(user_can_upload_material(self.super_admin))

        self.client.force_authenticate(user=self.teacher)
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertFalse(me.data["school_upload_material_enabled"])
        self.assertNotIn("exam_security_enabled", me.data)

    def test_exam_security_disabled_silently_ignores_proctoring_warnings(self):
        paper = Paper.objects.create(title="Test Paper", created_by=self.teacher, school=self.school, subjects=["Math"])
        ver = PaperVersion.objects.create(
            paper=paper, version_label="A", total_marks=Decimal("2.00"), status=VersionStatus.FINALIZED,
            question_snapshot=[{"question_id": 1, "question_type": "MCQ", "marks": 2, "options": {"A": "1", "B": "2"}, "correct_answer": "A"}],
        )
        delivery = Delivery.objects.create(
            paper_version=ver, mode=DeliveryMode.ONLINE, status=DeliveryStatus.ACTIVE,
            created_by=self.teacher, target_class=self.cls,
        )
        delivery.assigned_students.add(self.student)

        # Disable exam security for this school
        self.client.force_authenticate(user=self.super_admin)
        self.client.post(
            f"/api/schools/{self.school.id}/feature-policy/",
            {"exam_security_enabled": False},
            format="json",
        )

        self.client.force_authenticate(user=self.student)
        start = self.client.get(f"/api/deliveries/{delivery.id}/start/")
        self.assertEqual(start.status_code, 200)
        self.assertFalse(start.data["exam_security_enabled"])

        att = Attempt.objects.get(pk=start.data["attempt_id"])
        warn = self.client.post(
            f"/api/attempts/{att.id}/proctoring-warning/",
            {"event_type": "TAB_SWITCH", "details": "Test"},
            format="json",
        )
        self.assertEqual(warn.status_code, 200)
        att.refresh_from_db()
        self.assertEqual(att.warning_count, 0)
        self.assertEqual(att.status, AttemptStatus.IN_PROGRESS)

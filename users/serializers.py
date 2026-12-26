"""
Serializers for the users app.
"""

from __future__ import annotations

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from schools.models import ClassSection, School
from .models import Capability, CapabilityName, TierProgressionLog, User, UserCapability
from .tiers import DEFAULT_PROFICIENCY_TIER, get_proficiency_label


# ---------------------------------------------------------------------------
# Auth serializers
# ---------------------------------------------------------------------------

class LoginSerializer(serializers.Serializer):
    """Validates username + password and returns the authenticated user."""

    username = serializers.CharField(write_only=True)
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate(self, attrs):
        login_input = attrs["username"].strip()
        password = attrs["password"]

        user = authenticate(
            request=self.context.get("request"),
            username=login_input,
            password=password,
        )
        if not user:
            # Fallback: check if the user entered their email address instead of username
            matched = User.objects.filter(email__iexact=login_input).first()
            if matched:
                user = authenticate(
                    request=self.context.get("request"),
                    username=matched.username,
                    password=password,
                )

        if not user:
            raise serializers.ValidationError("Invalid credentials.")
        if not user.is_active:
            raise serializers.ValidationError("This account has been deactivated.")
        attrs["user"] = user
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(required=False, write_only=True)
    old_password = serializers.CharField(required=False, write_only=True)
    new_password = serializers.CharField(required=True, write_only=True, min_length=8)
    confirm_password = serializers.CharField(required=False, write_only=True)
    new_password_confirm = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs):
        current_pass = attrs.get("current_password") or attrs.get("old_password")
        if not current_pass:
            raise serializers.ValidationError({"current_password": "This field is required."})
        attrs["current_password"] = current_pass

        confirm_pass = attrs.get("confirm_password") or attrs.get("new_password_confirm")
        if not confirm_pass:
            raise serializers.ValidationError({"confirm_password": "This field is required."})
        attrs["confirm_password"] = confirm_pass

        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "New passwords do not match."})
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    identifier = serializers.CharField(required=False, max_length=254)
    email = serializers.CharField(required=False, max_length=254)

    def validate(self, attrs):
        ident = attrs.get("identifier") or attrs.get("email")
        if not ident:
            raise serializers.ValidationError({"identifier": "Identifier or email is required."})
        attrs["identifier"] = ident
        return attrs


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField(required=True)
    token = serializers.CharField(required=True)
    new_password = serializers.CharField(required=True, write_only=True, min_length=8)
    confirm_password = serializers.CharField(required=False, write_only=True)
    new_password_confirm = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs):
        confirm_pass = attrs.get("confirm_password") or attrs.get("new_password_confirm")
        if not confirm_pass:
            raise serializers.ValidationError({"confirm_password": "This field is required."})
        attrs["confirm_password"] = confirm_pass

        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        return attrs


# ---------------------------------------------------------------------------
# User serializers
# ---------------------------------------------------------------------------

import re

def validate_indian_mobile(value: str) -> str:
    cleaned = str(value).strip().replace(" ", "").replace("-", "")
    if not re.match(r"^\+91[0-9]{10}$", cleaned):
        raise serializers.ValidationError(
            "Mobile number must start with +91 followed by a valid 10-digit number (e.g. +919876543210)."
        )
    return cleaned


class CapabilitySerializer(serializers.ModelSerializer):
    class Meta:
        model = Capability
        fields = ["name", "display_name"]

    display_name = serializers.CharField(source="get_name_display", read_only=True)


class UserSerializer(serializers.ModelSerializer):
    """Full user representation including capabilities list and role label."""

    capabilities = serializers.SerializerMethodField()
    role_label = serializers.CharField(read_only=True)
    school_name = serializers.CharField(source="school.name", read_only=True, default=None)
    school_institution_type = serializers.CharField(
        source="school.institution_type", read_only=True, default="SCHOOL"
    )
    created_by_username = serializers.CharField(
        source="created_by.username", read_only=True, default=None
    )
    class_section_name = serializers.CharField(
        source="class_section.name", read_only=True, default=None
    )
    managed_class_ids = serializers.SerializerMethodField()
    school_validation_workflow_enabled = serializers.BooleanField(
        source="school.validation_workflow_enabled", read_only=True, default=False
    )
    school_pyq_analysis_enabled = serializers.BooleanField(
        source="school.pyq_analysis_enabled", read_only=True, default=False
    )
    school_upload_material_enabled = serializers.SerializerMethodField()
    school_board = serializers.SerializerMethodField()
    school_curriculum = serializers.SerializerMethodField()
    proficiency_label = serializers.CharField(read_only=True)
    next_proficiency_label = serializers.SerializerMethodField()
    latest_progression_event = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "mobile_number",
            "first_name",
            "last_name",
            "school",
            "school_name",
            "school_institution_type",
            "school_board",
            "school_curriculum",
            "school_validation_workflow_enabled",
            "school_pyq_analysis_enabled",
            "school_upload_material_enabled",
            "class_section",
            "class_section_name",
            "managed_class_ids",
            "gr_number",
            "roll_number",
            "primary_subject",
            "proficiency_tier",
            "proficiency_label",
            "next_proficiency_label",
            "tier_locked",
            "tier_streak_up",
            "tier_streak_down",
            "tier_exams_since_change",
            "tier_support_flag",
            "tier_last_changed_at",
            "latest_progression_event",
            "created_by",
            "created_by_username",
            "role",
            "role_label",
            "capabilities",
            "is_active",
            "date_joined",
        ]
        read_only_fields = fields

    def get_managed_class_ids(self, obj) -> list[int]:
        return [c.id for c in obj.managed_class.all()]

    def get_next_proficiency_label(self, obj) -> str | None:
        tier = int(getattr(obj, "proficiency_tier", 1) or 1)
        if tier >= 10:
            return None
        return get_proficiency_label(tier + 1)

    def get_latest_progression_event(self, obj):
        if getattr(obj, "role", "") and obj.role.lower() != "student":
            return None
        log = (
            obj.tier_progression_logs.select_related("trigger_attempt__delivery__paper_version__paper")
            .order_by("-created_at", "-id")
            .first()
        )
        if not log:
            return None
        return {
            "id": log.id,
            "from_tier": log.from_tier,
            "from_label": get_proficiency_label(log.from_tier),
            "to_tier": log.to_tier,
            "to_label": get_proficiency_label(log.to_tier),
            "direction": log.direction,
            "reason": log.reason,
            "exam_percentage": float(log.exam_percentage) if log.exam_percentage is not None else None,
            "rolling_average": float(log.rolling_average) if log.rolling_average is not None else None,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        }

    def get_school_board(self, obj) -> str:
        if obj.school and isinstance(obj.school.config, dict):
            return obj.school.config.get("board", "") or ""
        return ""

    def get_school_curriculum(self, obj) -> str:
        if obj.school and isinstance(obj.school.config, dict):
            return obj.school.config.get("curriculum", "") or ""
        return ""

    def get_school_upload_material_enabled(self, obj) -> bool:
        if obj.is_superuser or obj.has_capability("CREATE_SCHOOL"):
            return True
        if obj.school_id and obj.school:
            cfg = obj.school.config or {}
            return bool(cfg.get("upload_material_enabled", True))
        return True

    def get_capabilities(self, obj):
        caps = obj.user_capabilities.select_related("capability").all()
        return [
            {"name": uc.capability.name, "display_name": uc.capability.get_name_display()}
            for uc in caps
        ]


class CreateUserSerializer(serializers.ModelSerializer):
    """
    Input serializer for user creation with mandatory capability gating.
    Requires password, username, email, mobile_number, and a target capability profile.
    """

    email = serializers.EmailField(
        required=True,
        allow_blank=False,
        error_messages={
            "required": "Email address is compulsory.",
            "blank": "Email address cannot be empty.",
        },
    )
    mobile_number = serializers.CharField(
        required=True,
        allow_blank=False,
        validators=[validate_indian_mobile],
        error_messages={
            "required": "Mobile number is compulsory.",
            "blank": "Mobile number cannot be empty.",
        },
    )
    password = serializers.CharField(write_only=True, style={"input_type": "password"})
    profile = serializers.ChoiceField(
        choices=["school_admin", "teacher", "student", "qbm", "deo", "validator", "deo_validator"],
        write_only=True,
        help_text=(
            "Desired capability profile for the new user. "
            "Grants a standard default set — additional grants can be added separately."
        ),
    )
    school = serializers.PrimaryKeyRelatedField(
        queryset=School.objects.all(),
        required=False,
        allow_null=True,
    )
    class_section = serializers.PrimaryKeyRelatedField(
        queryset=ClassSection.objects.all(),
        required=False,
        allow_null=True,
    )
    primary_subject = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
    )
    proficiency_tier = serializers.IntegerField(
        min_value=1,
        max_value=10,
        required=False,
        default=DEFAULT_PROFICIENCY_TIER,
    )

    class Meta:
        model = User
        fields = [
            "username",
            "email",
            "mobile_number",
            "first_name",
            "last_name",
            "password",
            "school",
            "class_section",
            "primary_subject",
            "proficiency_tier",
            "profile",
        ]

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        profile = attrs.get("profile")
        school = attrs.get("school")

        # School Admins, Teachers, Students, DEOs, and Validators MUST belong to a school.
        if profile in ("school_admin", "teacher", "student", "deo", "validator", "deo_validator") and not school:
            raise serializers.ValidationError(
                {"school": "A school must be specified for this user type."}
            )

        # Enforce validation workflow enabled on school for DEO/Validator profiles
        if profile in ("deo", "validator", "deo_validator") and school:
            if not getattr(school, "validation_workflow_enabled", False):
                raise serializers.ValidationError(
                    {"school": f"The validation workflow is not enabled for {school.name}. Contact Super Admin to enable it."}
                )

        # Capacity Quota Enforcement
        if school and profile == "teacher":
            current_teachers = school.users.filter(role="Teacher").count()
            if current_teachers >= school.max_teachers:
                raise serializers.ValidationError(
                    {
                        "school": (
                            f"Teacher capacity limit ({school.max_teachers}) reached for {school.name}. "
                            f"Currently {current_teachers} teachers are registered. "
                            "Contact Super Admin to increase institution quota."
                        )
                    }
                )

        if school and profile == "student":
            current_students = school.users.filter(role="Student").count()
            if current_students >= school.max_students:
                raise serializers.ValidationError(
                    {
                        "school": (
                            f"Student enrollment limit ({school.max_students}) reached for {school.name}. "
                            f"Currently {current_students} students are enrolled. "
                            "Contact Super Admin to increase institution quota."
                        )
                    }
                )

            class_section = attrs.get("class_section")
            if class_section:
                if class_section.school_id != school.id:
                    raise serializers.ValidationError(
                        {"class_section": "The selected class section does not belong to this school."}
                    )
                enrolled = class_section.students.filter(role="Student").count()
                if enrolled >= class_section.max_students:
                    raise serializers.ValidationError(
                        {
                            "class_section": (
                                f"Class division '{class_section.name}' has reached its maximum capacity "
                                f"of {class_section.max_students} students (currently {enrolled} enrolled)."
                            )
                        }
                    )

        return attrs

    def create(self, validated_data):
        profile = validated_data.pop("profile")
        password = validated_data.pop("password")
        validated_data.setdefault("is_active", True)
        if profile != "student":
            validated_data["proficiency_tier"] = DEFAULT_PROFICIENCY_TIER

        role_map = {
            "school_admin": "School Admin",
            "teacher": "Teacher",
            "student": "Student",
            "qbm": "Question Bank Manager",
            "deo": "Data Entry Operator",
            "validator": "Validator",
            "deo_validator": "DEO & Validator",
        }
        user = User(role=role_map.get(profile, profile), **validated_data)
        user.set_password(password)
        user.save()

        # Grant default capabilities based on requested profile.
        from users.capability_defaults import (  # noqa: PLC0415
            grant_deo_and_validator_defaults,
            grant_deo_defaults,
            grant_qbm_defaults,
            grant_school_admin_defaults,
            grant_student_defaults,
            grant_teacher_defaults,
            grant_validator_defaults,
        )

        granted_by = self.context.get("request").user if self.context.get("request") else None
        dispatch = {
            "school_admin": grant_school_admin_defaults,
            "teacher": grant_teacher_defaults,
            "student": grant_student_defaults,
            "qbm": grant_qbm_defaults,
            "deo": grant_deo_defaults,
            "validator": grant_validator_defaults,
            "deo_validator": grant_deo_and_validator_defaults,
        }
        dispatch[profile](user, granted_by=granted_by)

        # Inherit school-level bulk study material upload permission if enabled
        if user.school:
            bulk_policy = user.school.config.get("study_material_bulk_policy", {})
            role_key = (
                "teachers" if profile == "teacher"
                else "students" if profile == "student"
                else "school_admins" if profile == "school_admin"
                else None
            )
            if role_key and bulk_policy.get(role_key, {}).get("enabled"):
                from users.capability_defaults import _grant
                from users.models import CapabilityName
                _grant(user, CapabilityName.UPLOAD_STUDY_MATERIAL, granted_by)

        return user


class UpdateUserSerializer(serializers.ModelSerializer):
    """
    Partial-update serializer — only allows safe field edits.
    Capability changes go through the dedicated grant/revoke endpoints.
    """

    email = serializers.EmailField(required=False, allow_blank=False)
    mobile_number = serializers.CharField(
        required=False,
        allow_blank=False,
        validators=[validate_indian_mobile],
    )
    class_section = serializers.PrimaryKeyRelatedField(
        queryset=ClassSection.objects.all(),
        required=False,
        allow_null=True,
    )
    primary_subject = serializers.CharField(
        required=False,
        allow_blank=True,
    )
    proficiency_tier = serializers.IntegerField(
        min_value=1,
        max_value=10,
        required=False,
    )
    tier_locked = serializers.BooleanField(required=False)

    class Meta:
        model = User
        fields = [
            "email",
            "mobile_number",
            "first_name",
            "last_name",
            "class_section",
            "primary_subject",
            "proficiency_tier",
            "tier_locked",
            "is_active",
        ]

    def validate(self, attrs):
        class_section = attrs.get("class_section")
        if class_section and self.instance:
            if self.instance.school_id and class_section.school_id != self.instance.school_id:
                raise serializers.ValidationError(
                    {"class_section": "Class division must belong to the student's school."}
                )
            if self.instance.class_section_id != class_section.id:
                enrolled = class_section.students.filter(role="Student").count()
                if enrolled >= class_section.max_students:
                    raise serializers.ValidationError(
                        {
                            "class_section": (
                                f"Class division '{class_section.name}' has reached its maximum capacity "
                                f"of {class_section.max_students} students."
                            )
                        }
                    )
        return attrs


class TierProgressionLogSerializer(serializers.ModelSerializer):
    """Read-only serializer for student tier transition timeline."""

    from_label = serializers.SerializerMethodField()
    to_label = serializers.SerializerMethodField()
    direction_display = serializers.CharField(source="get_direction_display", read_only=True)
    changed_by_username = serializers.CharField(
        source="changed_by.username", read_only=True, default=None
    )
    paper_title = serializers.SerializerMethodField()

    class Meta:
        model = TierProgressionLog
        fields = [
            "id",
            "from_tier",
            "from_label",
            "to_tier",
            "to_label",
            "direction",
            "direction_display",
            "reason",
            "trigger_attempt",
            "paper_title",
            "changed_by",
            "changed_by_username",
            "exam_percentage",
            "rolling_average",
            "streak_count",
            "created_at",
        ]
        read_only_fields = fields

    def get_from_label(self, obj) -> str:
        return get_proficiency_label(obj.from_tier)

    def get_to_label(self, obj) -> str:
        return get_proficiency_label(obj.to_tier)

    def get_paper_title(self, obj) -> str | None:
        att = getattr(obj, "trigger_attempt", None)
        if not att:
            return None
        try:
            return att.delivery.paper_version.paper.title
        except AttributeError:
            return None


class BulkTierUpdateSerializer(serializers.Serializer):
    """Input serializer for POST /api/users/bulk-tier/."""

    student_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        min_length=1,
        max_length=250,
    )
    proficiency_tier = serializers.IntegerField(min_value=1, max_value=10)


class CapabilityGrantSerializer(serializers.Serializer):
    """Body for POST /api/users/{id}/permissions/ (grant capability)."""

    capability_name = serializers.ChoiceField(choices=CapabilityName.choices)

    def validate_capability_name(self, value):
        if not Capability.objects.filter(name=value).exists():
            raise serializers.ValidationError(
                f"'{value}' is not a recognised capability."
            )
        return value

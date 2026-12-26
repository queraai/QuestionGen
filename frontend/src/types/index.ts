export type CapabilityName =
  | 'CREATE_SCHOOL'
  | 'CREATE_SCHOOL_ADMIN'
  | 'CREATE_TEACHER'
  | 'CREATE_STUDENT'
  | 'GENERATE_SELECT_QUESTIONS'
  | 'CREATE_PAPER'
  | 'ASSIGN_TEST'
  | 'ATTEMPT_TEST'
  | 'VIEW_OWN_RESULT'
  | 'VIEW_SCHOOL_WIDE_CONTROLS'
  | 'INGEST_GLOBAL_QUESTIONS'
  | 'DATA_ENTRY_OPERATOR'
  | 'VALIDATOR'
  | 'UPLOAD_STUDY_MATERIAL'
  | 'VIEW_PYQ_INSIGHTS'
  | 'MANAGE_PYQ_PAPERS';

export type RoleLabel =
  | 'Super Admin'
  | 'School Admin'
  | 'Teacher'
  | 'Student'
  | 'Question Bank Manager'
  | 'Data Entry Operator'
  | 'Validator'
  | 'DEO & Validator'
  | 'Custom'
  | string;

export type ValidationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_VALIDATION'
  | 'CORRECTION_REQUIRED'
  | 'APPROVED'
  | 'REJECTED';

export type QuestionType =
  | 'MCQ'
  | 'MSQ'
  | 'ONE_WORD'
  | 'FILL_IN_THE_BLANKS'
  | 'MATCH_THE_FOLLOWING'
  | 'DIAGRAM_BASED'
  | 'COMPREHENSION_BASED'
  | 'SHORT_ANSWER'
  | 'LONG_ANSWER';

export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type LearnerLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
export type BankSource = 'GLOBAL' | 'ORGANIZATION' | 'TEACHER';

export interface Capability {
  id: number;
  name: CapabilityName;
  description: string;
}

export interface LatestProgressionEvent {
  id: number;
  from_tier: number;
  from_label: string;
  to_tier: number;
  to_label: string;
  direction: 'UP' | 'DOWN' | 'TEACHER_MANUAL' | string;
  reason: string;
  exam_percentage: number | null;
  rolling_average: number | null;
  created_at: string | null;
}

export interface ProgressionOutcome {
  status: string;
  direction: 'UP' | 'DOWN' | null;
  from_tier: number;
  to_tier: number;
  from_label: string;
  to_label: string;
  next_tier: number | null;
  next_tier_label: string | null;
  streak_up: number;
  streak_needed_up: number;
  streak_down: number;
  downgrade_needed: number;
  support_flag: boolean;
  rolling_average: number;
  exam_percentage: number;
  message: string;
}

export interface TierProgressionLogItem {
  id: number;
  from_tier: number;
  from_label: string;
  to_tier: number;
  to_label: string;
  direction: 'UP' | 'DOWN' | 'TEACHER_MANUAL' | string;
  direction_display: string;
  reason: string;
  trigger_attempt: number | null;
  paper_title: string | null;
  changed_by: number | null;
  changed_by_username: string | null;
  exam_percentage: string | number | null;
  rolling_average: string | number | null;
  streak_count: number;
  created_at: string;
}

export interface StudentProgressionHistoryResponse {
  student: User;
  rolling_average: number;
  logs: TierProgressionLogItem[];
  recent_attempts: Array<{
    id: number;
    paper_title: string;
    version_label: string;
    version_tier: number | null;
    score: number;
    max_score: number;
    percentage: number;
    warning_count: number;
  exam_security_enabled?: boolean;
    submitted_at: string | null;
    progression_outcome: Partial<ProgressionOutcome>;
  }>;
}

export interface User {
  id: number;
  username: string;
  email?: string;
  mobile_number?: string;
  first_name?: string;
  last_name?: string;
  role_label: RoleLabel;
  school: number | null;
  school_name?: string;
  school_institution_type?: 'SCHOOL' | 'COLLEGE' | 'COACHING' | 'HYBRID' | string;
  school_board?: string;
  school_curriculum?: string;
  school_validation_workflow_enabled?: boolean;
  school_pyq_analysis_enabled?: boolean;
  school_upload_material_enabled?: boolean;
  class_section?: number | null;
  class_section_name?: string | null;
  managed_class_ids?: number[];
  gr_number?: string;
  roll_number?: string;
  primary_subject?: string;
  proficiency_tier?: number;
  proficiency_label?: string;
  next_proficiency_label?: string | null;
  tier_locked?: boolean;
  tier_streak_up?: number;
  tier_streak_down?: number;
  tier_exams_since_change?: number;
  tier_support_flag?: boolean;
  tier_last_changed_at?: string | null;
  latest_progression_event?: LatestProgressionEvent | null;
  created_by?: number | null;
  created_by_username?: string | null;
  capabilities: CapabilityName[];
  is_active?: boolean;
  date_joined?: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface UserStats {
  total: number;
  super_admin: number;
  school_admin: number;
  teacher: number;
  student: number;
}

export interface UserUpdateInput {
  email?: string;
  mobile_number?: string;
  first_name?: string;
  last_name?: string;
  class_section?: number | null;
  primary_subject?: string;
  proficiency_tier?: number;
  tier_locked?: boolean;
  is_active?: boolean;
}

export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface LoginResponse {
  access: string;
  refresh: string;
}

export interface Book {
  id: number;
  title: string;
  board?: string;
  subject: string;
  grade: string;
  publisher?: string;
  is_active?: boolean;
  chapter_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface Chapter {
  id: number;
  book: number;
  book_title?: string;
  book_board?: string;
  book_subject?: string;
  book_grade?: string;
  title: string;
  chapter_order: number;
  topic_count: number;
  created_at?: string;
  updated_at?: string;
}

export interface Topic {
  id: number;
  chapter: number;
  chapter_title?: string;
  chapter_order?: number;
  book_title?: string;
  book_subject?: string;
  name: string;
  question_count: number;
  created_at?: string;
  updated_at?: string;
}

export interface QuestionVariant {
  id?: number;
  parent_question?: number;
  variant_type: QuestionType;
  variant_type_display?: string;
  marks: number | string;
  difficulty: Difficulty;
  difficulty_display?: string;
  question_text: string;
  options?: Record<string, string> | any;
  correct_answer: string;
  explanation?: string;
  created_at?: string;
  updated_at?: string;
}

export interface Question {
  id: number;
  topic: number;
  topic_name?: string;
  topic_ids?: number[];
  topics?: Topic[];
  chapter_title?: string;
  book_title?: string;
  book_board?: string;
  question_text: string;
  question_type: QuestionType;
  question_type_display?: string;
  marks: number | string;
  difficulty: Difficulty;
  difficulty_display?: string;
  learner_level: LearnerLevel;
  learner_level_display?: string;
  bank_source?: BankSource;
  bank_source_display?: string;
  school?: number | null;
  school_name?: string;
  created_by?: number | null;
  created_by_username?: string;
  created_by_name?: string;
  created_by_role?: string;
  validation_status?: ValidationStatus;
  revision?: number;
  latest_comment?: string | null;
  options?: Record<string, string> | any;
  correct_answer?: string;
  explanation?: string;
  source_reference?: string;
  variants_count?: number;
  variants?: QuestionVariant[];
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface QuestionValidationHistoryItem {
  id: number;
  question: number;
  actor_id: number;
  actor_username: string;
  actor_role: string;
  action: 'SUBMIT' | 'START_VALIDATION' | 'METADATA_UPDATE' | 'SEND_FOR_CORRECTION' | 'RESUBMIT' | 'APPROVE' | 'REJECT';
  comment: string;
  changed_fields: Record<string, { old: any; new: any }>;
  revision: number;
  created_at: string;
}

export interface QuestionDiagramAttachment {
  figure_id?: string;
  title?: string;
  image_url?: string;
  drive_file_id?: string;
  page_number?: number;
  caption?: string;
}

export interface PdfDetectedFigure {
  figure_id: string;
  page_number: number;
  width: number;
  height: number;
  caption: string;
  thumbnail_b64: string;
  image_url?: string;
  web_view_link?: string;
  drive_file_id?: string;
}

export interface PdfInspectionResult {
  inspection_id: string;
  filename: string;
  detected_title?: string;
  detected_subject?: string;
  page_count: number;
  word_count: number;
  figure_count: number;
  figures: PdfDetectedFigure[];
  text_preview: string;
}

export interface QuestionPreview {
  id: number;
  topic: number;
  topic_name?: string;
  chapter_title?: string;
  subject?: string;
  question_text: string;
  question_type: QuestionType;
  question_type_display?: string;
  marks: number | string;
  difficulty: Difficulty;
  difficulty_display?: string;
  learner_level: LearnerLevel;
  learner_level_display?: string;
  bank_source?: 'GLOBAL' | 'ORGANIZATION' | 'TEACHER';
  variants_count?: number;
  options?: Record<string, string> | null;
  correct_answer?: string;
  explanation?: string;
  source_reference?: string;
  diagram?: QuestionDiagramAttachment | null;
}

export interface QuestionSnapshotItem {
  question_id: number;
  question_text: string;
  question_type: string;
  marks: number;
  difficulty: string;
  learner_level: string;
  bank_source?: string;
  variant_id?: number | null;
  subject?: string;
  chapter_title?: string;
  topic_name?: string;
  explanation?: string;
  options?: Record<string, string> | null;
  correct_answer?: string;
  source_reference?: string;
  diagram?: QuestionDiagramAttachment | null;
}

export interface PaperVersionSummary {
  id: number;
  version_label: string;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  variant_index?: number;
  friendly_label?: string;
  master_version_id?: number | null;
  total_marks: number;
  question_count: number;
  status: 'DRAFT' | 'FINALIZED';
  created_at: string;
}

export interface Paper {
  id: number;
  title: string;
  instructions: string;
  chapter?: number | null;
  chapter_title?: string;
  subjects?: string[];
  duration_minutes?: number;
  total_question_count?: number;
  specifications?: Record<string, any>;
  created_by: number;
  created_by_username?: string;
  school: number;
  school_name?: string;
  status: string;
  version_count?: number;
  is_assigned?: boolean;
  delivery_count?: number;
  versions?: PaperVersionSummary[];
  created_at: string;
  updated_at: string;
}

export interface PaperVersion {
  id: number;
  paper: number;
  paper_title?: string;
  version_label: string;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  variant_index?: number;
  friendly_label?: string;
  master_version?: number | null;
  total_marks: number;
  question_count?: number;
  question_snapshot: QuestionSnapshotItem[];
  constraints_used: Record<string, any>;
  status: 'DRAFT' | 'FINALIZED';
  created_at: string;
  updated_at: string;
}

export interface PrintSection {
  section_code: string;
  title: string;
  instructions: string;
  total_marks: number;
  question_count: number;
  questions: QuestionSnapshotItem[];
}

export interface PaperPrintData {
  paper_id: number;
  title: string;
  school_name?: string;
  instructions: string;
  version_label: string;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  variant_index?: number | null;
  friendly_label?: string;
  duration_minutes?: number;
  total_question_count?: number;
  subjects?: string[];
  total_marks: number;
  question_count: number;
  questions: QuestionSnapshotItem[];
  sections?: PrintSection[];
  watermark?: string;
  student_metadata_fields?: Array<{ label: string; blank_line: boolean }>;
}

export interface StudentAttemptSummary {
  id: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'EVALUATED';
  score: number;
  max_score: number;
}

export interface Delivery {
  id: number;
  paper_version: number;
  paper_id?: number;
  paper_title?: string;
  version_label?: string;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  variant_index?: number;
  total_marks?: number;
  mode: 'PRINT' | 'ONLINE';
  status: string;
  batch_id?: string | null;
  assigned_students: number[];
  assigned_students_count?: number;
  assigned_students_details?: Array<{ id: number; username: string; email: string }>;
  target_class?: number | null;
  target_class_name?: string | null;
  my_attempt?: StudentAttemptSummary | null;
  available_from: string | null;
  available_until: string | null;
  created_by: number;
  created_by_username?: string;
  created_at: string;
  updated_at: string;
}

export interface TierCoverageVersionItem {
  id: number;
  version_label: string;
  variant_index: number;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  friendly_label?: string;
  total_marks: number;
  question_count: number;
}

export interface TierCoverageStudentItem {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  email?: string;
  roll_number?: string;
  already_assigned?: boolean;
}

export interface MatchedTierCoverageItem {
  tier: number;
  label: string;
  total_students: number;
  unassigned_students: number;
  already_assigned_students: number;
  finalized_versions_count: number;
  draft_versions_count: number;
  recommended_variant_count: number;
  students?: TierCoverageStudentItem[];
  versions: TierCoverageVersionItem[];
}

export interface MissingTierCoverageItem {
  tier: number;
  label: string;
  total_students: number;
  unassigned_students: number;
  draft_versions_count: number;
  draft_version_ids: number[];
  recommended_variant_count: number;
  student_preview: Array<{
    id: number;
    username: string;
    first_name: string;
    last_name: string;
  }>;
  students?: TierCoverageStudentItem[];
}

export interface AvailablePaperTierItem {
  tier: number;
  label: string;
  finalized_versions_count: number;
  draft_versions_count: number;
  total_students: number;
  unassigned_students: number;
  versions: TierCoverageVersionItem[];
}

export interface TierCoverageReport {
  paper_id: number;
  paper_title: string;
  class_section_id: number | null;
  class_section_name: string | null;
  source_mode: string;
  has_cached_pdf_text: boolean;
  base_constraints_ready: boolean;
  can_quick_generate: boolean;
  legacy_finalized_count: number;
  summary: {
    total_students_in_scope: number;
    already_assigned_count: number;
    matched_students_count: number;
    unassigned_matched_count: number;
    missing_students_count: number;
    missing_unassigned_count: number;
  };
  matched_tiers: MatchedTierCoverageItem[];
  missing_tiers: MissingTierCoverageItem[];
  available_paper_tiers: AvailablePaperTierItem[];
}

export interface TieredDeliveryDispatchResponse {
  batch_id: string;
  mode: 'ONLINE' | 'PRINT';
  deliveries_count: number;
  deliveries: Delivery[];
  assigned_students_total: number;
  already_skipped_count?: number;
  tier_allocations: Array<{
    tier: number;
    label: string;
    versions_dispatched: number;
    students_assigned: number;
  }>;
  remaining_unmatched_tiers: Array<{
    tier: number;
    label: string;
    student_count: number;
    reason: string;
  }>;
  remaining_unmatched_students_count: number;
}

export interface PaperDeliveryBatchTierItem {
  tier: number;
  label: string;
  sets_count: number;
  students_count: number;
}

export interface PaperDeliveryBatchItem {
  batch_key: string;
  batch_id: string | null;
  is_tiered_batch: boolean;
  mode: 'ONLINE' | 'PRINT';
  target_class_id: number | null;
  target_class_name: string | null;
  created_at: string;
  deliveries_count: number;
  assigned_students_total: number;
  attempts_submitted_total: number;
  tiers: PaperDeliveryBatchTierItem[];
  deliveries: Array<{
    id: number;
    paper_version: number;
    version_label: string;
    proficiency_tier: number | null;
    proficiency_label: string;
    variant_index?: number | null;
    friendly_label?: string;
    assigned_students_count: number;
    attempts_submitted_count: number;
    mode: 'ONLINE' | 'PRINT';
    status: string;
  }>;
}

export interface PaperDeliverySummaryResponse {
  paper_id: number;
  total_deliveries: number;
  batches: PaperDeliveryBatchItem[];
}

export interface PaperExportJobStatusResponse {
  job_id: string;
  paper_id: number;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | string;
  export_format: 'pdf' | 'docx';
  total_items: number;
  completed_items: number;
  progress_percent: number;
  current_stage: string;
  filename: string;
  file_size_bytes: number;
  error_message: string;
}

export interface AttemptQuestionItem {
  question_id: number;
  question_text: string;
  question_type: 'MCQ' | 'SHORT_ANSWER' | 'LONG_ANSWER' | string;
  marks: number;
  options: Record<string, string> | null;
  student_response: string;
}

export interface AttemptStartResponse {
  attempt_id: number;
  delivery_id: number;
  paper_title: string;
  instructions: string;
  version_label: string;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  variant_index?: number | null;
  friendly_label?: string;
  total_marks: string | number;
  status: string;
  started_at: string;
  duration_minutes?: number;
  warning_count?: number;
  exam_security_enabled?: boolean;
  available_until?: string | null;
  questions: AttemptQuestionItem[];
}

export interface AttemptSubmitResponse {
  id: number;
  delivery: number;
  paper_title: string;
  status: 'SUBMITTED' | 'EVALUATED' | string;
  score: number;
  max_score: number;
  started_at: string;
  submitted_at: string;
  progression_outcome?: ProgressionOutcome | null;
  message: string;
}

export interface RubricCriterionItem {
  label: string;
  points: number;
  max_points: number;
  status: string;
  evidence_quote?: string;
}

export type GradingSourceType =
  | 'AUTO_RULE'
  | 'AUTO_MATH'
  | 'AI_GRADED'
  | 'AI_NEEDS_REVIEW'
  | 'AI_QUEUED'
  | 'TEACHER_VERIFIED'
  | 'MANUAL_PENDING'
  | string;

export interface AttemptQuestionDiagram {
  image_url?: string;
  title?: string;
  caption?: string;
  figure_id?: string;
}

export interface StudentResultAnswerItem {
  question_id: number;
  question_text: string;
  question_type: string;
  max_marks: number;
  options?: Record<string, string> | null;
  diagram?: AttemptQuestionDiagram | null;
  case_study_passage?: string;
  student_response: string;
  is_correct: boolean | null;
  marks_awarded: number | null;
  pending_manual_review: boolean;
  correct_answer?: string | Record<string, any>;
  grading_source?: GradingSourceType;
  ai_confidence?: number | null;
  ai_feedback?: string;
  teacher_overridden?: boolean;
}

export interface StudentAttemptResult {
  id: number;
  delivery: number;
  paper_title: string;
  status: 'SUBMITTED' | 'EVALUATED' | string;
  score: number | null;
  max_score: number;
  warning_count?: number;
  is_evaluation_pending?: boolean;
  evaluation_message?: string;
  progression_outcome?: ProgressionOutcome | null;
  started_at: string;
  submitted_at: string;
  answers: StudentResultAnswerItem[];
}

export interface Attempt {
  id: number;
  delivery: number;
  delivery_detail?: Delivery;
  student: number;
  student_name?: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'EVALUATED' | 'GRADED';
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  total_marks: number | null;
  percentage: number | null;
  time_spent_seconds?: number;
  answers?: Answer[];
}

export interface Answer {
  id: number;
  attempt: number;
  question_id: number;
  student_answer?: any;
  student_response?: string;
  is_correct: boolean | null;
  marks_awarded: number | null;
  auto_graded?: boolean;
  teacher_feedback?: string;
}

export interface DeliveryRosterAttempt {
  attempt_id: number;
  student_id: number;
  student_username: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'EVALUATED' | string;
  score: number | null;
  max_score: number;
  submitted_at: string | null;
}

export interface DeliveryResultsRoster {
  delivery_id: number;
  paper_title: string;
  version_label: string;
  proficiency_tier?: number | null;
  proficiency_label?: string;
  variant_index?: number | null;
  friendly_label?: string;
  total_marks: number;
  total_students_assigned: number;
  attempts_count: number;
  submitted_count: number;
  evaluated_count: number;
  attempts: DeliveryRosterAttempt[];
}

export interface TeacherAttemptAnswerItem {
  answer_id?: number;
  question_id: number;
  question_text: string;
  question_type: string;
  max_marks: number;
  student_response: string;
  correct_answer?: string | Record<string, any>;
  options?: Record<string, string> | null;
  diagram?: AttemptQuestionDiagram | null;
  case_study_passage?: string;
  is_correct: boolean | null;
  marks_awarded: number | null;
  needs_grading?: boolean;
  grading_source?: GradingSourceType;
  ai_marks_suggested?: number | null;
  ai_confidence?: number | null;
  ai_feedback?: string;
  rubric_breakdown?: RubricCriterionItem[];
  teacher_overridden?: boolean;
  needs_review?: boolean;
}

export interface TeacherAttemptDetail {
  id: number;
  delivery: number;
  paper_title: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'EVALUATED' | string;
  score: number;
  max_score: number;
  started_at: string;
  submitted_at: string | null;
  student_id: number;
  student_username: string;
  answers: TeacherAttemptAnswerItem[];
}

export interface GradeAnswerInput {
  marks_awarded: number;
  is_correct?: boolean;
}

export interface GradeAnswerResponse {
  attempt_id: number;
  question_id: number;
  marks_awarded: number;
  is_correct: boolean;
  attempt_score: number;
  attempt_status: string;
}

export interface School {
  id: number;
  name: string;
  institution_type?: 'SCHOOL' | 'COLLEGE' | 'COACHING' | 'HYBRID' | string;
  config?: Record<string, any>;
  max_students?: number;
  max_teachers?: number;
  question_bank_enabled?: boolean;
  validation_workflow_enabled?: boolean;
  pyq_analysis_enabled?: boolean;
  student_count?: number;
  teacher_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface SchoolAdminCreateInput {
  username: string;
  password: string;
  email: string;
  mobile_number: string;
  first_name?: string;
  last_name?: string;
}

export interface SchoolCreateInput {
  name: string;
  institution_type?: 'SCHOOL' | 'COLLEGE' | 'COACHING' | 'HYBRID' | string;
  max_students?: number;
  max_teachers?: number;
  question_bank_enabled?: boolean;
  validation_workflow_enabled?: boolean;
  pyq_analysis_enabled?: boolean;
  config?: Record<string, any>;
  admin?: SchoolAdminCreateInput;
}

export interface SchoolUpdateInput {
  name?: string;
  institution_type?: 'SCHOOL' | 'COLLEGE' | 'COACHING' | 'HYBRID' | string;
  max_students?: number;
  max_teachers?: number;
  question_bank_enabled?: boolean;
  validation_workflow_enabled?: boolean;
  pyq_analysis_enabled?: boolean;
  config?: Record<string, any>;
}

export interface ClassSubjectTeacher {
  id: number;
  class_section: number;
  subject: string;
  teacher: number;
  teacher_name?: string;
  teacher_email?: string;
  teacher_mobile?: string;
}

export interface ClassSection {
  id: number;
  school: number;
  level_type?: 'SCHOOL' | 'COLLEGE' | 'COACHING' | 'CUSTOM' | string;
  standard: number | null;
  program?: string;
  academic_term?: string;
  custom_label?: string;
  academic_level?: string;
  section: string;
  name: string;
  max_students: number;
  student_count?: number;
  enrolled_students_count?: number;
  class_teacher: number | null;
  class_teacher_username?: string | null;
  class_teacher_name?: string | null;
  class_teacher_subject?: string;
  subject_teachers?: ClassSubjectTeacher[];
  created_at?: string;
  updated_at?: string;
}

export interface SubjectAssignment {
  id: number;
  class_section_id: number;
  class_name: string;
  level_type?: string;
  standard: number | null;
  program?: string;
  academic_term?: string;
  custom_label?: string;
  academic_level?: string;
  section: string;
  subject: string;
  student_count: number;
  max_students: number;
  class_teacher_id?: number | null;
  class_teacher_name?: string | null;
  is_class_teacher?: boolean;
}

export interface TeacherAssignmentsResponse {
  class_teacher_sections: ClassSection[];
  subject_assignments: SubjectAssignment[];
}

export interface ClassSectionCreateInput {
  level_type?: 'SCHOOL' | 'COLLEGE' | 'COACHING' | 'CUSTOM' | string;
  standard?: number | null;
  program?: string;
  academic_term?: string;
  custom_label?: string;
  section: string;
  max_students?: number;
  class_teacher?: number | null;
  class_teacher_subject?: string;
  school?: number;
}

export interface SchoolCapacityInfo {
  school_id: number;
  school_name: string;
  students: {
    limit: number;
    current: number;
    remaining: number;
  };
  teachers: {
    limit: number;
    current: number;
    remaining: number;
  };
}

export interface ImportSummary {
  total_rows: number;
  created_count: number;
  over_limit_count: number;
  duplicate_count: number;
  invalid_count: number;
  configured_limit: number;
  current_usage_before: number;
  current_usage_after: number;
  remaining_capacity_before: number;
  remaining_capacity_after: number;
}

export interface ImportCreatedRow {
  row_number: number;
  id: number;
  name: string;
  username: string;
  mobile_number: string;
  gr_number?: string;
  roll_number?: string;
  standard?: number;
  division?: string;
  class_name?: string;
  subject?: string;
  class_teacher?: string;
}

export interface ImportOverLimitRow {
  row_number: number;
  name: string;
  gr_number?: string;
  standard?: number;
  division?: string;
  subject?: string;
  error: string;
}

export interface ImportDuplicateRow {
  row_number: number;
  name: string;
  gr_number?: string;
  duplicate_field: string;
  error: string;
}

export interface ImportInvalidRow {
  row_number: number;
  name?: string;
  gr_number?: string;
  error: string;
}

export interface ImportReport {
  error?: string;
  summary: ImportSummary;
  created: ImportCreatedRow[];
  over_limit: ImportOverLimitRow[];
  duplicates: ImportDuplicateRow[];
  invalid: ImportInvalidRow[];
}



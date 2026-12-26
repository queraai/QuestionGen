import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { attemptsApi } from '../../../api/attempts';
import { AIGradeMetaBanner } from '../../../components/attempts/AIGradeMetaBanner';
import {
  AttemptQuestionPrompt,
  SolutionKeyReference,
} from '../../../components/attempts/AttemptQuestionContent';
import { MathText } from '../../../components/ui/MathText';
import { isRtlText } from '../../../utils/academicText';
import { useAuth } from '../../../auth/AuthContext';
import { SkeletonGradingDesk } from '../../../components/ui/skeleton';
import type { TeacherAttemptDetail, TeacherAttemptAnswerItem } from '../../../types';

interface GradeFormState {
  marks: string;
  isCorrect: boolean;
  isEditing: boolean;
  isSaving: boolean;
  error: string | null;
}

export const GradeAttemptPageTablet: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const attemptId = Number(id);
  const { dashboardPath } = useAuth();

  const [attempt, setAttempt] = useState<TeacherAttemptDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [gradingState, setGradingState] = useState<Record<number, GradeFormState>>({});

  const fetchAttempt = async (showLoading = true) => {
    if (showLoading) setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await attemptsApi.getTeacherAttemptDetail(attemptId);
      setAttempt(data);

      const initialMap: Record<number, GradeFormState> = {};
      data.answers.forEach((ans) => {
        const isGraded = ans.marks_awarded !== null;
        initialMap[ans.question_id] = {
          marks: ans.marks_awarded !== null ? String(ans.marks_awarded) : '0',
          isCorrect: ans.is_correct ?? false,
          isEditing: !isGraded,
          isSaving: false,
          error: null,
        };
      });
      setGradingState((prev) => ({ ...initialMap, ...prev }));
    } catch (err: any) {
      setErrorMessage(
        err.response?.data?.detail || 'Failed to load attempt details for grading.'
      );
    } finally {
      if (showLoading) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (attemptId) {
      fetchAttempt(true);
    }
  }, [attemptId]);

  const handleGradeChange = (questionId: number, field: 'marks' | 'isCorrect', value: any) => {
    setGradingState((prev) => ({
      ...prev,
      [questionId]: {
        ...prev[questionId],
        [field]: value,
        error: null,
      },
    }));
  };

  const handleToggleEdit = (questionId: number, editState: boolean) => {
    setGradingState((prev) => ({
      ...prev,
      [questionId]: {
        ...prev[questionId],
        isEditing: editState,
        error: null,
      },
    }));
  };

  const handleQuickPreset = (questionId: number, maxMarks: number, preset: 'zero' | 'half' | 'full') => {
    let marksVal = '0';
    let isCorrectVal = false;
    if (preset === 'full') {
      marksVal = String(maxMarks);
      isCorrectVal = true;
    } else if (preset === 'half') {
      marksVal = String(maxMarks / 2);
      isCorrectVal = false;
    }
    setGradingState((prev) => ({
      ...prev,
      [questionId]: {
        ...prev[questionId],
        marks: marksVal,
        isCorrect: isCorrectVal,
        error: null,
      },
    }));
  };

  const handleSaveGrade = async (ans: TeacherAttemptAnswerItem) => {
    const qState = gradingState[ans.question_id];
    if (!qState) return;

    const parsedMarks = parseFloat(qState.marks);
    if (isNaN(parsedMarks) || parsedMarks < 0) {
      setGradingState((prev) => ({
        ...prev,
        [ans.question_id]: {
          ...prev[ans.question_id],
          error: 'Marks must be a valid positive number.',
        },
      }));
      return;
    }

    if (parsedMarks > ans.max_marks) {
      setGradingState((prev) => ({
        ...prev,
        [ans.question_id]: {
          ...prev[ans.question_id],
          error: `Marks cannot exceed max marks (${ans.max_marks}).`,
        },
      }));
      return;
    }

    setGradingState((prev) => ({
      ...prev,
      [ans.question_id]: { ...prev[ans.question_id], isSaving: true, error: null },
    }));
    setSuccessBanner(null);

    try {
      const resp = await attemptsApi.gradeAnswer(attemptId, ans.question_id, {
        marks_awarded: parsedMarks,
        is_correct: qState.isCorrect,
      });

      setAttempt((prev) => {
        if (!prev) return null;
        const updatedAnswers = prev.answers.map((a) => {
          if (a.question_id === ans.question_id) {
            return {
              ...a,
              marks_awarded: resp.marks_awarded,
              is_correct: resp.is_correct,
              needs_grading: false,
            };
          }
          return a;
        });

        return {
          ...prev,
          score: resp.attempt_score,
          status: resp.attempt_status,
          answers: updatedAnswers,
        };
      });

      setGradingState((prev) => ({
        ...prev,
        [ans.question_id]: {
          ...prev[ans.question_id],
          isEditing: false,
          isSaving: false,
          marks: String(resp.marks_awarded),
          isCorrect: resp.is_correct,
          error: null,
        },
      }));

      setSuccessBanner(`Grade saved for Question #${ans.question_id}.`);
    } catch (err: any) {
      const errDetail =
        err.response?.data?.marks_awarded ||
        err.response?.data?.detail ||
        'Failed to save grade for this question.';
      setGradingState((prev) => ({
        ...prev,
        [ans.question_id]: {
          ...prev[ans.question_id],
          isSaving: false,
          error: typeof errDetail === 'string' ? errDetail : JSON.stringify(errDetail),
        },
      }));
    }
  };

  if (isLoading) {
    return <SkeletonGradingDesk />;
  }

  if (errorMessage || !attempt) {
    return (
      <div className="p-6 space-y-4 font-body">
        <div className="rounded-card border border-ember/30 bg-ember/10 text-ember p-5 text-sm font-medium">
          {errorMessage || 'Attempt record not found.'}
        </div>
        <Link
          to={dashboardPath}
          className="min-h-[48px] inline-flex items-center text-sm font-heading font-semibold text-forest hover:underline"
        >
          ← Return to Dashboard
        </Link>
      </div>
    );
  }

  const isEvaluated = attempt.status === 'EVALUATED';
  const pendingCount = attempt.answers.filter((a) => a.marks_awarded === null).length;

  return (
    <div className="pb-24 font-body space-y-6">
      {/* ── TOP UTILITY NAVIGATION ── */}
      <div className="flex items-center justify-between text-xs sm:text-sm">
        <Link
          to={`/deliveries/${attempt.delivery}/results`}
          className="font-heading font-semibold text-forest hover:underline flex items-center gap-1.5 py-1"
        >
          ← Return to Results Roster
        </Link>
        <Link
          to={dashboardPath}
          className="font-heading font-medium text-ink/60 hover:text-ink transition-colors py-1"
        >
          Dashboard
        </Link>
      </div>

      {/* ── STICKY SCORE & PROGRESS TICKER (TABLET ADAPTED) ── */}
      <div className="sticky top-16 z-30 bg-surface/95 backdrop-blur-md border border-border rounded-card p-5 shadow-float flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="font-heading font-bold text-base sm:text-lg text-ink">
              {attempt.paper_title || 'Question Paper'}
            </span>
            <span
              className={`pill text-[11px] font-semibold ${
                isEvaluated ? 'pill-forest' : 'pill-grape'
              }`}
            >
              {isEvaluated ? 'Evaluated' : 'Pending Grading'}
            </span>
          </div>

          <div className="text-xs text-ink/60 font-mono">
            Candidate: <strong className="text-ink font-semibold">{attempt.student_username}</strong> (ID #{attempt.student_id})
          </div>
        </div>

        {/* Live Running Score Ticker */}
        <div className="flex items-center gap-6 self-end sm:self-auto border-t sm:border-t-0 sm:border-l border-border pt-2 sm:pt-0 sm:pl-6">
          <div>
            <div className="text-[10px] font-mono uppercase text-ink/50 mb-0.5">
              Current Score
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-heading font-bold text-2xl sm:text-3xl text-forest">
                {attempt.score !== null ? attempt.score : 0}
              </span>
              <span className="font-heading font-normal text-sm text-ink/40">
                / {attempt.max_score} Marks
              </span>
            </div>
          </div>

          <div className="text-right">
            <div className="text-[10px] font-mono uppercase text-ink/50 mb-0.5">
              Pending Items
            </div>
            <span
              className={`pill text-xs font-semibold ${
                pendingCount > 0 ? 'pill-ember' : 'pill-forest'
              }`}
            >
              {pendingCount === 0 ? '✓ Complete' : `${pendingCount} Left to Grade`}
            </span>
          </div>
        </div>
      </div>

      {/* Notifications */}
      {successBanner && (
        <div className="rounded-card border border-forest/30 bg-forest/10 text-forest p-4 text-xs sm:text-sm font-semibold flex items-center gap-2">
          <span className="font-bold">✓</span>
          <span>{successBanner}</span>
        </div>
      )}

      {isEvaluated && (
        <div className="rounded-card border border-forest/30 bg-forest/10 text-forest p-4 text-xs sm:text-sm font-semibold flex items-center gap-2">
          <span>✓</span>
          <span>All candidate responses evaluated. This attempt is marked as <strong>EVALUATED</strong>.</span>
        </div>
      )}

      {/* ── QUESTION RESPONSES & TOUCH GRADING CONTROLS ── */}
      <div className="space-y-6">
        <div className="flex items-center justify-between border-b border-border/80 pb-2">
          <h2 className="font-heading font-bold text-xl text-ink">
            Responses & Touch Grading Rubric
          </h2>
          <span className="font-mono text-xs text-ink/50">
            {attempt.answers.length} Total Questions
          </span>
        </div>

        {attempt.answers.map((ans, idx) => {
          const qState = gradingState[ans.question_id] || {
            marks: '0',
            isCorrect: false,
            isEditing: true,
            isSaving: false,
            error: null,
          };
          const isObjective = ans.question_type === 'MCQ';
          const isGraded = ans.marks_awarded !== null;
          const isPending = !isGraded;
          const isLowConfidence = Boolean(ans.needs_review || ans.grading_source === 'AI_NEEDS_REVIEW');

          return (
            <div
              key={ans.question_id}
              className={`bg-surface border rounded-card p-6 shadow-card space-y-4 transition-all ${
                isLowConfidence
                  ? 'border-ember/60 border-l-4 border-l-ember bg-ember/[0.03]'
                  : isPending
                    ? 'border-ember/40'
                    : 'border-border'
              }`}
            >
              {/* Question Header */}
              <div className="flex items-center justify-between border-b border-border/70 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-bold text-xs bg-bg border border-border px-2.5 py-1 rounded-sm text-ink">
                    Q{idx + 1 < 10 ? `0${idx + 1}` : idx + 1}
                  </span>
                  <span className="pill pill-muted text-[10px]">
                    {ans.question_type}
                  </span>
                  <span className="font-mono text-xs text-ink/50">
                    Max: {ans.max_marks} {ans.max_marks === 1 ? 'Mark' : 'Marks'}
                  </span>
                </div>

                <div>
                  {isGraded ? (
                    <span className="font-mono text-xs font-bold text-forest bg-forest/10 px-3 py-1 rounded-pill">
                      Awarded: {ans.marks_awarded} / {ans.max_marks} pts
                    </span>
                  ) : (
                    <span className="pill pill-ember text-[10px] font-semibold">
                      Needs Teacher Grading
                    </span>
                  )}
                </div>
              </div>

              {/* Question Prompt, Case Study Passage, Diagram & MCQ Options */}
              <AttemptQuestionPrompt
                questionText={ans.question_text || ''}
                caseStudyPassage={ans.case_study_passage}
                diagram={ans.diagram}
                options={ans.options}
                studentResponse={ans.student_response}
                correctAnswer={ans.correct_answer}
                questionType={ans.question_type}
                revealCorrectOption
              />

              {/* ── PRIMARY READING TARGET: STUDENT'S SUBMITTED RESPONSE ── */}
              <div className="bg-bg border-2 border-border/80 rounded-card p-5 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-ink/50">
                  <span>Student's Submitted Response</span>
                  <span className="text-forest font-bold font-heading">Primary Reading Target</span>
                </div>

                {ans.student_response ? (
                  <div
                    className={`font-body text-base font-medium text-ink leading-relaxed break-words [overflow-wrap:anywhere] ${
                      isRtlText(ans.student_response) ? 'text-right' : ''
                    }`}
                    dir={isRtlText(ans.student_response) ? 'rtl' : 'ltr'}
                  >
                    <MathText text={ans.student_response} as="div" dir={isRtlText(ans.student_response) ? 'rtl' : 'ltr'} />
                  </div>
                ) : (
                  <div className="text-xs italic text-ink/40 font-mono">
                    (No response submitted by candidate)
                  </div>
                )}
              </div>

              {/* AI / Rule Grading Metadata, Confidence & Expandable Rubric */}
              <AIGradeMetaBanner
                gradingSource={ans.grading_source}
                aiConfidence={ans.ai_confidence}
                aiMarksSuggested={ans.ai_marks_suggested}
                aiFeedback={ans.ai_feedback}
                rubricBreakdown={ans.rubric_breakdown}
                teacherOverridden={ans.teacher_overridden}
              />

              {/* Reference Solution */}
              {ans.correct_answer !== undefined && ans.correct_answer !== null && (
                <div className="bg-forest/5 border border-forest/20 rounded-card p-3.5 text-xs text-forest space-y-1">
                  <span className="font-mono uppercase text-[10px] tracking-wider font-semibold block">
                    Solution Key Reference:
                  </span>
                  <SolutionKeyReference
                    correctAnswer={ans.correct_answer}
                    questionType={ans.question_type}
                    options={ans.options}
                  />
                </div>
              )}

              {/* ── TOUCH-OPTIMIZED GRADING CONTROLS ── */}
              {isObjective ? (
                <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-ink/60 font-mono">
                  <span>Auto-evaluated Objective Question</span>
                  <span
                    className={`font-bold ${
                      ans.is_correct ? 'text-forest' : 'text-ember'
                    }`}
                  >
                    {ans.is_correct ? '✓ Correct Answer' : '✗ Incorrect Answer'} ({ans.marks_awarded} pts)
                  </span>
                </div>
              ) : (
                <div className="pt-3 border-t border-border">
                  {qState.isEditing ? (
                    <div className="bg-surface-muted border border-border rounded-card p-4 sm:p-5 space-y-4">
                      {/* Responsive / 2-column touch control row */}
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        {/* Marks Input & Touch Quick Presets */}
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="text-xs font-heading font-semibold text-ink uppercase">
                            Award:
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max={ans.max_marks}
                            value={qState.marks}
                            onChange={(e) =>
                              handleGradeChange(ans.question_id, 'marks', e.target.value)
                            }
                            disabled={qState.isSaving}
                            className="w-24 min-h-[44px] rounded-card border border-border bg-surface px-3 py-2 text-base font-bold text-ink text-center focus:border-forest focus:outline-none"
                          />
                          <span className="text-xs font-mono text-ink/50">
                            / {ans.max_marks} pts
                          </span>

                          {/* Large Touch Quick Presets */}
                          <div className="flex items-center gap-2 pl-2 border-l border-border">
                            <button
                              type="button"
                              onClick={() => handleQuickPreset(ans.question_id, ans.max_marks, 'zero')}
                              className="min-h-[44px] px-3.5 py-2 text-xs font-mono font-bold rounded-card bg-surface border border-border text-ink hover:bg-surface-muted active:scale-95 cursor-pointer"
                              title="Set 0 marks"
                            >
                              0
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickPreset(ans.question_id, ans.max_marks, 'half')}
                              className="min-h-[44px] px-3.5 py-2 text-xs font-mono font-bold rounded-card bg-surface border border-border text-ink hover:bg-surface-muted active:scale-95 cursor-pointer"
                              title="Set half marks"
                            >
                              ½
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickPreset(ans.question_id, ans.max_marks, 'full')}
                              className="min-h-[44px] px-4 py-2 text-xs font-mono rounded-card bg-forest/15 border border-forest/30 text-forest font-bold hover:bg-forest/25 active:scale-95 cursor-pointer"
                              title="Set full marks"
                            >
                              Full ({ans.max_marks})
                            </button>
                          </div>
                        </div>

                        {/* Checkbox & Save Actions */}
                        <div className="flex items-center gap-4 self-end md:self-auto">
                          <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer text-xs sm:text-sm font-heading font-medium text-ink px-2 select-none">
                            <input
                              type="checkbox"
                              checked={qState.isCorrect}
                              onChange={(e) =>
                                handleGradeChange(ans.question_id, 'isCorrect', e.target.checked)
                              }
                              disabled={qState.isSaving}
                              className="w-4 h-4 rounded text-forest focus:ring-forest accent-forest"
                            />
                            <span>Mark Correct</span>
                          </label>

                          <div className="flex items-center gap-2.5">
                            {isGraded && (
                              <button
                                type="button"
                                onClick={() => handleToggleEdit(ans.question_id, false)}
                                disabled={qState.isSaving}
                                className="min-h-[44px] px-4 py-2 text-xs font-heading font-medium rounded-pill border border-border bg-surface text-ink hover:bg-surface-muted transition-colors cursor-pointer active:scale-95"
                              >
                                Cancel
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleSaveGrade(ans)}
                              disabled={qState.isSaving}
                              className="min-h-[44px] px-6 py-2 text-xs sm:text-sm font-heading font-semibold rounded-pill bg-forest text-white hover:bg-forest/90 transition-all shadow-sm cursor-pointer disabled:opacity-50 active:scale-95"
                            >
                              {qState.isSaving ? 'Saving...' : 'Save Grade'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {qState.error && (
                        <p className="text-xs text-ember font-medium pt-1">
                          {qState.error}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-xs py-2">
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-forest text-sm">
                          Graded: {ans.marks_awarded} / {ans.max_marks} pts
                        </span>
                        <span
                          className={`pill text-[10px] ${
                            ans.is_correct ? 'pill-forest' : 'pill-ember'
                          }`}
                        >
                          {ans.is_correct ? 'Correct' : 'Partial / Incorrect'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleEdit(ans.question_id, true)}
                        className="min-h-[40px] px-3 inline-flex items-center font-heading font-semibold text-xs text-forest hover:underline cursor-pointer"
                      >
                        Edit Grade ✎
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── FOOTER NAVIGATION ── */}
      <div className="pt-6 border-t border-border flex items-center justify-between">
        <Link
          to={`/deliveries/${attempt.delivery}/results`}
          className="min-h-[44px] px-5 py-2.5 inline-flex items-center text-xs sm:text-sm font-heading font-semibold rounded-pill border border-border bg-surface text-ink hover:bg-surface-muted transition-colors active:scale-95"
        >
          ← Return to Results Roster
        </Link>

        <Link
          to={dashboardPath}
          className="min-h-[44px] px-4 inline-flex items-center text-xs sm:text-sm font-heading font-medium text-ink/60 hover:text-ink transition-colors"
        >
          Dashboard
        </Link>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { attemptsApi } from '../../../api/attempts';
import type { AttemptStartResponse } from '../../../types';
import {
  ChevronLeft,
  ChevronRight,
  Send,
  Shield,
  Clock,
  Maximize2,
  Wifi,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { SkeletonExamEnvironment } from '../../../components/ui/skeleton';
import { useExamProctoring } from '../../../hooks/useExamProctoring';
import { useExamCountdown } from '../../../hooks/useExamCountdown';
import { ProctoringWarningModal } from '../../../components/attempts/ProctoringWarningModal';
import { ConfirmSubmitModal } from '../../../components/attempts/ConfirmSubmitModal';
import { useOfflineExamSync } from '../../../hooks/useOfflineExamSync';
import { MathText } from '../../../components/ui/MathText';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export const TestAttemptPageMobile: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const deliveryId = Number(id);
  const navigate = useNavigate();

  const [attemptData, setAttemptData] = useState<AttemptStartResponse | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [saveStatuses, setSaveStatuses] = useState<Record<number, SaveStatus>>({});
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState(false);
  const [hasEnteredFullscreen, setHasEnteredFullscreen] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);

  // Offline resilience hook for mobile
  const {
    isOnline,
    pendingCount,
    isSyncing,
    saveAnswer: offlineSaveAnswer,
    flushQueue,
    getStoredAnswers,
    clearOfflineCache,
  } = useOfflineExamSync({
    deliveryId,
    attemptId: attemptData?.attempt_id,
    onAnswerSaved: (qId) => {
      setSaveStatuses((prev) => ({ ...prev, [qId]: 'saved' }));
    },
    onAnswerSaveError: (qId) => {
      setSaveStatuses((prev) => ({ ...prev, [qId]: 'error' }));
    },
  });

  const handleAutoSubmitOnMaxWarnings = useCallback(async () => {
    if (!attemptData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await attemptsApi.submitAttempt(attemptData.attempt_id);
    } catch {
      // Ignore if already submitted
    } finally {
      clearOfflineCache();
      navigate(`/attempts/${attemptData.attempt_id}/result`, { replace: true });
    }
  }, [attemptData, isSubmitting, navigate, clearOfflineCache]);

  const securityEnabled = attemptData?.exam_security_enabled !== false;
  // Anti-cheating exam proctoring hook with mandatory fullscreen enforcement
  const {
    warningCount,
    activeWarning,
    dismissWarning,
    isFullscreen,
    requestFullscreen,
  } = useExamProctoring({
    attemptId: attemptData?.attempt_id,
    initialWarningCount: attemptData?.warning_count ?? 0,
    isActive: Boolean(attemptData && !isSubmitting && !isExpired && attemptData.exam_security_enabled !== false),
    hasStarted: hasEnteredFullscreen,
    maxWarnings: 5,
    onMaxWarningsReached: handleAutoSubmitOnMaxWarnings,
  });

  // Reverse countdown timer
  const { formattedTime, isUrgent } = useExamCountdown({
    startedAt: attemptData?.started_at,
    durationMinutes: attemptData?.duration_minutes ?? 60,
    availableUntil: attemptData?.available_until,
    onTimeExpired: handleAutoSubmitOnMaxWarnings,
  });

  // Prevent student from closing or reloading tab without warning
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (attemptData && !isSubmitting && !isExpired) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [attemptData, isSubmitting, isExpired]);

  // Swipe detection refs
  const touchStartX = useRef<number | null>(null);

  const debounceTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    return () => {
      Object.values(debounceTimers.current).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    const startOrResume = async () => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const data = await attemptsApi.startOrResumeAttempt(deliveryId);

        if (data.status === 'SUBMITTED' || data.status === 'EVALUATED') {
          clearOfflineCache();
          navigate(`/attempts/${data.attempt_id}/result`, { replace: true });
          return;
        }

        setAttemptData(data);

        // Merge server responses with local offline cache
        const localBackup = getStoredAnswers();
        const initialAnswers: Record<number, string> = {};
        const initialStatuses: Record<number, SaveStatus> = {};
        data.questions.forEach((q) => {
          const val = q.student_response || localBackup[q.question_id] || '';
          initialAnswers[q.question_id] = val;
          initialStatuses[q.question_id] = q.student_response ? 'saved' : val ? 'saving' : 'idle';
        });
        setAnswers(initialAnswers);
        setSaveStatuses(initialStatuses);

        if (data.available_until && new Date() > new Date(data.available_until)) {
          setIsExpired(true);
        }
      } catch (err: any) {
        const resData = err.response?.data;
        const detail = resData?.detail;
        if (resData?.attempt_id) {
          clearOfflineCache();
          navigate(`/attempts/${resData.attempt_id}/result`, { replace: true });
          return;
        }
        if (detail === 'This test has expired.') {
          setIsExpired(true);
        }
        setErrorMessage(
          detail || 'Failed to start assessment. Please try again.'
        );
      } finally {
        setIsLoading(false);
      }
    };

    if (deliveryId) {
      startOrResume();
    }
  }, [deliveryId, navigate, clearOfflineCache, getStoredAnswers]);

  const performSave = useCallback(
    async (_attemptId: number, questionId: number, responseText: string) => {
      setSaveStatuses((prev) => ({ ...prev, [questionId]: 'saving' }));
      await offlineSaveAnswer(questionId, responseText);
    },
    [offlineSaveAnswer]
  );

  const handleTextChange = (questionId: number, value: string) => {
    if (isExpired || isSubmitting || !attemptData) return;

    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setSaveStatuses((prev) => ({ ...prev, [questionId]: 'saving' }));

    if (debounceTimers.current[questionId]) {
      clearTimeout(debounceTimers.current[questionId]);
    }

    debounceTimers.current[questionId] = setTimeout(() => {
      performSave(attemptData.attempt_id, questionId, value);
    }, 600);
  };

  const handleMcqSelect = (questionId: number, optionKey: string) => {
    if (isExpired || isSubmitting || !attemptData) return;
    setAnswers((prev) => ({ ...prev, [questionId]: optionKey }));
    performSave(attemptData.attempt_id, questionId, optionKey);
  };

  const handleSubmitAttempt = async () => {
    if (!attemptData || isSubmitting) return;

    if (!isOnline) {
      setErrorMessage('You are currently offline. Please reconnect to submit your assessment.');
      setShowSubmitModal(false);
      return;
    }

    if (pendingCount > 0) {
      await flushQueue();
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await attemptsApi.submitAttempt(attemptData.attempt_id);
      clearOfflineCache();
      navigate(`/attempts/${attemptData.attempt_id}/result`, { replace: true });
    } catch (err: any) {
      const detail =
        err.response?.data?.detail ||
        err.response?.data?.non_field_errors?.[0] ||
        'Failed to submit test attempt.';
      setErrorMessage(detail);
      setShowSubmitModal(false);
      setIsSubmitting(false);
    }
  };

  // Touch Swipe handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || !attemptData) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartX.current - touchEndX;

    if (Math.abs(diff) > 50) {
      // Swiped Left -> Next
      if (diff > 0 && currentIndex < attemptData.questions.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      }
      // Swiped Right -> Prev
      else if (diff < 0 && currentIndex > 0) {
        setCurrentIndex((prev) => prev - 1);
      }
    }
    touchStartX.current = null;
  };

  if (isLoading) {
    return <SkeletonExamEnvironment />;
  }

  if (errorMessage && !attemptData) {
    return (
      <div className="space-y-4 font-body py-6">
        <div className="rounded-card border border-ember/30 bg-ember/10 text-ember p-4 text-xs font-medium">
          {errorMessage}
        </div>
        <Link
          to="/dashboard/student"
          className="w-full py-3 px-4 rounded-pill border border-border bg-surface text-ink text-xs font-heading font-semibold flex items-center justify-center"
        >
          Return to Student Portal
        </Link>
      </div>
    );
  }

  if (!attemptData || attemptData.questions.length === 0) {
    return (
      <div className="p-6 text-center text-xs text-ink/60 bg-surface border border-border rounded-card space-y-3">
        <p>No questions found for this test.</p>
        <Link to="/dashboard/student" className="text-forest underline font-semibold">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  const currentQ = attemptData.questions[currentIndex];
  const totalQuestions = attemptData.questions.length;
  const currentAnswer = answers[currentQ.question_id] || '';
  const currentStatus = saveStatuses[currentQ.question_id] || 'idle';
  const isLastQuestion = currentIndex === totalQuestions - 1;

  const answeredCount = Object.values(answers).filter((a) => a.trim().length > 0).length;

  return (
    <div
      className="space-y-4 font-body select-none"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ── MANDATORY SECURE FULLSCREEN GATE & MONITORING LOCK (MOBILE) ── */}
      {securityEnabled && !isFullscreen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg/95 backdrop-blur-md animate-in fade-in">
          <div className="max-w-md w-full bg-surface border border-forest/30 rounded-2xl p-6 shadow-2xl text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-forest/10 border border-forest/20 flex items-center justify-center mx-auto text-forest">
              <Maximize2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-heading font-bold text-lg text-ink">
                {hasEnteredFullscreen ? 'Assessment Locked: Full Screen Required' : 'Full-Screen Assessment Mode Required'}
              </h2>
              <p className="text-xs text-ink/70 leading-relaxed">
                {hasEnteredFullscreen
                  ? 'You exited full-screen mode, switched apps, or accessed system panels. To maintain test integrity, questions are hidden until you return to full screen.'
                  : 'This examination is proctored with active anti-cheating controls. You must enter and remain in full-screen mode before accessing questions.'}
              </p>
            </div>

            <div className="rounded-card bg-surface-muted/60 border border-border p-3 text-left text-[11px] font-mono text-ink/75 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-forest shrink-0" />
                <span>Switching apps & notification shade recorded</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-forest shrink-0" />
                <span>Back navigation & browsing tabs blocked</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-ember shrink-0" />
                <span>Exceeding 5 warnings will auto-submit exam</span>
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                await requestFullscreen();
                setHasEnteredFullscreen(true);
              }}
              className="w-full py-3.5 px-5 rounded-pill bg-forest text-white font-heading font-semibold text-xs hover:bg-forest/90 shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-98 min-h-[48px]"
            >
              <Maximize2 className="w-4 h-4" />
              <span>{hasEnteredFullscreen ? 'Return to Full Screen to Continue' : 'Enter Full Screen & Begin Assessment'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Top Focus Status Header (2-Tier Zero-Overflow Layout) ── */}
      <div className="p-3 rounded-card bg-surface border border-border shadow-xs space-y-2">
        {/* Tier 1: Title on left, countdown, offline status, and proctoring shield on right */}
        <div className="flex items-center justify-between gap-2">
          <span className="font-heading font-bold text-xs text-ink truncate flex-1" title={attemptData.paper_title}>
            {attemptData.paper_title || 'Assessment'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Mobile Offline / Connection Pill */}
            <span
              className={`pill text-[10px] py-0.5 px-1.5 font-mono font-semibold flex items-center gap-1 ${
                !isOnline
                  ? 'bg-ember/15 text-ember border border-ember/30 animate-pulse'
                  : isSyncing || pendingCount > 0
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                  : 'bg-forest/10 text-forest border border-forest/20'
              }`}
              title={!isOnline ? 'Offline: cached locally' : pendingCount > 0 ? `${pendingCount} syncing` : 'Connected'}
            >
              {!isOnline ? (
                <>
                  <WifiOff className="w-2.5 h-2.5 text-ember" />
                  <span>Offline</span>
                </>
              ) : isSyncing || pendingCount > 0 ? (
                <>
                  <RefreshCw className="w-2.5 h-2.5 animate-spin text-amber-600" />
                  <span>{pendingCount}</span>
                </>
              ) : (
                <Wifi className="w-2.5 h-2.5 text-forest" />
              )}
            </span>

            <span
              className={`pill text-[10px] py-0.5 px-2 font-mono font-bold flex items-center gap-1 ${
                isUrgent
                  ? 'bg-ember/15 text-ember border border-ember/30 animate-pulse'
                  : 'bg-forest/10 text-forest border border-forest/20'
              }`}
              title="Time Remaining"
            >
              <Clock className={`w-3 h-3 ${isUrgent ? 'text-ember' : 'text-forest'}`} />
              <span>{formattedTime}</span>
            </span>

            {securityEnabled && (
              <span
                className={`pill text-[10px] py-0.5 px-2 flex items-center gap-1 ${
                  warningCount > 0
                    ? 'bg-ember/15 text-ember border border-ember/30 font-bold'
                    : 'bg-forest/10 text-forest border border-forest/20'
                }`}
                title={warningCount > 0 ? `${warningCount} Warning(s) Logged` : 'Proctoring Active'}
              >
                <Shield className="w-3 h-3" />
                <span>{warningCount > 0 ? `${warningCount}W` : 'Prot'}</span>
              </span>
            )}
          </div>
        </div>

        {/* Tier 2: Question progress on left, auto-save and marks on right */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/50 text-[11px]">
          <div className="font-mono text-ink/70">
            Question <span className="font-bold text-forest">{currentIndex + 1}</span> of {totalQuestions}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {currentStatus === 'error' ? (
              <button
                type="button"
                onClick={() => performSave(attemptData.attempt_id, currentQ.question_id, currentAnswer)}
                className="pill bg-ember/15 text-ember border border-ember/30 text-[10px] py-0.5 px-2 font-bold cursor-pointer active:scale-95 flex items-center gap-1"
                title="Tap to retry saving answer"
              >
                <span>! Retry Save</span>
              </button>
            ) : (
              <span
                className={`pill text-[10px] py-0.5 px-2 ${
                  currentStatus === 'saving'
                    ? 'pill-ember animate-pulse'
                    : currentStatus === 'saved'
                    ? 'pill-forest'
                    : 'pill-muted'
                }`}
              >
                {currentStatus === 'saving' ? 'Saving...' : currentStatus === 'saved' ? '✓ Saved' : 'Draft'}
              </span>
            )}

            <span className="pill pill-muted text-[10px] py-0.5 px-2 font-mono font-medium">
              {currentQ.marks || 1} mark{(currentQ.marks || 1) === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </div>

      {/* Network drop alert for mobile */}
      {!isOnline && (
        <div className="rounded-card border border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 p-2.5 text-[11px] font-medium flex items-center justify-between gap-2 shadow-xs animate-in fade-in">
          <div className="flex items-center gap-1.5">
            <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-600" />
            <span>Answers saved locally. Reconnect to auto-sync.</span>
          </div>
          <button
            type="button"
            onClick={() => flushQueue()}
            className="px-2 py-0.5 rounded-pill bg-amber-600 text-white font-semibold text-[10px] hover:bg-amber-700 transition-colors cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Question Quick-Jump Mini Bar ── */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
        {attemptData.questions.map((q, idx) => {
          const isAnswered = !!answers[q.question_id]?.trim();
          const isCurrent = idx === currentIndex;

          return (
            <button
              key={q.question_id}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`w-8 h-8 rounded-pill font-mono text-xs font-bold shrink-0 transition-all cursor-pointer ${
                isCurrent
                  ? 'bg-forest text-white shadow-xs scale-105'
                  : isAnswered
                  ? 'bg-forest/15 text-forest border border-forest/30'
                  : 'bg-surface border border-border text-ink/50'
              }`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>

      {/* ── One Question View Card ── */}
      <div className="p-4 rounded-card bg-surface border border-border shadow-card space-y-4 min-h-[260px] flex flex-col justify-between">
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px] text-ink/60 border-b border-border/50 pb-2">
            <span className="font-mono uppercase font-semibold">
              Type: {currentQ.question_type}
            </span>
            <span className="text-ink/40">Swipe left / right to navigate</span>
          </div>

          {/* Prompt with KaTeX Math rendering */}
          <MathText
            text={currentQ.question_text}
            as="h2"
            className="font-heading font-bold text-sm sm:text-base text-ink leading-relaxed"
          />

          {/* Response area: MCQ or Textarea */}
          {currentQ.question_type === 'MCQ' && currentQ.options ? (
            <div className="space-y-2 pt-2">
              {Object.entries(currentQ.options).map(([key, optText]) => {
                const isSelected = currentAnswer === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleMcqSelect(currentQ.question_id, key)}
                    className={`w-full p-3.5 rounded-card text-left flex items-center justify-between border transition-all active:scale-[0.99] cursor-pointer min-h-[48px] ${
                      isSelected
                        ? 'bg-forest text-white border-forest shadow-xs'
                        : 'bg-surface border-border text-ink hover:border-forest/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-6 h-6 rounded-pill text-xs font-mono font-bold flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-white text-forest' : 'bg-surface-muted text-ink/70 border border-border'
                        }`}
                      >
                        {key}
                      </span>
                      {/* Option text with MathText rendering */}
                      <MathText text={String(optText)} className="text-xs sm:text-sm font-body leading-snug" />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="pt-2">
              <textarea
                value={currentAnswer}
                onChange={(e) => handleTextChange(currentQ.question_id, e.target.value)}
                placeholder="Compose your response here. Autosaves automatically..."
                rows={5}
                className="w-full p-3.5 rounded-card bg-surface border border-border text-xs sm:text-sm font-body text-ink placeholder:text-ink/30 focus:border-forest focus:outline-none resize-none leading-relaxed"
              />
            </div>
          )}
        </div>

        {/* Swipe hint */}
        <div className="text-center pt-2 text-[10px] text-ink/40 font-mono">
          ← Swipe or tap buttons below to advance →
        </div>
      </div>

      {/* ── Bottom Controls & Submit ── */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
            disabled={currentIndex === 0}
            className="flex-1 py-3 px-3 rounded-pill border border-border bg-surface text-ink font-heading font-semibold text-xs active:scale-95 disabled:opacity-30 transition-all flex items-center justify-center gap-1 min-h-[48px]"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          {!isLastQuestion ? (
            <button
              type="button"
              id="mobile-next-question-btn"
              onClick={() => setCurrentIndex((prev) => Math.min(totalQuestions - 1, prev + 1))}
              className="flex-1 py-3 px-3 rounded-pill bg-forest text-white font-heading font-semibold text-xs hover:bg-forest/90 active:scale-95 transition-all shadow-xs flex items-center justify-center gap-1 min-h-[48px]"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              id="mobile-submit-modal-btn"
              onClick={() => setShowSubmitModal(true)}
              className="flex-1 py-3 px-3 rounded-pill bg-ember text-white font-heading font-semibold text-xs active:scale-95 transition-all shadow-xs flex items-center justify-center gap-1.5 min-h-[48px]"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Finish Test</span>
            </button>
          )}
        </div>

        {!isLastQuestion && (
          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="w-full text-center text-xs text-ink/60 hover:text-ink font-heading font-semibold py-1 cursor-pointer"
          >
            Review & Submit Assessment ({answeredCount}/{totalQuestions} completed)
          </button>
        )}
      </div>

      {/* Custom in-DOM Submission Confirmation Modal */}
      <ConfirmSubmitModal
        isOpen={showSubmitModal}
        onClose={() => setShowSubmitModal(false)}
        onConfirm={handleSubmitAttempt}
        isSubmitting={isSubmitting}
        answeredCount={answeredCount}
        totalQuestions={totalQuestions}
        formattedTimeRemaining={formattedTime}
        isTimeUrgent={isUrgent}
      />

      {/* Proctoring Warning Modal */}
      <ProctoringWarningModal
        warning={activeWarning}
        totalWarnings={warningCount}
        onDismiss={dismissWarning}
      />
    </div>
  );
};

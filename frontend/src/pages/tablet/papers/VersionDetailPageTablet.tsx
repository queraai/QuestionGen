import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { papersApi } from '../../../api/papers';
import { useAuth } from '../../../auth/AuthContext';
import type { PaperVersion } from '../../../types';
import { PaperWorkflowNavTablet } from './components/PaperWorkflowNavTablet';
import { Loader2, Copy, ArrowLeft, FileDown, Download } from 'lucide-react';
import { SkeletonPaperDetail } from '../../../components/ui/skeleton';
import { useToast } from '../../../context/ToastContext';
import { MathText } from '../../../components/ui/MathText';
import { AnswerLinesSelector } from '../../../components/papers/AnswerLinesSelector';
import { formatFriendlyVersionName } from '../../../utils/versionLabelUtils';
import { API_BASE_URL } from '../../../api/client';
import { groupVersionQuestionsIntoSections, isRtlText } from '../../../utils/versionSectionUtils';

const resolveImgUrl = (url?: string): string => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return `${API_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
};

export const VersionDetailPageTablet: React.FC = () => {
  const { id, versionId } = useParams<{ id: string; versionId: string }>();
  const paperId = Number(id);
  const vId = Number(versionId);
  const navigate = useNavigate();
  const { hasCapability } = useAuth();
  const toast = useToast();

  const [version, setVersion] = useState<PaperVersion | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isCloning, setIsCloning] = useState(false);
  const [linesPerMark, setLinesPerMark] = useState<number>(2);
  const [exportingPdf, setExportingPdf] = useState<'paper' | 'answer-key' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleDownloadPdf = async (target: 'paper' | 'answer-key') => {
    if (exportingPdf !== null) return;
    setExportingPdf(target);
    try {
      await papersApi.exportVersionPdf(paperId, vId, { target, linesPerMark });
      toast.success(target === 'answer-key' ? 'Downloaded Answer Key PDF.' : 'Downloaded Question Paper PDF.');
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to export PDF.');
    } finally {
      setExportingPdf(null);
    }
  };

  const fetchVersion = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await papersApi.getPaperVersion(paperId, vId);
      setVersion(data);
    } catch (err: any) {
      setErrorMessage(
        err.response?.data?.detail || 'Failed to load paper version details from server.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setIsFinalizing(false);
    setIsCloning(false);
    if (paperId && vId) {
      fetchVersion();
    }
  }, [paperId, vId]);

  const groupedSections = React.useMemo(() => {
    return groupVersionQuestionsIntoSections(version?.question_snapshot);
  }, [version?.question_snapshot]);

  const handleFinalize = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsFinalizing(true);
    try {
      const updated = await papersApi.finalizeVersion(paperId, vId);
      setVersion(updated);
      const msg = `${formatFriendlyVersionName(updated).displayName} has been finalized and locked for delivery.`;
      setSuccessMessage(msg);
      toast.success(msg);
    } catch (err: any) {
      const detail =
        err.response?.data?.detail ||
        err.response?.data?.non_field_errors?.[0] ||
        (typeof err.response?.data === 'string' ? err.response.data : JSON.stringify(err.response?.data)) ||
        'Failed to finalize version.';
      const msg = typeof detail === 'string' ? detail : JSON.stringify(detail);
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleCloneSame = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsCloning(true);
    try {
      const cloned = await papersApi.cloneVersion(paperId, vId, {});
      toast.success(`Created clone Version ${cloned.version_label}.`);
      setIsCloning(false);
      navigate(`/papers/${paperId}/versions/${cloned.id}`);
    } catch (err: any) {
      const detail =
        err.response?.data?.detail ||
        JSON.stringify(err.response?.data) ||
        'Failed to clone version.';
      const msg = typeof detail === 'string' ? detail : JSON.stringify(detail);
      setErrorMessage(msg);
      toast.error(msg);
      setIsCloning(false);
    }
  };

  if (isLoading) {
    return <SkeletonPaperDetail />;
  }

  if (!version) {
    return (
      <div className="space-y-6 font-body">
        <PaperWorkflowNavTablet currentStep="version" paperId={paperId} versionId={vId} />
        <div className="p-4 space-y-4">
          {errorMessage && (
            <div
              id="version-error-banner"
              className="rounded-card border border-ember/30 bg-ember/10 text-ember p-4 text-xs font-medium"
            >
              {errorMessage}
            </div>
          )}
          <Link
            to={`/papers/${paperId}`}
            className="text-xs font-heading font-semibold text-forest hover:underline"
          >
            ← Back to Paper Versions
          </Link>
        </div>
      </div>
    );
  }

  const isFinalized = version.status === 'FINALIZED';
  const canCreatePaper = hasCapability('CREATE_PAPER');
  const canAssignTest = hasCapability('ASSIGN_TEST');
  const questionCount = version.question_snapshot?.length || version.question_count || 0;
  const friendlyVersion = formatFriendlyVersionName(version);

  return (
    <div className="space-y-6 font-body pb-16">
      <PaperWorkflowNavTablet
        currentStep="version"
        paperId={paperId}
        paperTitle={version.paper_title}
        versionId={vId}
        versionLabel={friendlyVersion.displayName}
        preferTieredDelivery={Boolean(version.proficiency_tier)}
      />

      {successMessage && (
        <div
          id="version-success-banner"
          className="rounded-card border border-forest/30 bg-forest/10 text-forest p-4 text-xs font-semibold flex items-center gap-2"
        >
          <span>✓</span>
          <span>{successMessage}</span>
        </div>
      )}

      {/* ── Status Color-Block Header ── */}
      {isFinalized ? (
        <div className="bg-forest text-white rounded-card p-6 shadow-float space-y-4">
          <div className="flex items-center justify-between">
            <span className="pill pill-lime text-[10px] font-semibold">
              LOCKED IMMUTABLE SNAPSHOT
            </span>
            <span className="font-mono text-xs text-white/70">FINALIZED</span>
          </div>

          <div>
            <h1 className="font-heading font-bold text-2xl sm:text-3xl text-white tracking-tight break-words [overflow-wrap:anywhere]">
              {(version.paper_title || `Paper #${paperId}`).replace(/_/g, ' ')}
            </h1>
            <p className="text-white/80 text-xs mt-1">
              {friendlyVersion.displayName} is locked and ready for deployment.
            </p>
          </div>

          <div className="pt-3 border-t border-white/20 flex flex-wrap items-center gap-3">
            {canAssignTest && (
              <Link
                to={`/papers/${paperId}/versions/${vId}/deliver`}
                id="deliver-version-link"
                className="px-5 py-3 rounded-pill bg-ember text-white font-heading font-semibold text-xs hover:bg-ember/90 active:scale-95 transition-all shadow-sm min-h-[44px] flex items-center justify-center gap-2"
              >
                <span>Deliver Test</span>
                <span>→</span>
              </Link>
            )}

            <Link
              to={`/papers/${paperId}`}
              className="px-4 py-3 rounded-pill bg-white/10 hover:bg-white/20 border border-white/20 text-white font-heading font-semibold text-xs transition-colors min-h-[44px] flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Versions</span>
            </Link>

            <button
              type="button"
              disabled={exportingPdf !== null}
              onClick={() => void handleDownloadPdf('paper')}
              className="px-4 py-3 rounded-pill bg-lime text-ink font-heading font-semibold text-xs hover:bg-lime/90 transition-colors min-h-[44px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{exportingPdf === 'paper' ? 'Building PDF...' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              disabled={exportingPdf !== null}
              onClick={() => void handleDownloadPdf('answer-key')}
              className="px-4 py-3 rounded-pill bg-white/15 hover:bg-white/25 border border-white/25 text-white font-heading font-semibold text-xs transition-colors min-h-[44px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingPdf === 'answer-key' ? 'Building Key...' : 'Key PDF'}</span>
            </button>

            <AnswerLinesSelector
              value={linesPerMark}
              onChange={setLinesPerMark}
              variant="dark"
              compact
            />

            <Link
              to={`/papers/${paperId}/versions/${vId}/print`}
              id="print-layout-link"
              className="px-4 py-3 rounded-pill bg-surface text-ink font-heading font-semibold text-xs hover:bg-bg transition-colors min-h-[44px] flex items-center justify-center gap-2"
            >
              <span>View Print Sheet</span>
              <span>↗</span>
            </Link>

            {canCreatePaper && (
              <button
                onClick={handleCloneSame}
                id="clone-version-btn"
                disabled={isFinalizing || isCloning}
                className={`px-4 py-3 rounded-pill text-xs font-heading font-medium min-h-[44px] cursor-pointer flex items-center justify-center gap-2 border transition-all ${
                  isCloning
                    ? 'bg-[#06241b] text-white border-forest shadow-inner'
                    : 'bg-white/10 hover:bg-white/20 text-white border-white/20 disabled:opacity-50'
                }`}
              >
                {isCloning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-lime" />
                    <span>Cloning...</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-white/70" />
                    <span>Clone as Alternate Shift</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-surface border-2 border-ember/40 rounded-card p-6 shadow-card space-y-4">
          <div className="flex items-center justify-between">
            <span className="pill pill-ember text-[10px] font-semibold">
              DRAFT UNLOCKED
            </span>
            <span className="font-mono text-xs text-ink/50">DRAFT</span>
          </div>

          <div>
            <h1 className="font-heading font-bold text-2xl sm:text-3xl text-ink tracking-tight break-words [overflow-wrap:anywhere]">
              {(version.paper_title || `Paper #${paperId}`).replace(/_/g, ' ')}
            </h1>
            <p className="text-ink/70 text-xs mt-1">
              {friendlyVersion.displayName} is in draft status. Review questions before finalizing.
            </p>
          </div>

          <div className="pt-3 border-t border-border flex flex-wrap items-center gap-3">
            {canCreatePaper && (
              <button
                onClick={handleFinalize}
                id="finalize-version-btn"
                disabled={isFinalizing || isCloning}
                className="px-6 py-3 rounded-pill bg-forest text-white font-heading font-semibold text-xs hover:bg-forest/90 active:scale-95 transition-all shadow-sm min-h-[44px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>{isFinalizing ? 'Finalizing...' : 'Finalize & Lock Version'}</span>
                <span>🔒</span>
              </button>
            )}

            {canCreatePaper && (
              <button
                onClick={handleCloneSame}
                id="clone-version-btn"
                disabled={isFinalizing || isCloning}
                className={`px-4 py-3 rounded-pill text-xs font-heading font-medium min-h-[44px] cursor-pointer flex items-center justify-center gap-2 border transition-all ${
                  isCloning
                    ? 'bg-[#06241b] text-white border-forest shadow-inner'
                    : 'border-border bg-bg text-ink disabled:opacity-50'
                }`}
              >
                {isCloning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-lime" />
                    <span>Cloning...</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-forest" />
                    <span>Clone as Alternate Shift</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── 2-Column Bento Metrics Grid ── */}
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-surface border border-border rounded-card p-5 shadow-card">
          <div className="text-[10px] font-mono uppercase text-ink/50 mb-1">
            Total Examination Marks
          </div>
          <div className="font-heading font-bold text-2xl text-forest" id="version-total-marks">
            {version.total_marks}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-card p-5 shadow-card">
          <div className="text-[10px] font-mono uppercase text-ink/50 mb-1">
            Questions Snapshot
          </div>
          <div className="font-heading font-bold text-2xl text-ink" id="version-question-count">
            {questionCount}
          </div>
        </div>
      </div>

      {/* ── Structured Academic Exam Sections ── */}
      <div className="space-y-6">
        <div className="flex items-center justify-between border-b border-border/80 pb-2">
          <h2 className="font-heading font-bold text-lg text-ink">
            Snapshot Questions
          </h2>
          <span className="font-mono text-xs text-ink/50">
            {questionCount} {questionCount === 1 ? 'Question' : 'Questions'}
          </span>
        </div>

        {groupedSections.map((sec) => (
          <div key={sec.code} className="space-y-3">
            {/* Section Header Banner */}
            <div className="border border-border/90 bg-surface-muted/60 rounded-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
              <div>
                <h3 className="font-heading font-bold text-base text-ink tracking-tight">
                  {sec.title}
                </h3>
                {sec.instructions && (
                  <p className="text-xs text-ink/70 italic mt-0.5 font-serif">
                    {sec.instructions}
                  </p>
                )}
              </div>
              <div className="text-xs font-mono font-bold text-forest bg-forest/10 border border-forest/20 px-3 py-1 rounded-pill shrink-0 self-start sm:self-auto">
                {sec.questions.length} {sec.questions.length === 1 ? 'Question' : 'Questions'} • {sec.totalMarks} Marks
              </div>
            </div>

            {/* Questions within this section */}
            <div className="space-y-3">
              {sec.questions.map((q, qIdx) => (
                <div
                  key={q.question_id || qIdx}
                  className="bg-surface border border-border rounded-card p-5 shadow-card space-y-3 hover:border-forest/40 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs border-b border-border/70 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-xs bg-bg border border-border px-2 py-0.5 rounded-sm">
                        Q{(q.displayNum || (qIdx + 1)) < 10 ? `0${q.displayNum || (qIdx + 1)}` : (q.displayNum || (qIdx + 1))}
                      </span>
                      <span
                        className={`pill text-[10px] ${
                          q.question_type === 'MCQ'
                            ? 'pill-forest'
                            : q.question_type === 'SHORT_ANSWER'
                            ? 'pill-ember'
                            : 'pill-grape'
                        }`}
                      >
                        {q.question_type}
                      </span>
                      <span className="pill pill-muted text-[10px]">{q.difficulty}</span>
                    </div>

                    <span className="font-mono text-xs font-bold text-forest bg-forest/10 px-2.5 py-0.5 rounded-pill">
                      {q.marks} {q.marks === 1 ? 'Mark' : 'Marks'}
                    </span>
                  </div>

                  {q.case_study_passage && (
                    <div
                      className={`p-3.5 mb-2 rounded-card bg-sky-50 border-l-4 border-sky-600 text-xs text-ink/85 italic leading-relaxed break-words [overflow-wrap:anywhere] ${
                        isRtlText(q.case_study_passage) ? 'border-l-0 border-r-4 text-right' : ''
                      }`}
                      dir={isRtlText(q.case_study_passage) ? 'rtl' : 'ltr'}
                    >
                      <strong className="block not-italic font-heading font-semibold text-sky-900 mb-1">
                        {isRtlText(q.case_study_passage) ? 'مطالعہ عبارت / CASE STUDY PASSAGE:' : 'CASE STUDY / COMPREHENSION PASSAGE:'}
                      </strong>
                      <MathText text={q.case_study_passage} as="div" />
                    </div>
                  )}

                  <div className="font-body text-sm font-medium text-ink leading-relaxed">
                    <MathText text={q.question_text} as="div" />
                  </div>

                  {/* Diagram Display if attached */}
                  {q.diagram && q.diagram.image_url && (
                    <div className="py-2.5 flex flex-col items-center justify-center bg-bg/50 border border-border/60 rounded-card p-2">
                      <img
                        src={resolveImgUrl(q.diagram.image_url)}
                        alt={q.diagram.title || 'Question Diagram'}
                        className="max-h-56 max-w-sm object-contain border border-border rounded"
                        onError={(e) => {
                          const cur = (e.currentTarget as HTMLImageElement).src;
                          if (!cur.includes(':8000') && q.diagram?.image_url?.startsWith('/')) {
                            (e.currentTarget as HTMLImageElement).src = `http://127.0.0.1:8000${q.diagram.image_url}`;
                          }
                        }}
                      />
                      {q.diagram.title && (
                        <span className="text-[11px] font-mono text-ink/60 mt-1 italic">
                          {q.diagram.title}
                        </span>
                      )}
                    </div>
                  )}

                  {q.options && Object.keys(q.options).length > 0 && (
                    <div className="grid grid-cols-2 gap-2 pt-1 pl-2">
                      {Object.entries(q.options).map(([optKey, optVal]) => (
                        <div key={optKey} className="p-2 rounded-card border border-border/70 bg-bg text-xs flex items-baseline gap-1.5" dir="auto">
                          <span className="font-mono font-bold text-forest">({optKey})</span>
                          <MathText text={optVal} as="span" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        {(!version.question_snapshot || version.question_snapshot.length === 0) && (
          <div className="bg-surface border-2 border-dashed border-border rounded-card p-10 text-center text-xs text-ink/50">
            No questions snapshot recorded for this version.
          </div>
        )}
      </div>
    </div>
  );
};

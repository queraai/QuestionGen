import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileDown,
  FileText,
  Info,
  Loader2,
  Printer,
  Shuffle,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { papersApi, type AsyncGenerationJob } from '../../../api/papers';
import { useToast } from '../../../context/ToastContext';
import { usePackExportJob } from '../../../hooks/usePackExportJob';
import { useLiveProgressTiming } from '../../../hooks/useLiveProgressTiming';
import { ExportPackProgressBanner } from './ExportPackProgressBanner';
import { AnswerLinesSelector } from '../../../components/papers/AnswerLinesSelector';
import { ProficiencyBadge } from '../../../components/users/ProficiencyBadge';
import { formatFriendlyVersionName } from '../../../utils/versionLabelUtils';
import type {
  TierCoverageReport,
  TierCoverageStudentItem,
  TieredDeliveryDispatchResponse,
} from '../../../types';

interface MatchedTiersCardProps {
  mode: 'ONLINE' | 'PRINT';
  coverage: TierCoverageReport;
  includedMatchedTiers: Record<number, boolean>;
  tierSetCaps: Record<number, number>;
  includeAlreadyAssigned: boolean;
  onToggleTier: (tier: number) => void;
  onChangeSetCap: (tier: number, val: number, maxVal: number) => void;
  excludedStudentIds?: Record<number, boolean>;
  onToggleExcludedStudent?: (studentId: number) => void;
  onSetBulkExcludedStudents?: (studentIds: number[], exclude: boolean) => void;
  compact?: boolean;
}

const TierStudentList: React.FC<{
  students: TierCoverageStudentItem[];
  selectable?: boolean;
  includeAlreadyAssigned?: boolean;
  excludedStudentIds?: Record<number, boolean>;
  onToggleExcludedStudent?: (studentId: number) => void;
  onSetBulkExcludedStudents?: (studentIds: number[], exclude: boolean) => void;
}> = ({
  students,
  selectable = false,
  includeAlreadyAssigned = false,
  excludedStudentIds = {},
  onToggleExcludedStudent,
  onSetBulkExcludedStudents,
}) => {
  if (!students || students.length === 0) {
    return (
      <div className="mt-2.5 pt-2.5 border-t border-border/60 text-[11px] text-ink/55 italic">
        No student records available for this tier.
      </div>
    );
  }

  const selectableIds = selectable
    ? students.filter((st) => includeAlreadyAssigned || !st.already_assigned).map((st) => st.id)
    : [];
  const selectedCount = selectableIds.filter((id) => !excludedStudentIds[id]).length;

  return (
    <div className="mt-2.5 pt-2.5 border-t border-border/60 space-y-1.5">
      {selectable && selectableIds.length > 0 && onSetBulkExcludedStudents && (
        <div className="flex items-center justify-between text-[11px] px-1 pb-1">
          <span className="font-mono text-ink/60">
            Selected <strong className="text-forest">{selectedCount}</strong> / {selectableIds.length}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onSetBulkExcludedStudents(selectableIds, false)}
              className="font-heading font-semibold text-forest hover:underline cursor-pointer"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={() => onSetBulkExcludedStudents(selectableIds, true)}
              className="font-heading font-semibold text-ember hover:underline cursor-pointer"
            >
              Deselect all
            </button>
          </div>
        </div>
      )}
      <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
        {students.map((st) => {
          const displayName =
            st.first_name || st.last_name
              ? `${st.first_name} ${st.last_name}`.trim()
              : st.username;
          const canToggle = selectable && (includeAlreadyAssigned || !st.already_assigned) && Boolean(onToggleExcludedStudent);
          const isExcluded = Boolean(excludedStudentIds[st.id]);

          return (
            <div
              key={st.id}
              onClick={canToggle ? () => onToggleExcludedStudent?.(st.id) : undefined}
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-all ${
                canToggle ? 'cursor-pointer hover:border-forest/50' : ''
              } ${
                isExcluded && canToggle
                  ? 'bg-bg/60 border-border/50 opacity-60'
                  : 'bg-surface border-border/60'
              }`}
            >
              <div className="min-w-0 flex items-center gap-2.5">
                {canToggle && (
                  <input
                    type="checkbox"
                    checked={!isExcluded}
                    onChange={() => onToggleExcludedStudent?.(st.id)}
                    onClick={(e) => e.stopPropagation()}
                    className="w-3.5 h-3.5 rounded border-border accent-forest cursor-pointer shrink-0"
                  />
                )}
                <div className="w-6 h-6 rounded-full bg-forest/10 text-forest font-heading font-bold text-[10px] flex items-center justify-center shrink-0">
                  {displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-heading font-semibold text-ink truncate">
                    {displayName}
                    {st.roll_number && (
                      <span className="ml-1.5 text-[10px] font-mono text-ink/50">
                        #{st.roll_number}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-ink/50 truncate">
                    @{st.username}
                    {st.email ? ` • ${st.email}` : ''}
                  </div>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-pill text-[10px] font-heading font-semibold shrink-0 ${
                  isExcluded && canToggle
                    ? 'bg-ember/10 text-ember border border-ember/25'
                    : st.already_assigned
                    ? 'bg-surface-muted text-ink/60 border border-border'
                    : 'bg-forest/10 text-forest border border-forest/20'
                }`}
              >
                {isExcluded && canToggle
                  ? 'Opted Out'
                  : st.already_assigned
                  ? 'Already Assigned'
                  : 'Eligible'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const MatchedTiersCard: React.FC<MatchedTiersCardProps> = ({
  mode,
  coverage,
  includedMatchedTiers,
  tierSetCaps,
  includeAlreadyAssigned,
  onToggleTier,
  onChangeSetCap,
  excludedStudentIds = {},
  onToggleExcludedStudent,
  onSetBulkExcludedStudents,
  compact = false,
}) => {
  const rows = mode === 'PRINT' ? coverage.available_paper_tiers : coverage.matched_tiers;
  const [expandedTiers, setExpandedTiers] = useState<Record<number, boolean>>({});
  const toggleExpanded = (tier: number) =>
    setExpandedTiers((prev) => ({ ...prev, [tier]: !prev[tier] }));

  return (
    <div className="bg-surface border border-border rounded-card p-4 sm:p-6 shadow-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
        <div>
          <h2 className="font-heading font-bold text-base sm:text-lg text-ink flex items-center gap-2">
            {mode === 'ONLINE' ? (
              <Shuffle className="w-4 h-4 text-forest shrink-0" />
            ) : (
              <Printer className="w-4 h-4 text-forest shrink-0" />
            )}
            <span>
              {mode === 'ONLINE'
                ? 'Tier-Matched Ready Sets (Strict Random Distribution)'
                : 'Customizable Tier Print Sets'}
            </span>
          </h2>
          <p className="text-xs text-ink/65">
            {mode === 'ONLINE'
              ? 'Each student randomly receives a paraphrased set matching their exact assigned learning tier.'
              : 'Choose how many paraphrased sets to include per tier in your print package.'}
          </p>
        </div>

        <span className="pill pill-forest text-[10px]">
          {rows.length} Tier{rows.length === 1 ? '' : 's'} Ready
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-card border border-border bg-bg p-4 text-xs text-ink/70 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-forest shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-ink">
              {mode === 'ONLINE'
                ? 'No students in the current scope match existing finalized versions yet.'
                : 'No finalized tiered versions exist on this paper yet.'}
            </p>
            <p className="mt-1 text-ink/65">
              {coverage.missing_tiers.length > 0
                ? 'Use Quick-Generate Missing Tiers below to create matching sets in seconds without re-scanning your PDF.'
                : 'Generate or finalize tiered versions from the Paper Blueprint page first.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row) => {
            const isChecked = includedMatchedTiers[row.tier] !== false;
            const currentCap = tierSetCaps[row.tier] ?? row.finalized_versions_count;
            const rowStudents = 'students' in row && Array.isArray(row.students) ? row.students : [];
            const optedOutInRow =
              mode === 'ONLINE'
                ? rowStudents.filter(
                    (s) => (includeAlreadyAssigned || !s.already_assigned) && excludedStudentIds[s.id]
                  ).length
                : 0;
            const rawTargetCount =
              mode === 'ONLINE'
                ? includeAlreadyAssigned
                  ? row.total_students
                  : row.unassigned_students
                : row.total_students;
            const targetStudentCount = Math.max(0, rawTargetCount - optedOutInRow);

            return (
              <div
                key={row.tier}
                className={`rounded-card border p-3.5 transition-all ${
                  isChecked
                    ? 'border-forest bg-bg'
                    : 'border-border bg-surface opacity-70'
                }`}
              >
                <div
                  className={`flex ${
                    compact ? 'flex-col gap-3' : 'flex-col sm:flex-row sm:items-center justify-between gap-3'
                  }`}
                >
                  <label className="flex items-start sm:items-center gap-3 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleTier(row.tier)}
                      className="w-4 h-4 mt-0.5 sm:mt-0 rounded border-border accent-forest cursor-pointer shrink-0"
                    />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <ProficiencyBadge
                          tier={row.tier}
                          label={row.label}
                          showOrder
                          compact
                        />
                        <span className="pill pill-muted text-[10px]">
                          {row.finalized_versions_count} Finalized Set
                          {row.finalized_versions_count === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="text-xs text-ink/70 flex flex-wrap items-center gap-2 font-mono">
                        {mode === 'ONLINE' ? (
                          <span>
                            <strong className="text-forest">{targetStudentCount}</strong>{' '}
                            eligible student{targetStudentCount === 1 ? '' : 's'}
                            {optedOutInRow > 0 && (
                              <span className="text-ember">
                                {' '}({optedOutInRow} opted out)
                              </span>
                            )}
                            {row.total_students > row.unassigned_students && (
                              <span className="text-ink/50">
                                {' '}
                                ({row.total_students - row.unassigned_students} already assigned)
                              </span>
                            )}
                          </span>
                        ) : (
                          <span>
                            Class tier headcount:{' '}
                            <strong className="text-ink">{row.total_students}</strong>
                          </span>
                        )}
                        {'students' in row && Array.isArray(row.students) && row.students.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleExpanded(row.tier);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-heading font-semibold text-forest hover:underline cursor-pointer"
                          >
                            {expandedTiers[row.tier] ? (
                              <>
                                <span>Hide students</span>
                                <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                <span>View {row.students.length} students</span>
                                <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </label>

                  {/* Customizable Sets Stepper */}
                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-7 sm:pl-0">
                    <span className="text-[11px] font-heading font-semibold text-ink/70">
                      {mode === 'ONLINE' ? 'Use sets:' : 'Print sets:'}
                    </span>
                    <div className="inline-flex items-center border border-border rounded-pill bg-surface overflow-hidden">
                      <button
                        type="button"
                        disabled={!isChecked || currentCap <= 1}
                        onClick={() =>
                          onChangeSetCap(
                            row.tier,
                            currentCap - 1,
                            row.finalized_versions_count
                          )
                        }
                        className="px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-muted disabled:opacity-35 cursor-pointer min-h-[32px]"
                      >
                        -
                      </button>
                      <span className="px-2.5 text-xs font-mono font-bold text-forest min-w-[44px] text-center">
                        {currentCap}/{row.finalized_versions_count}
                      </span>
                      <button
                        type="button"
                        disabled={!isChecked || currentCap >= row.finalized_versions_count}
                        onClick={() =>
                          onChangeSetCap(
                            row.tier,
                            currentCap + 1,
                            row.finalized_versions_count
                          )
                        }
                        className="px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-muted disabled:opacity-35 cursor-pointer min-h-[32px]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
                {expandedTiers[row.tier] && 'students' in row && Array.isArray(row.students) && (
                  <TierStudentList
                    students={row.students}
                    selectable={mode === 'ONLINE'}
                    includeAlreadyAssigned={includeAlreadyAssigned}
                    excludedStudentIds={excludedStudentIds}
                    onToggleExcludedStudent={onToggleExcludedStudent}
                    onSetBulkExcludedStudents={onSetBulkExcludedStudents}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface MissingTiersGapCardProps {
  coverage: TierCoverageReport;
  selectedMissingTiers: Record<number, boolean>;
  missingVariantCounts: Record<number, number>;
  isStartingQuickGen: boolean;
  activeJob: AsyncGenerationJob | null;
  isFinalizingDraftTier: number | null;
  onToggleMissingTier: (tier: number) => void;
  onChangeVariantCount: (tier: number, val: number) => void;
  onQuickGenerate: () => void;
  onCancelQuickGen?: () => void;
  isCancellingQuickGen?: boolean;
  onFinalizeDraftTier: (tier: number) => void;
  compact?: boolean;
}

export const MissingTiersGapCard: React.FC<MissingTiersGapCardProps> = ({
  coverage,
  selectedMissingTiers,
  missingVariantCounts,
  isStartingQuickGen,
  activeJob,
  isFinalizingDraftTier,
  onToggleMissingTier,
  onChangeVariantCount,
  onQuickGenerate,
  onCancelQuickGen,
  isCancellingQuickGen = false,
  onFinalizeDraftTier,
  compact = false,
}) => {
  const totalUnits = Math.max(1, activeJob?.total_chunks || 1);
  const doneUnits = Math.min(totalUnits, Math.max(0, activeJob?.completed_chunks || 0));
  const [expandedMissing, setExpandedMissing] = useState<Record<number, boolean>>({});
  const toggleMissingExpanded = (tier: number) =>
    setExpandedMissing((prev) => ({ ...prev, [tier]: !prev[tier] }));
  const { primaryDisplay: quickTimingDisplay } = useLiveProgressTiming({
    jobKey: activeJob?.job_id,
    status: activeJob?.status,
    etaSeconds: activeJob?.eta_seconds,
    completedCount: doneUnits,
    totalCount: totalUnits,
  });

  if (coverage.missing_tiers.length === 0 && !activeJob) {
    return null;
  }
  const jobPct =
    activeJob?.status === 'COMPLETED'
      ? 100
      : doneUnits === 0
        ? 0
        : Math.min(99, Math.round((doneUnits / totalUnits) * 100));

  const generatableSelectedCount = coverage.missing_tiers.filter(
    (m) => selectedMissingTiers[m.tier] && m.draft_versions_count === 0
  ).length;

  const isRunningJob =
    isStartingQuickGen ||
    (activeJob !== null && (activeJob.status === 'QUEUED' || activeJob.status === 'RUNNING'));

  return (
    <div className="bg-surface border border-border rounded-card p-4 sm:p-6 shadow-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="pill pill-ember text-[10px]">
              Informational Notice • Not an Error
            </span>
          </div>
          <h2 className="font-heading font-bold text-base sm:text-lg text-ink flex items-center gap-2">
            <Users className="w-4 h-4 text-ember shrink-0" />
            <span>
              {coverage.summary.missing_unassigned_count} Remaining Student
              {coverage.summary.missing_unassigned_count === 1 ? '' : 's'} Across Missing Tiers
            </span>
          </h2>
          <p className="text-xs text-ink/65 leading-relaxed">
            You can assign matched students right now, or quick-generate matching sets below
            {coverage.has_cached_pdf_text
              ? ' using the already-scanned PDF text (no PDF re-scan needed).'
              : ' directly from the Question Bank.'}
          </p>
        </div>
      </div>

      {/* Live Quick-Generate Progress Banner */}
      {activeJob && (activeJob.status === 'QUEUED' || activeJob.status === 'RUNNING') && (
        <div className="bg-forest text-white rounded-card p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 animate-spin text-lime shrink-0" />
              <span className="font-heading font-bold text-xs sm:text-sm truncate">
                {activeJob.current_stage || 'Generating missing tier papers...'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="pill pill-lime text-[10px]">
                {jobPct}% ({doneUnits}/{totalUnits})
              </span>
              {onCancelQuickGen && (
                <button
                  type="button"
                  disabled={isCancellingQuickGen}
                  onClick={onCancelQuickGen}
                  className="px-2.5 py-1 rounded-pill border border-white/25 bg-white/15 text-white hover:bg-ember hover:border-ember text-[11px] font-heading font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <X className="w-3 h-3" />
                  <span>{isCancellingQuickGen ? 'Stopping...' : 'Cancel'}</span>
                </button>
              )}
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-lime transition-all duration-300"
              style={{ width: `${jobPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-white/75">
            <span>
              {activeJob.current_page_range ||
                (coverage.has_cached_pdf_text ? 'Using scanned PDF (0 re-scans)' : 'Question Bank')}
            </span>
            <span>{quickTimingDisplay}</span>
          </div>
        </div>
      )}

      {activeJob && activeJob.status === 'FAILED' && (
        <div className="rounded-card border border-ember/30 bg-ember/10 text-ember p-3.5 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{activeJob.error_message || 'Missing-tier generation failed.'}</span>
        </div>
      )}

      {/* Missing Tiers List */}
      <div className="space-y-2.5">
        {coverage.missing_tiers.map((m) => {
          const hasDrafts = m.draft_versions_count > 0;
          const isChecked = Boolean(selectedMissingTiers[m.tier]);
          const varCount = missingVariantCounts[m.tier] ?? m.recommended_variant_count;

          return (
            <div
              key={m.tier}
              className="rounded-card border border-border bg-bg p-3.5 space-y-2.5"
            >
              <div
                className={`flex ${
                  compact
                    ? 'flex-col gap-2.5'
                    : 'flex-col sm:flex-row sm:items-center justify-between gap-3'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {!hasDrafts && (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isRunningJob}
                      onChange={() => onToggleMissingTier(m.tier)}
                      className="w-4 h-4 mt-1 rounded border-border accent-forest cursor-pointer shrink-0"
                    />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ProficiencyBadge tier={m.tier} label={m.label} showOrder compact />
                      <span className="pill pill-ember text-[10px]">
                        {m.unassigned_students} Uncovered Student
                        {m.unassigned_students === 1 ? '' : 's'}
                      </span>
                    </div>
                    {m.student_preview.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink/60">
                        <span className="truncate">
                          Students:{' '}
                          {m.student_preview
                            .map((s) =>
                              s.first_name || s.last_name
                                ? `${s.first_name} ${s.last_name}`.trim()
                                : s.username
                            )
                            .join(', ')}
                          {m.unassigned_students > m.student_preview.length
                            ? ` +${m.unassigned_students - m.student_preview.length} more`
                            : ''}
                        </span>
                        {(m.students?.length || m.student_preview.length) > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleMissingExpanded(m.tier)}
                            className="inline-flex items-center gap-1 text-[11px] font-heading font-semibold text-ember hover:underline cursor-pointer shrink-0"
                          >
                            {expandedMissing[m.tier] ? (
                              <>
                                <span>Hide all</span>
                                <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                <span>View all {m.students?.length || m.student_preview.length}</span>
                                <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {hasDrafts ? (
                  <button
                    type="button"
                    disabled={isFinalizingDraftTier === m.tier}
                    onClick={() => onFinalizeDraftTier(m.tier)}
                    className="px-3.5 py-2 rounded-pill bg-forest text-white font-heading font-semibold text-xs hover:bg-forest/90 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 min-h-[38px]"
                  >
                    {isFinalizingDraftTier === m.tier ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-lime" />
                    )}
                    <span>
                      Finalize {m.draft_versions_count} Existing Draft
                      {m.draft_versions_count === 1 ? '' : 's'}
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-7 sm:pl-0">
                    <span className="text-[11px] font-heading font-semibold text-ink/70">
                      Sets to create:
                    </span>
                    <div className="inline-flex items-center border border-border rounded-pill bg-surface overflow-hidden">
                      <button
                        type="button"
                        disabled={isRunningJob || !isChecked || varCount <= 1}
                        onClick={() => onChangeVariantCount(m.tier, varCount - 1)}
                        className="px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-muted disabled:opacity-35 cursor-pointer min-h-[32px]"
                      >
                        -
                      </button>
                      <span className="px-2.5 text-xs font-mono font-bold text-ink min-w-[36px] text-center">
                        {varCount}
                      </span>
                      <button
                        type="button"
                        disabled={isRunningJob || !isChecked || varCount >= 30}
                        onClick={() => onChangeVariantCount(m.tier, varCount + 1)}
                        className="px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-muted disabled:opacity-35 cursor-pointer min-h-[32px]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {expandedMissing[m.tier] && (
                <TierStudentList students={m.students || m.student_preview} />
              )}
            </div>
          );
        })}
      </div>

      {generatableSelectedCount > 0 && coverage.can_quick_generate && (
        <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-[11px] font-mono text-ink/60">
            Difficulty calibrates automatically between existing tiers (1..10).
          </span>
          <button
            type="button"
            disabled={isRunningJob}
            onClick={onQuickGenerate}
            className="px-4 py-2.5 rounded-pill bg-ember text-white font-heading font-semibold text-xs hover:bg-ember/90 transition-colors shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 min-h-[42px]"
          >
            {isRunningJob ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-lime" />
            )}
            <span>
              {isRunningJob
                ? 'Generating Missing Tiers...'
                : `Quick-Generate ${generatableSelectedCount} Missing Tier${
                    generatableSelectedCount === 1 ? '' : 's'
                  }`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

interface TieredDispatchResultBannerProps {
  paperId: number;
  result: TieredDeliveryDispatchResponse;
  exportingKey: string | null;
  onExportDocx: (versionId: number, target: 'paper' | 'answer-key') => void;
  isExportingZip?: boolean;
  onDownloadBatchZip?: (includeKeys: boolean) => void;
}

export const TieredDispatchResultBanner: React.FC<TieredDispatchResultBannerProps> = ({
  paperId,
  result,
  exportingKey,
  onExportDocx,
  isExportingZip = false,
  onDownloadBatchZip,
}) => {
  const toast = useToast();
  const [includeKeysInZip, setIncludeKeysInZip] = React.useState(true);
  const [packFormat, setPackFormat] = React.useState<'pdf' | 'docx'>('pdf');
  const [linesPerMark, setLinesPerMark] = React.useState<number>(2);
  const [exportingPdfKey, setExportingPdfKey] = React.useState<string | null>(null);
  const { exportJob, isExporting: isAsyncExporting, startPackExport, cancelPackExport } =
    usePackExportJob(paperId);

  const busyZip = isExportingZip || isAsyncExporting;

  const handleTriggerSinglePdf = async (versionId: number, target: 'paper' | 'answer-key') => {
    const k = `${versionId}-${target}`;
    if (exportingPdfKey !== null) return;
    setExportingPdfKey(k);
    try {
      await papersApi.exportVersionPdf(paperId, versionId, { target, linesPerMark });
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to generate PDF.');
    } finally {
      setExportingPdfKey(null);
    }
  };

  const handleTriggerBatchZip = async () => {
    if (busyZip) return;
    if (result.batch_id) {
      await startPackExport({
        format: packFormat,
        batchId: result.batch_id,
        includeKeys: includeKeysInZip,
        linesPerMark,
      });
    } else if (onDownloadBatchZip) {
      onDownloadBatchZip(includeKeysInZip);
    }
  };
  return (
    <div className="bg-forest text-white rounded-card p-5 sm:p-7 shadow-float space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="pill pill-lime text-[10px] font-bold uppercase tracking-wider">
          Batch #{result.batch_id.slice(0, 8)} • {result.deliveries_count} Set
          {result.deliveries_count === 1 ? '' : 's'} Dispatched
        </span>
        <span className="text-xs font-mono text-white/80">
          {result.mode === 'ONLINE'
            ? `${result.assigned_students_total} Students Assigned`
            : 'Print & Word Ready'}
        </span>
      </div>

      <div className="space-y-1">
        <h2 className="font-heading font-bold text-xl sm:text-2xl text-white">
          {result.mode === 'ONLINE'
            ? 'Tier-Locked Online Assignment Deployed'
            : 'Customizable Tier Print Pack Ready'}
        </h2>
        <p className="text-xs sm:text-sm text-white/80">
          {result.mode === 'ONLINE'
            ? 'Students were randomly paired with paraphrased variants strictly matching their exact learning tier.'
            : 'Selected tier variants have been registered for printing. Export Word papers or open clean print views below.'}
        </p>
      </div>

      {result.remaining_unmatched_students_count > 0 && (
        <div className="rounded-card bg-white/10 border border-white/20 p-3 text-xs text-white/90">
          <strong>{result.remaining_unmatched_students_count}</strong> remaining student(s) in{' '}
          {result.remaining_unmatched_tiers
            .map((t) => `#${t.tier} ${t.label} (${t.student_count})`)
            .join(', ')}{' '}
          still need matching sets — you can quick-generate those tiers below anytime without duplicating already-assigned students.
        </div>
      )}

      {result.mode === 'PRINT' && onDownloadBatchZip && (
        <div className="space-y-2.5">
          <div className="rounded-card bg-white/10 border border-white/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center border border-white/25 rounded-pill overflow-hidden bg-white/10">
                {(['pdf', 'docx'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setPackFormat(fmt)}
                    className={`px-2.5 py-1 text-[11px] font-heading font-bold uppercase cursor-pointer transition-colors ${
                      packFormat === fmt
                        ? 'bg-lime text-ink'
                        : 'text-white/80 hover:bg-white/10'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeKeysInZip}
                  onChange={(e) => setIncludeKeysInZip(e.target.checked)}
                  className="accent-lime"
                />
                <span>Include Answer Keys</span>
              </label>
              <AnswerLinesSelector
                value={linesPerMark}
                onChange={setLinesPerMark}
                variant="dark"
              />
            </div>
            <button
              type="button"
              disabled={busyZip}
              onClick={() => void handleTriggerBatchZip()}
              className="px-4 py-2 rounded-pill bg-lime text-ink font-heading font-bold text-xs hover:bg-lime/90 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 shrink-0"
            >
              {busyZip ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>
                {busyZip
                  ? 'Bundling ZIP...'
                  : `Download Full ${packFormat.toUpperCase()} Print Pack (.zip)`}
              </span>
            </button>
          </div>
          <ExportPackProgressBanner
            job={exportJob}
            isExporting={isAsyncExporting}
            onCancel={() => void cancelPackExport()}
            variant="dark"
          />
        </div>
      )}

      {/* ONLINE: Single unified Results Roster CTA; PRINT: per-set export cards */}
      {result.mode === 'ONLINE' ? (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono text-white/75">
            {result.deliveries_count} set{result.deliveries_count === 1 ? '' : 's'} grouped under one unified results roster.
          </div>
          <Link
            to={
              result.batch_id
                ? `/deliveries/batch/${result.batch_id}/results`
                : `/deliveries/${result.deliveries[0]?.id}/results`
            }
            className="px-5 py-2.5 rounded-pill bg-ember text-white text-xs sm:text-sm font-heading font-semibold hover:bg-ember/90 transition-colors shadow-sm inline-flex items-center gap-1.5"
          >
            <span>Open Results Roster →</span>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          {result.deliveries.map((d) => (
            <div
              key={d.id}
              className="rounded-card bg-white/10 border border-white/15 p-3 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-heading font-bold text-sm text-white">
                    {formatFriendlyVersionName(d).displayName}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Link
                  to={`/papers/${paperId}/versions/${d.paper_version}/print`}
                  className="px-2.5 py-1 rounded-pill bg-lime text-ink text-[11px] font-heading font-semibold hover:bg-lime/90 inline-flex items-center gap-1"
                >
                  <Printer className="w-3 h-3" />
                  <span>Print</span>
                </Link>
                <button
                  type="button"
                  disabled={exportingPdfKey !== null}
                  onClick={() => void handleTriggerSinglePdf(d.paper_version, 'paper')}
                  className="px-2.5 py-1 rounded-pill bg-surface text-ink text-[11px] font-heading font-semibold hover:bg-bg inline-flex items-center gap-1 cursor-pointer disabled:opacity-55"
                >
                  <FileDown className="w-3 h-3 text-forest" />
                  <span>Paper .pdf</span>
                </button>
                <button
                  type="button"
                  disabled={exportingPdfKey !== null}
                  onClick={() => void handleTriggerSinglePdf(d.paper_version, 'answer-key')}
                  className="px-2.5 py-1 rounded-pill bg-white/15 text-white text-[11px] font-heading font-semibold hover:bg-white/25 inline-flex items-center gap-1 cursor-pointer disabled:opacity-55"
                >
                  <Download className="w-3 h-3" />
                  <span>Key .pdf</span>
                </button>
                <button
                  type="button"
                  disabled={exportingKey === `${d.paper_version}-paper`}
                  onClick={() => onExportDocx(d.paper_version, 'paper')}
                  className="px-2.5 py-1 rounded-pill bg-white/10 text-white/90 text-[11px] font-heading font-semibold hover:bg-white/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-55"
                >
                  <FileText className="w-3 h-3" />
                  <span>.docx</span>
                </button>
                <button
                  type="button"
                  disabled={exportingKey === `${d.paper_version}-answer-key`}
                  onClick={() => onExportDocx(d.paper_version, 'answer-key')}
                  className="px-2.5 py-1 rounded-pill bg-white/10 text-white/90 text-[11px] font-heading font-semibold hover:bg-white/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-55"
                >
                  <Download className="w-3 h-3" />
                  <span>Key .docx</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

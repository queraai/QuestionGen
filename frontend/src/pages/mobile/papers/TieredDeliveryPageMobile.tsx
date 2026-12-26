import React from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { GraduationCap, Layers, Loader2, Printer, RefreshCw, Search, Send, Users } from 'lucide-react';
import { CustomSelect } from '../../../components/ui/custom-select';
import { ScheduleDateTimePicker } from '../../../components/ui/ScheduleDateTimePicker';
import { SkeletonPaperDetail } from '../../../components/ui/skeleton';
import { ProficiencyBadge } from '../../../components/users/ProficiencyBadge';
import { useTieredDeliveryController } from '../../../hooks/useTieredDeliveryController';
import { PaperWorkflowNavMobile } from './components/PaperWorkflowNavMobile';
import {
  MatchedTiersCard,
  MissingTiersGapCard,
  TieredDispatchResultBanner,
} from '../../papers/components/TierCoveragePanels';

export const TieredDeliveryPageMobile: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const preselectedClassId = Number(
    searchParams.get('class_id') || searchParams.get('class_section_id')
  );
  const paperId = Number(id);

  const initialMode = searchParams.get('mode')?.toUpperCase() === 'PRINT' ? 'PRINT' : 'ONLINE';
  const ctrl = useTieredDeliveryController(paperId, preselectedClassId || undefined, initialMode);

  if (ctrl.isLoadingInitial) {
    return <SkeletonPaperDetail />;
  }

  return (
    <div className="space-y-4 pb-10">
      <PaperWorkflowNavMobile
        currentStep="deliver"
        paperId={paperId}
        paperTitle={ctrl.paper?.title}
      />

      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-pill bg-surface border border-border text-[11px] font-semibold text-forest">
            <Layers className="w-3 h-3" />
            <span>Tier-Matched Assignment</span>
          </div>
          <h1 className="font-heading font-bold text-xl text-ink tracking-tight">
            Assign or Print by Tier
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={ctrl.isLoadingCoverage}
            onClick={() => ctrl.refreshCoverage()}
            aria-label="Refresh tier coverage"
            className="px-2.5 py-1.5 rounded-pill border border-border bg-surface text-xs font-heading font-semibold text-ink/75 hover:border-forest inline-flex items-center gap-1 min-h-[36px] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ctrl.isLoadingCoverage ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            to={`/papers/${paperId}`}
            className="px-3 py-1.5 rounded-pill border border-border bg-surface text-xs font-heading font-semibold text-ink/75 min-h-[36px] inline-flex items-center"
          >
            ← Back
          </Link>
        </div>
      </div>

      {ctrl.dispatchResult && (
        <TieredDispatchResultBanner
          paperId={paperId}
          result={ctrl.dispatchResult}
          exportingKey={ctrl.exportingKey}
          onExportDocx={ctrl.handleExportSetDocx}
          isExportingZip={ctrl.isExportingZip}
          onDownloadBatchZip={ctrl.handleDownloadBatchZip}
        />
      )}

      {/* Mode Switcher */}
      <div className="bg-surface border border-border rounded-card p-3.5 shadow-card grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => ctrl.setMode('ONLINE')}
          className={`py-3 px-3 rounded-card border text-center cursor-pointer transition-all min-h-[48px] ${
            ctrl.mode === 'ONLINE'
              ? 'border-forest bg-bg font-bold text-forest ring-1 ring-forest/25'
              : 'border-border bg-surface text-ink/75'
          }`}
        >
          <span className="text-xs font-heading inline-flex items-center gap-1.5">
            <Send className="w-3.5 h-3.5" />
            <span>Online Exam</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => ctrl.setMode('PRINT')}
          className={`py-3 px-3 rounded-card border text-center cursor-pointer transition-all min-h-[48px] ${
            ctrl.mode === 'PRINT'
              ? 'border-forest bg-bg font-bold text-forest ring-1 ring-forest/25'
              : 'border-border bg-surface text-ink/75'
          }`}
        >
          <span className="text-xs font-heading inline-flex items-center gap-1.5">
            <Printer className="w-3.5 h-3.5" />
            <span>Print Pack</span>
          </span>
        </button>
      </div>

      {/* Target Class / Students */}
      <div className="bg-surface border border-border rounded-card p-4 shadow-card space-y-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => ctrl.setAssignmentType('class')}
            className={`flex-1 py-2.5 px-3 rounded-pill border text-xs font-heading font-semibold inline-flex items-center justify-center gap-1.5 min-h-[44px] cursor-pointer ${
              ctrl.assignmentType === 'class'
                ? 'bg-forest text-white border-forest'
                : 'bg-bg text-ink/75 border-border'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Class</span>
          </button>
          <button
            type="button"
            onClick={() => ctrl.setAssignmentType('individual')}
            className={`flex-1 py-2.5 px-3 rounded-pill border text-xs font-heading font-semibold inline-flex items-center justify-center gap-1.5 min-h-[44px] cursor-pointer ${
              ctrl.assignmentType === 'individual'
                ? 'bg-forest text-white border-forest'
                : 'bg-bg text-ink/75 border-border'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Students</span>
          </button>
        </div>

        {ctrl.assignmentType === 'class' ? (
          <CustomSelect
            value={ctrl.selectedClassId ? String(ctrl.selectedClassId) : ''}
            onChange={(val) => ctrl.setSelectedClassId(val ? Number(val) : '')}
            options={ctrl.classes.map((c) => ({
              value: String(c.id),
              label: c.name,
            }))}
            placeholder="Select class section..."
          />
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ctrl.studentSearch}
                onChange={(e) => ctrl.setStudentSearch(e.target.value)}
                placeholder="Search students..."
                className="w-full pl-8 pr-3 py-2 rounded-card border border-border bg-bg text-xs text-ink min-h-[42px]"
              />
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-border/50 border border-border rounded-card bg-bg">
              {ctrl.filteredRosterStudents.map((st) => {
                const checked = ctrl.selectedStudentIds.includes(st.id);
                return (
                  <label
                    key={st.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => ctrl.toggleStudentSelection(st.id)}
                        className="accent-forest"
                      />
                      <span className="truncate font-medium text-ink">
                        {st.first_name || st.last_name
                          ? `${st.first_name} ${st.last_name}`.trim()
                          : st.username}
                      </span>
                    </span>
                    <ProficiencyBadge
                      tier={st.proficiency_tier || 1}
                      label={st.proficiency_label}
                      showOrder
                      compact
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {ctrl.coverage && (
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-card bg-bg border border-border p-2 text-center">
              <div className="text-[10px] font-mono text-ink/55">Ready</div>
              <div className="font-heading font-bold text-base text-forest">
                {ctrl.coverage.summary.unassigned_matched_count}
              </div>
            </div>
            <div className="rounded-card bg-bg border border-border p-2 text-center">
              <div className="text-[10px] font-mono text-ink/55">Missing</div>
              <div className="font-heading font-bold text-base text-ember">
                {ctrl.coverage.summary.missing_unassigned_count}
              </div>
            </div>
            <div className="rounded-card bg-bg border border-border p-2 text-center">
              <div className="text-[10px] font-mono text-ink/55">Assigned</div>
              <div className="font-heading font-bold text-base text-ink/75">
                {ctrl.coverage.summary.already_assigned_count}
              </div>
            </div>
          </div>
        )}

        {/* Schedule inputs */}
        <div className="grid grid-cols-1 gap-2.5 pt-1">
          <div>
            <label className="text-[10px] font-mono uppercase text-ink/60 block mb-1">
              Available From (Optional)
            </label>
            <ScheduleDateTimePicker
              value={ctrl.availableFrom}
              onChange={ctrl.setAvailableFrom}
              placeholder="Available immediately..."
            />
          </div>
          <div>
            <label className="text-[10px] font-mono uppercase text-ink/60 block mb-1">
              Available Until (Optional)
            </label>
            <ScheduleDateTimePicker
              value={ctrl.availableUntil}
              onChange={ctrl.setAvailableUntil}
              minDateTime={ctrl.availableFrom}
              placeholder="No deadline..."
            />
          </div>
        </div>
      </div>

      {/* Coverage Panels (Compact Mobile Layout) */}
      {ctrl.coverage && (
        <>
          <MatchedTiersCard
            mode={ctrl.mode}
            coverage={ctrl.coverage}
            includedMatchedTiers={ctrl.includedMatchedTiers}
            tierSetCaps={ctrl.tierSetCaps}
            includeAlreadyAssigned={ctrl.includeAlreadyAssigned}
            onToggleTier={ctrl.toggleTierIncluded}
            onChangeSetCap={ctrl.updateTierSetCap}
            excludedStudentIds={ctrl.excludedStudentIds}
            onToggleExcludedStudent={ctrl.toggleExcludedStudent}
            onSetBulkExcludedStudents={ctrl.setBulkExcludedStudents}
            compact
          />
          <MissingTiersGapCard
            coverage={ctrl.coverage}
            selectedMissingTiers={ctrl.selectedMissingTiers}
            missingVariantCounts={ctrl.missingVariantCounts}
            isStartingQuickGen={ctrl.isStartingQuickGen}
            activeJob={ctrl.activeJob}
            isFinalizingDraftTier={ctrl.isFinalizingDraftTier}
            onToggleMissingTier={ctrl.toggleMissingTier}
            onChangeVariantCount={ctrl.updateMissingVariantCount}
            onQuickGenerate={ctrl.handleQuickGenerateMissingTiers}
            onCancelQuickGen={ctrl.cancelQuickGen}
            isCancellingQuickGen={ctrl.isCancelling}
            onFinalizeDraftTier={ctrl.handleFinalizeDraftTier}
            compact
          />
        </>
      )}

      {/* Re-include already-assigned students toggle (Online mode) */}
      {ctrl.mode === 'ONLINE' &&
        ctrl.coverage &&
        ctrl.coverage.summary.already_assigned_count > 0 && (
          <label className="flex items-center gap-2.5 p-3 rounded-card bg-surface border border-border text-xs text-ink/80 cursor-pointer shadow-2xs">
            <input
              type="checkbox"
              checked={ctrl.includeAlreadyAssigned}
              onChange={(e) => ctrl.setIncludeAlreadyAssigned(e.target.checked)}
              className="accent-forest w-4 h-4 shrink-0"
            />
            <span>
              Re-include {ctrl.coverage.summary.already_assigned_count} student(s) already assigned this paper
            </span>
          </label>
        )}

      {/* Primary CTA */}
      <button
        type="button"
        disabled={ctrl.isDispatching || ctrl.isLoadingCoverage || !ctrl.coverage}
        onClick={ctrl.handleDispatchTiered}
        className="w-full py-3.5 px-5 rounded-pill bg-ember text-white font-heading font-semibold text-sm hover:bg-ember/90 shadow-float inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 min-h-[48px]"
      >
        {ctrl.isDispatching ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : ctrl.mode === 'ONLINE' ? (
          <Send className="w-4 h-4" />
        ) : (
          <Printer className="w-4 h-4" />
        )}
        <span>
          {ctrl.isDispatching
            ? 'Dispatching...'
            : ctrl.mode === 'ONLINE'
              ? 'Assign Matched Students by Tier →'
              : 'Prepare Print Pack →'}
        </span>
      </button>
    </div>
  );
};

import React from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { GraduationCap, Layers, Loader2, Printer, RefreshCw, Search, Send, Users } from 'lucide-react';
import { CustomSelect } from '../../../components/ui/custom-select';
import { ScheduleDateTimePicker } from '../../../components/ui/ScheduleDateTimePicker';
import { SkeletonPaperDetail } from '../../../components/ui/skeleton';
import { ProficiencyBadge } from '../../../components/users/ProficiencyBadge';
import { useTieredDeliveryController } from '../../../hooks/useTieredDeliveryController';
import { PaperWorkflowNavTablet } from './components/PaperWorkflowNavTablet';
import {
  MatchedTiersCard,
  MissingTiersGapCard,
  TieredDispatchResultBanner,
} from '../../papers/components/TierCoveragePanels';

export const TieredDeliveryPageTablet: React.FC = () => {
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
    <div className="space-y-6 pb-8">
      <PaperWorkflowNavTablet
        currentStep="deliver"
        paperId={paperId}
        paperTitle={ctrl.paper?.title}
        preferTieredDelivery
      />

      <div className="flex items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-pill bg-surface border border-border text-xs font-semibold text-forest">
            <Layers className="w-3.5 h-3.5 text-forest" />
            <span>Smart Tier-Matched Assignment</span>
          </div>
          <h1 className="font-heading font-bold text-2xl sm:text-3xl text-ink tracking-tight">
            Tiered Delivery &amp; Print Pack
          </h1>
          <p className="font-body text-ink/70 text-xs sm:text-sm max-w-xl">
            Assign finalized sets randomly within each student&apos;s exact learning tier, or build customizable print sets.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={ctrl.isLoadingCoverage}
            onClick={() => ctrl.refreshCoverage()}
            className="px-3.5 py-2 rounded-pill border border-border bg-surface text-xs font-heading font-semibold text-ink/75 hover:border-forest inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 min-h-[40px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ctrl.isLoadingCoverage ? 'animate-spin' : ''}`} />
            <span>Refresh Coverage</span>
          </button>
          <Link
            to={`/papers/${paperId}`}
            className="text-xs font-heading font-semibold text-ink/75 hover:text-ink px-4 py-2 rounded-pill border border-border bg-surface hover:bg-surface-muted transition-colors min-h-[40px] inline-flex items-center"
          >
            ← Paper Blueprint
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

      {/* Tablet 2-Column Bento Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Mode + Schedule Bento Card */}
        <div className="bg-surface border border-border rounded-card p-5 shadow-card space-y-4">
          <h2 className="font-heading font-bold text-base text-ink border-b border-border/70 pb-2.5">
            1. Delivery Mode &amp; Schedule
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => ctrl.setMode('ONLINE')}
              className={`p-3.5 rounded-card border text-left transition-all cursor-pointer min-h-[76px] ${
                ctrl.mode === 'ONLINE'
                  ? 'border-forest bg-bg ring-2 ring-forest/20'
                  : 'border-border bg-surface hover:bg-surface-muted'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <Send className="w-4 h-4 text-forest" />
                {ctrl.mode === 'ONLINE' && <span className="pill pill-forest text-[10px]">Active</span>}
              </div>
              <div className="font-heading font-bold text-sm text-ink">Online Exam</div>
              <div className="text-[11px] text-ink/60">Auto tier-locked shuffle</div>
            </button>

            <button
              type="button"
              onClick={() => ctrl.setMode('PRINT')}
              className={`p-3.5 rounded-card border text-left transition-all cursor-pointer min-h-[76px] ${
                ctrl.mode === 'PRINT'
                  ? 'border-forest bg-bg ring-2 ring-forest/20'
                  : 'border-border bg-surface hover:bg-surface-muted'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <Printer className="w-4 h-4 text-forest" />
                {ctrl.mode === 'PRINT' && <span className="pill pill-forest text-[10px]">Active</span>}
              </div>
              <div className="font-heading font-bold text-sm text-ink">Print Pack</div>
              <div className="text-[11px] text-ink/60">Custom sets per tier</div>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="text-[10px] font-mono uppercase text-ink/60 block mb-1">
                Available From
              </label>
              <ScheduleDateTimePicker
                value={ctrl.availableFrom}
                onChange={ctrl.setAvailableFrom}
                placeholder="Available immediately..."
              />
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase text-ink/60 block mb-1">
                Available Until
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

        {/* Classroom Target + Dispatch CTA Card */}
        <div className="bg-surface border border-border rounded-card p-5 shadow-card space-y-4">
          <h2 className="font-heading font-bold text-base text-ink border-b border-border/70 pb-2.5">
            2. Target Class or Candidates
          </h2>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ctrl.setAssignmentType('class')}
              className={`flex-1 py-2 px-3 rounded-pill border text-xs font-heading font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer min-h-[42px] ${
                ctrl.assignmentType === 'class'
                  ? 'bg-forest text-white border-forest'
                  : 'bg-bg text-ink/75 border-border'
              }`}
            >
              <GraduationCap className="w-4 h-4" />
              <span>Whole Class</span>
            </button>
            <button
              type="button"
              onClick={() => ctrl.setAssignmentType('individual')}
              className={`flex-1 py-2 px-3 rounded-pill border text-xs font-heading font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer min-h-[42px] ${
                ctrl.assignmentType === 'individual'
                  ? 'bg-forest text-white border-forest'
                  : 'bg-bg text-ink/75 border-border'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Pick Students</span>
            </button>
          </div>

          {ctrl.assignmentType === 'class' ? (
            <div className="space-y-2.5">
              <CustomSelect
                value={ctrl.selectedClassId ? String(ctrl.selectedClassId) : ''}
                onChange={(val) => ctrl.setSelectedClassId(val ? Number(val) : '')}
                options={ctrl.classes.map((c) => ({
                  value: String(c.id),
                  label: c.name,
                }))}
                placeholder="Select class section..."
              />

              {ctrl.coverage && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="rounded-card bg-bg border border-border p-2.5 text-center">
                    <div className="text-[10px] font-mono text-ink/55">Matched</div>
                    <div className="font-heading font-bold text-base text-forest">
                      {ctrl.coverage.summary.unassigned_matched_count}
                    </div>
                  </div>
                  <div className="rounded-card bg-bg border border-border p-2.5 text-center">
                    <div className="text-[10px] font-mono text-ink/55">Remaining</div>
                    <div className="font-heading font-bold text-base text-ember">
                      {ctrl.coverage.summary.missing_unassigned_count}
                    </div>
                  </div>
                  <div className="rounded-card bg-bg border border-border p-2.5 text-center">
                    <div className="text-[10px] font-mono text-ink/55">Assigned</div>
                    <div className="font-heading font-bold text-base text-ink/75">
                      {ctrl.coverage.summary.already_assigned_count}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={ctrl.studentSearch}
                  onChange={(e) => ctrl.setStudentSearch(e.target.value)}
                  placeholder="Search students..."
                  className="w-full pl-8 pr-3 py-2 rounded-card border border-border bg-bg text-xs text-ink"
                />
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-border/50 border border-border rounded-card bg-bg">
                {ctrl.filteredRosterStudents.map((st) => {
                  const checked = ctrl.selectedStudentIds.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-surface"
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

          {ctrl.mode === 'ONLINE' &&
            ctrl.coverage &&
            ctrl.coverage.summary.already_assigned_count > 0 && (
              <label className="flex items-center gap-2 text-xs text-ink/75 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ctrl.includeAlreadyAssigned}
                  onChange={(e) => ctrl.setIncludeAlreadyAssigned(e.target.checked)}
                  className="accent-forest"
                />
                <span>Include {ctrl.coverage.summary.already_assigned_count} already-assigned student(s)</span>
              </label>
            )}

          <button
            type="button"
            disabled={ctrl.isDispatching || ctrl.isLoadingCoverage || !ctrl.coverage}
            onClick={ctrl.handleDispatchTiered}
            className="w-full py-3 px-5 rounded-pill bg-ember text-white font-heading font-semibold text-xs sm:text-sm hover:bg-ember/90 transition-colors shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 min-h-[46px]"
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
                  : 'Create Customizable Print Pack →'}
            </span>
          </button>
        </div>
      </div>

      {/* Coverage Matrix & Missing Tiers Gap Panel */}
      {ctrl.coverage && (
        <div className="space-y-5">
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
          />
        </div>
      )}
    </div>
  );
};

import React from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { GraduationCap, Layers, Loader2, Printer, RefreshCw, Search, Send, Users } from 'lucide-react';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useTieredDeliveryController } from '../../hooks/useTieredDeliveryController';
import { CustomSelect } from '../../components/ui/custom-select';
import { ScheduleDateTimePicker } from '../../components/ui/ScheduleDateTimePicker';
import { SkeletonPaperDetail } from '../../components/ui/skeleton';
import { ProficiencyBadge } from '../../components/users/ProficiencyBadge';
import { PaperWorkflowNav } from './components/PaperWorkflowNav';
import {
  MatchedTiersCard,
  MissingTiersGapCard,
  TieredDispatchResultBanner,
} from './components/TierCoveragePanels';
import { TieredDeliveryPageTablet } from '../tablet/papers/TieredDeliveryPageTablet';
import { TieredDeliveryPageMobile } from '../mobile/papers/TieredDeliveryPageMobile';

const TieredDeliveryPageDesktop: React.FC = () => {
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
    <div className="space-y-8">
      <PaperWorkflowNav
        currentStep="deliver"
        paperId={paperId}
        paperTitle={ctrl.paper?.title}
      />

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-pill bg-surface border border-border text-xs font-semibold text-forest">
            <Layers className="w-3.5 h-3.5 text-forest" />
            <span>Stage 05 • Smart Tier-Matched Assignment</span>
          </div>
          <h1 className="font-heading font-bold text-3xl sm:text-4xl text-ink tracking-tight">
            Assign or Print by Learning Tier
          </h1>
          <p className="font-body text-ink/70 text-sm max-w-2xl leading-relaxed">
            Automatically match each student to randomized paraphrased sets built for their exact tier, detect missing tiers without blocking, and quick-generate remaining sets in seconds.
          </p>
        </div>

        <Link
          to={`/papers/${paperId}`}
          className="text-xs font-heading font-semibold text-ink/70 hover:text-ink px-4 py-2 rounded-pill border border-border bg-surface hover:bg-surface-muted transition-colors self-start md:self-auto"
        >
          ← Paper Blueprint
        </Link>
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

      {/* Desktop 12-Col Asymmetric Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left 7 Cols: Audience, Mode, Coverage & Missing-Tier Catch-up */}
        <div className="lg:col-span-7 space-y-6 min-w-0">
          {/* Step 1: Delivery Mode + Class / Student Audience */}
          <div className="bg-surface border border-border rounded-card p-6 shadow-card space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-3">
              <h2 className="font-heading font-bold text-lg text-ink">
                1. Mode &amp; Target Classroom Division
              </h2>
              <button
                type="button"
                disabled={ctrl.isLoadingCoverage}
                onClick={() => ctrl.refreshCoverage()}
                className="px-3 py-1 rounded-pill border border-border bg-bg text-xs font-heading font-semibold text-ink/75 hover:border-forest inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${ctrl.isLoadingCoverage ? 'animate-spin' : ''}`}
                />
                <span>Refresh Coverage</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => ctrl.setMode('ONLINE')}
                className={`p-4 rounded-card border text-left transition-all cursor-pointer ${
                  ctrl.mode === 'ONLINE'
                    ? 'border-forest bg-bg ring-2 ring-forest/20'
                    : 'border-border bg-surface hover:bg-surface-muted'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <Send className="w-4 h-4 text-forest" />
                  {ctrl.mode === 'ONLINE' && <span className="pill pill-forest text-[10px]">Selected</span>}
                </div>
                <div className="font-heading font-bold text-sm text-ink">Online Exam Delivery</div>
                <div className="text-xs text-ink/60 mt-0.5">
                  Shuffles and assigns paraphrased sets per tier automatically
                </div>
              </button>

              <button
                type="button"
                onClick={() => ctrl.setMode('PRINT')}
                className={`p-4 rounded-card border text-left transition-all cursor-pointer ${
                  ctrl.mode === 'PRINT'
                    ? 'border-forest bg-bg ring-2 ring-forest/20'
                    : 'border-border bg-surface hover:bg-surface-muted'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <Printer className="w-4 h-4 text-forest" />
                  {ctrl.mode === 'PRINT' && <span className="pill pill-forest text-[10px]">Selected</span>}
                </div>
                <div className="font-heading font-bold text-sm text-ink">Customizable Print Pack</div>
                <div className="text-xs text-ink/60 mt-0.5">
                  Select how many paraphrased sets per tier to print or export
                </div>
              </button>
            </div>

            {/* Scope Toggle */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => ctrl.setAssignmentType('class')}
                  className={`px-4 py-2 rounded-pill border text-xs font-heading font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    ctrl.assignmentType === 'class'
                      ? 'bg-forest text-white border-forest'
                      : 'bg-bg text-ink/75 border-border hover:border-forest'
                  }`}
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>Target Class Division</span>
                </button>
                <button
                  type="button"
                  onClick={() => ctrl.setAssignmentType('individual')}
                  className={`px-4 py-2 rounded-pill border text-xs font-heading font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    ctrl.assignmentType === 'individual'
                      ? 'bg-forest text-white border-forest'
                      : 'bg-bg text-ink/75 border-border hover:border-forest'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span>Select Individual Students</span>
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
                  placeholder="Choose a class division..."
                />
              ) : (
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={ctrl.studentSearch}
                      onChange={(e) => ctrl.setStudentSearch(e.target.value)}
                      placeholder="Filter students by name, username, or email..."
                      className="w-full pl-9 pr-3 py-2 rounded-card border border-border bg-bg text-xs text-ink"
                    />
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-border/50 border border-border rounded-card bg-bg">
                    {ctrl.filteredRosterStudents.map((st) => {
                      const checked = ctrl.selectedStudentIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs cursor-pointer hover:bg-surface"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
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
            </div>
          </div>

          {/* Step 2: Matched Tiers */}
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
              />

              {/* Step 3: Missing Tiers Gap Detection + Quick-Generate */}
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
            </>
          )}
        </div>

        {/* Right 5 Cols: Live Coverage Summary, Availability Window & Dispatch Action */}
        <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-6 min-w-0">
          <div className="bg-surface border border-border rounded-card p-6 shadow-card space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-3">
              <h2 className="font-heading font-bold text-lg text-ink">
                Dispatch Summary
              </h2>
              <span className="pill pill-grape text-[10px]">
                {ctrl.mode === 'ONLINE' ? 'Tier-Locked' : 'Print Sets'}
              </span>
            </div>

            {ctrl.coverage && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-card bg-bg border border-border p-3.5">
                  <div className="text-[10px] font-mono uppercase text-ink/55">
                    Matched Ready
                  </div>
                  <div className="font-heading font-bold text-2xl text-forest mt-0.5">
                    {ctrl.coverage.summary.unassigned_matched_count}
                  </div>
                  <div className="text-[11px] text-ink/60">students ready now</div>
                </div>

                <div className="rounded-card bg-bg border border-border p-3.5">
                  <div className="text-[10px] font-mono uppercase text-ink/55">
                    Uncovered Gap
                  </div>
                  <div className="font-heading font-bold text-2xl text-ember mt-0.5">
                    {ctrl.coverage.summary.missing_unassigned_count}
                  </div>
                  <div className="text-[11px] text-ink/60">
                    {ctrl.coverage.missing_tiers.length} missing tier(s)
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-3 pt-1">
              <div>
                <label className="text-[11px] font-mono uppercase text-ink/60 block mb-1">
                  Available From (Optional)
                </label>
                <ScheduleDateTimePicker
                  value={ctrl.availableFrom}
                  onChange={ctrl.setAvailableFrom}
                  placeholder="Available immediately..."
                />
              </div>

              <div>
                <label className="text-[11px] font-mono uppercase text-ink/60 block mb-1">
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

            {ctrl.mode === 'ONLINE' &&
              ctrl.coverage &&
              ctrl.coverage.summary.already_assigned_count > 0 && (
                <label className="flex items-center gap-2 text-xs text-ink/75 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={ctrl.includeAlreadyAssigned}
                    onChange={(e) => ctrl.setIncludeAlreadyAssigned(e.target.checked)}
                    className="accent-forest"
                  />
                  <span>
                    Re-include {ctrl.coverage.summary.already_assigned_count} student(s) already assigned this paper
                  </span>
                </label>
              )}

            <button
              type="button"
              disabled={ctrl.isDispatching || ctrl.isLoadingCoverage || !ctrl.coverage}
              onClick={ctrl.handleDispatchTiered}
              className="w-full py-3 px-5 rounded-pill bg-ember text-white font-heading font-semibold text-sm hover:bg-ember/90 transition-colors shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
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
                  ? 'Dispatching Sets...'
                  : ctrl.mode === 'ONLINE'
                    ? 'Assign Matched Students by Tier →'
                    : 'Generate Print Pack →'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const TieredDeliveryPage: React.FC = () => {
  const breakpoint = useBreakpoint();
  if (breakpoint === 'mobile') {
    return <TieredDeliveryPageMobile key="mobile" />;
  }
  if (breakpoint === 'tablet') {
    return <TieredDeliveryPageTablet key="tablet" />;
  }
  return <TieredDeliveryPageDesktop key="desktop" />;
};

import React from 'react';
import { Check, Layers, Shuffle, Sparkles } from 'lucide-react';
import type { TierGenerationConfig } from '../../../api/papers';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { PROFICIENCY_TIERS } from '../../../constants/proficiencyTiers';
import { ProficiencyBadge } from '../../../components/users/ProficiencyBadge';

interface TieredPaperConfigSectionProps {
  isTieredMode: boolean;
  onToggleTieredMode: (enabled: boolean) => void;
  tierConfigs: TierGenerationConfig[];
  onChangeTierConfigs: (configs: TierGenerationConfig[]) => void;
  autoFinalize: boolean;
  onChangeAutoFinalize: (val: boolean) => void;
  randomVersionCount?: number;
  onChangeRandomVersionCount?: (count: number) => void;
  randomVersionMethod?: 'shuffle' | 'paraphrased';
  onChangeRandomVersionMethod?: (method: 'shuffle' | 'paraphrased') => void;
  disabled?: boolean;
  isPdfSource?: boolean;
}

const PRESET_QUICK_SETS = [1, 3, 5, 10];

export const TieredPaperConfigSection: React.FC<TieredPaperConfigSectionProps> = ({
  isTieredMode,
  onToggleTieredMode,
  tierConfigs,
  onChangeTierConfigs,
  autoFinalize,
  onChangeAutoFinalize,
  randomVersionCount = 1,
  onChangeRandomVersionCount,
  randomVersionMethod = 'shuffle',
  onChangeRandomVersionMethod,
  disabled = false,
  isPdfSource = false,
}) => {
  const breakpoint = useBreakpoint();
  const selectedMap = new Map<number, number>(tierConfigs.map((c) => [c.tier, c.variant_count]));
  const totalSets = tierConfigs.reduce((acc, c) => acc + c.variant_count, 0);

  const toggleTier = (tierNum: number) => {
    if (disabled) return;
    if (selectedMap.has(tierNum)) {
      const next = tierConfigs.filter((c) => c.tier !== tierNum);
      onChangeTierConfigs(next);
    } else {
      const next = [...tierConfigs, { tier: tierNum, variant_count: 1 }].sort(
        (a, b) => a.tier - b.tier
      );
      onChangeTierConfigs(next);
    }
  };

  const updateVariantCount = (tierNum: number, count: number) => {
    const safeCount = Math.max(1, Math.min(200, Math.round(count || 1)));
    onChangeTierConfigs(
      tierConfigs.map((c) => (c.tier === tierNum ? { ...c, variant_count: safeCount } : c))
    );
  };

  const applySetsToAllTiers = (count: number) => {
    if (disabled || tierConfigs.length === 0) return;
    const safeCount = Math.max(1, Math.min(200, Math.round(count || 1)));
    onChangeTierConfigs(tierConfigs.map((c) => ({ ...c, variant_count: safeCount })));
  };

  const uniformSetCount =
    tierConfigs.length > 0 && tierConfigs.every((c) => c.variant_count === tierConfigs[0].variant_count)
      ? tierConfigs[0].variant_count
      : null;

  const applyPreset = (tiersList: number[]) => {
    if (disabled) return;
    const next = tiersList
      .sort((a, b) => a - b)
      .map((t) => ({
        tier: t,
        variant_count: selectedMap.get(t) || 3,
      }));
    onChangeTierConfigs(next);
  };

  return (
    <div
      className={`bg-surface border border-border rounded-card shadow-card space-y-4 ${
        breakpoint === 'mobile' ? 'p-4' : 'p-6'
      }`}
    >
      {/* Header & Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/80 pb-3.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-forest shrink-0" />
            <h2 className="font-heading font-bold text-sm sm:text-base text-ink">
              Differentiated Tiers &amp; Paraphrased Sets
            </h2>
          </div>
          <p className="text-[11px] sm:text-xs text-ink/60">
            Create tailored difficulty papers (1–10) with customizable paraphrased sets per tier.
          </p>
        </div>

        <div className="inline-flex rounded-pill bg-bg p-1 border border-border self-start sm:self-auto shrink-0">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onToggleTieredMode(false)}
            className={`px-3 py-1.5 rounded-pill text-xs font-heading font-semibold transition-all cursor-pointer ${
              !isTieredMode
                ? 'bg-forest text-white shadow-2xs'
                : 'text-ink/70 hover:text-ink'
            }`}
          >
            Random Versions
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onToggleTieredMode(true)}
            className={`px-3 py-1.5 rounded-pill text-xs font-heading font-semibold transition-all inline-flex items-center gap-1 cursor-pointer ${
              isTieredMode
                ? 'bg-forest text-white shadow-2xs'
                : 'text-ink/70 hover:text-ink'
            }`}
          >
            <Shuffle className="w-3 h-3" />
            <span>Multi-Tier Sets</span>
          </button>
        </div>
      </div>

      {!isTieredMode ? (
        <div className="space-y-3 bg-bg/60 border border-border/70 rounded-card p-3.5 sm:p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-heading font-bold text-ink">
                How many different versions do you want?
              </div>
              <p className="text-[11px] text-ink/60">
                {randomVersionCount <= 1
                  ? '1 version creates a single exam for the whole class.'
                  : `${randomVersionCount} versions (Set A–Set ${String.fromCharCode(64 + Math.min(26, randomVersionCount))}) will be assigned randomly & evenly across students (e.g., ~${Math.ceil(40 / randomVersionCount)} per version in a class of 40).`}
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[1, 2, 4, 6, 8, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeRandomVersionCount?.(n)}
                  className={`w-8 h-8 rounded-pill text-xs font-heading font-bold border transition-all cursor-pointer ${
                    randomVersionCount === n
                      ? 'bg-forest text-white border-forest'
                      : 'bg-surface text-ink border-border hover:border-forest/60'
                  }`}
                >
                  {n}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={26}
                disabled={disabled}
                value={randomVersionCount}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(26, Number(e.target.value) || 1));
                  onChangeRandomVersionCount?.(v);
                }}
                aria-label="Number of random versions"
                className="w-16 px-2 py-1.5 rounded-pill border border-border bg-surface text-center text-xs font-mono font-bold text-ink"
              />
            </div>
          </div>

          {randomVersionCount > 1 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-border/60">
              <span className="text-[11px] font-heading font-semibold text-ink/75">
                How should versions differ?
              </span>
              <div className="inline-flex rounded-pill bg-surface p-1 border border-border self-start sm:self-auto">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeRandomVersionMethod?.('shuffle')}
                  className={`px-3 py-1 rounded-pill text-[11px] font-heading font-semibold cursor-pointer ${
                    randomVersionMethod === 'shuffle' ? 'bg-forest text-white' : 'text-ink/70 hover:text-ink'
                  }`}
                >
                  Shuffle Order (Instant)
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeRandomVersionMethod?.('paraphrased')}
                  className={`px-3 py-1 rounded-pill text-[11px] font-heading font-semibold cursor-pointer ${
                    randomVersionMethod === 'paraphrased' ? 'bg-forest text-white' : 'text-ink/70 hover:text-ink'
                  }`}
                >
                  Paraphrased Sets (AI)
                </button>
              </div>
            </div>
          )}

          <div className="text-[11px] text-ink/55 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-forest shrink-0" />
            <span>
              {randomVersionMethod === 'shuffle'
                ? 'Shuffle Order uses 0 extra AI calls — questions and MCQ options are shuffled safely with answers remapped.'
                : 'Paraphrased Sets uses AI to create distinct paraphrased wording for each set while keeping difficulty matched.'}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Preset Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase text-ink/60">
              Select Target Tiers (Exact difficulty order preserved)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])}
                className="px-2.5 py-1 rounded-pill border border-border bg-bg text-[11px] font-heading font-semibold text-ink/80 hover:border-forest hover:text-forest cursor-pointer"
              >
                All 10 Tiers
              </button>
              {tierConfigs.length > 0 && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeTierConfigs([])}
                  className="px-2.5 py-1 rounded-pill border border-border bg-bg text-[11px] font-heading font-semibold text-ember hover:bg-ember/10 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* 10 Clickable Tier Pills */}
          <div
            className={`grid gap-2 ${
              breakpoint === 'mobile'
                ? 'grid-cols-2'
                : breakpoint === 'tablet'
                ? 'grid-cols-5'
                : 'grid-cols-5'
            }`}
          >
            {PROFICIENCY_TIERS.map((t) => {
              const isSelected = selectedMap.has(t.tier);
              return (
                <button
                  key={t.tier}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleTier(t.tier)}
                  className={`px-3 py-2 rounded-card border text-left transition-all flex items-center justify-between gap-1.5 cursor-pointer min-h-[42px] ${
                    isSelected
                      ? 'bg-forest text-white border-forest shadow-xs'
                      : 'bg-bg border-border text-ink hover:border-forest/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div
                      className={`font-mono text-[10px] ${
                        isSelected ? 'text-lime' : 'text-ink/50'
                      }`}
                    >
                      #{t.tier}
                    </div>
                    <div className="font-heading font-semibold text-xs truncate">
                      {t.label}
                    </div>
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-lime shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Selected Tiers Variant Customization */}
          {tierConfigs.length === 0 ? (
            <div className="p-4 rounded-card border border-dashed border-ember/40 bg-ember/5 text-center text-xs text-ember font-medium">
              Select at least 1 proficiency tier above to configure paraphrased set counts.
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-ink/60">
                <span>PARAPHRASED SETS PER TIER</span>
                <span className="font-bold text-forest">
                  {tierConfigs.length} tier{tierConfigs.length === 1 ? '' : 's'} • {totalSets} total set
                  {totalSets === 1 ? '' : 's'}
                </span>
              </div>

              <div className="divide-y divide-border/70 border border-border rounded-card bg-bg/40">
                {/* Universal apply-to-all row */}
                {tierConfigs.length > 1 && (
                  <div
                    className={`p-3 bg-surface-muted/70 flex ${
                      breakpoint === 'mobile'
                        ? 'flex-col gap-2.5'
                        : 'flex-row items-center justify-between gap-3'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-pill text-[10px] font-mono font-bold uppercase tracking-wider bg-forest/15 text-forest border border-forest/25 shrink-0">
                        All Tiers
                      </span>
                      <span className="text-[11px] font-heading font-semibold text-ink/80 truncate">
                        Set same count for all {tierConfigs.length} selected tiers
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {PRESET_QUICK_SETS.map((preset) => (
                        <button
                          key={`all-${preset}`}
                          type="button"
                          disabled={disabled}
                          onClick={() => applySetsToAllTiers(preset)}
                          className={`px-2 py-1 rounded-pill text-[11px] font-mono border cursor-pointer transition-colors ${
                            uniformSetCount === preset
                              ? 'bg-forest text-white border-forest font-bold'
                              : 'bg-surface border-border text-ink/70 hover:border-forest'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={200}
                        disabled={disabled}
                        value={uniformSetCount ?? ''}
                        placeholder="All"
                        onChange={(e) => {
                          if (e.target.value !== '') {
                            applySetsToAllTiers(Number(e.target.value));
                          }
                        }}
                        aria-label="Set same paraphrased sets count for all tiers"
                        className="w-16 px-2 py-1 rounded-card border border-border bg-surface text-xs font-mono font-bold text-ink text-center focus:border-forest focus:outline-none placeholder:text-ink/40"
                      />
                    </div>
                  </div>
                )}

                {tierConfigs.map((cfg) => (
                  <div
                    key={cfg.tier}
                    className={`p-3 flex ${
                      breakpoint === 'mobile'
                        ? 'flex-col gap-2.5'
                        : 'flex-row items-center justify-between gap-3'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProficiencyBadge tier={cfg.tier} showOrder />
                      <span className="text-[11px] text-ink/65 truncate">
                        {cfg.variant_count === 1
                          ? '1 Master set'
                          : `1 Master + ${cfg.variant_count - 1} paraphrased/inverted set${
                              cfg.variant_count - 1 === 1 ? '' : 's'
                            }`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {PRESET_QUICK_SETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={disabled}
                          onClick={() => updateVariantCount(cfg.tier, preset)}
                          className={`px-2 py-1 rounded-pill text-[11px] font-mono border cursor-pointer transition-colors ${
                            cfg.variant_count === preset
                              ? 'bg-forest text-white border-forest font-bold'
                              : 'bg-surface border-border text-ink/70 hover:border-forest'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={200}
                        disabled={disabled}
                        value={cfg.variant_count}
                        onChange={(e) => updateVariantCount(cfg.tier, Number(e.target.value))}
                        aria-label={`Paraphrased sets count for tier ${cfg.tier}`}
                        className="w-16 px-2 py-1 rounded-card border border-border bg-surface text-xs font-mono font-bold text-ink text-center focus:border-forest focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Auto-Finalize Toggle & Info Note */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoFinalize}
                disabled={disabled}
                onChange={(e) => onChangeAutoFinalize(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-forest cursor-pointer"
              />
              <span className="font-heading font-semibold">
                Approve &amp; finalize all generated sets immediately
              </span>
            </label>

            <span className="text-[10px] font-mono text-ink/55">
              {isPdfSource
                ? 'Saved PDF text reused (0 PDF re-scans)'
                : 'Draws calibrated sets from Curriculum Bank + Paraphraser'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

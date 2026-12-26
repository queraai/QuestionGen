import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { GradingSourceType, RubricCriterionItem } from '../../types';
import { MathText } from '../ui/MathText';

interface AIGradeMetaBannerProps {
  gradingSource?: GradingSourceType;
  aiConfidence?: number | null;
  aiMarksSuggested?: number | null;
  aiFeedback?: string;
  rubricBreakdown?: RubricCriterionItem[];
  teacherOverridden?: boolean;
  /** Compact student-facing mode hides internal confidence numbers & rubric quotes */
  studentView?: boolean;
}

export const AIGradeMetaBanner: React.FC<AIGradeMetaBannerProps> = ({
  gradingSource,
  aiConfidence,
  aiMarksSuggested,
  aiFeedback,
  rubricBreakdown,
  teacherOverridden,
  studentView = false,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (!gradingSource && !aiFeedback) return null;

  const isNeedsReview = gradingSource === 'AI_NEEDS_REVIEW';
  const isAIGraded = gradingSource === 'AI_GRADED';
  const isAIQueued = gradingSource === 'AI_QUEUED';
  const isVerified = gradingSource === 'TEACHER_VERIFIED';
  const isRule = gradingSource === 'AUTO_RULE' || gradingSource === 'AUTO_MATH';

  const badge = (() => {
    if (isNeedsReview && !studentView) {
      return {
        label: 'Needs Review',
        cls: 'bg-ember/15 text-ember border border-ember/30',
        icon: AlertTriangle,
      };
    }
    if (isAIGraded || (isNeedsReview && studentView)) {
      return {
        label: studentView ? 'Auto-graded — teacher may review' : 'AI Graded',
        cls: 'bg-grape/15 text-grape border border-grape/25',
        icon: Sparkles,
      };
    }
    if (isAIQueued) {
      return {
        label: 'Auto-grading in progress',
        cls: 'bg-bg text-ink/70 border border-border',
        icon: Clock,
      };
    }
    if (isVerified) {
      return {
        label: teacherOverridden ? 'Teacher Adjusted' : 'Teacher Verified',
        cls: 'bg-forest/15 text-forest border border-forest/25',
        icon: ShieldCheck,
      };
    }
    if (isRule) {
      return {
        label: gradingSource === 'AUTO_MATH' ? 'Math Verified' : 'Rule Graded',
        cls: 'bg-lime/50 text-ink border border-border',
        icon: CheckCircle2,
      };
    }
    return null;
  })();

  const confPct =
    typeof aiConfidence === 'number' ? `${Math.round(aiConfidence * 100)}%` : null;
  const hasRubric = !studentView && Array.isArray(rubricBreakdown) && rubricBreakdown.length > 0;

  return (
    <div
      className={`rounded-card px-3 py-2 text-xs space-y-1.5 ${
        isNeedsReview && !studentView
          ? 'bg-ember/8 border border-ember/35'
          : 'bg-bg/60 border border-border/70'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {badge && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-[11px] font-heading font-semibold ${badge.cls}`}
            >
              <badge.icon className="w-3 h-3" />
              {badge.label}
            </span>
          )}
          {!studentView && confPct && (isAIGraded || isNeedsReview || isVerified) && (
            <span className="font-mono text-[11px] text-ink/60 inline-flex items-center gap-1">
              <Bot className="w-3 h-3" />
              Confidence: <strong className={isNeedsReview ? 'text-ember' : 'text-ink'}>{confPct}</strong>
            </span>
          )}
          {!studentView && typeof aiMarksSuggested === 'number' && teacherOverridden && (
            <span className="font-mono text-[11px] text-ink/50">
              (AI suggested: {aiMarksSuggested}m)
            </span>
          )}
        </div>

        {hasRubric && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest hover:underline cursor-pointer"
          >
            {expanded ? 'Hide rubric' : 'Why this mark?'}
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>

      {aiFeedback && (
        <div className="text-[11px] leading-relaxed text-ink/75 break-words [overflow-wrap:anywhere]">
          <MathText text={aiFeedback} as="div" />
        </div>
      )}

      {expanded && hasRubric && (
        <div className="pt-2 border-t border-border/60 space-y-1.5">
          {rubricBreakdown!.map((c, idx) => (
            <div key={idx} className="flex items-start justify-between gap-3 text-[11px]">
              <div className="flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                <MathText text={c.label} as="span" className="font-semibold text-ink" />
                {c.evidence_quote && (
                  <div className="text-ink/55 italic mt-0.5">
                    &ldquo;<MathText text={c.evidence_quote} as="span" />&rdquo;
                  </div>
                )}
              </div>
              <span className="font-mono font-semibold text-forest shrink-0">
                {c.points}/{c.max_points}m
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

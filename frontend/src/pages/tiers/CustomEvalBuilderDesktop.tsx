import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Layers, PlusCircle, Send, Trash2 } from 'lucide-react';
import { FRIENDLY_TIERS } from '../../api/tierRequests';
import { CustomSelect } from '../../components/ui/custom-select';
import { MathText } from '../../components/ui/MathText';
import { CustomQuestionEditorForm } from './CustomQuestionEditorForm';
import { useCustomEvalBuilder } from './useCustomEvalBuilder';

export const CustomEvalBuilderDesktop: React.FC = () => {
  const b = useCustomEvalBuilder();
  const [tab, setTab] = useState<'BANK' | 'CUSTOM'>('BANK');

  if (b.createdResult) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-16 text-center space-y-5">
        <CheckCircle2 className="w-12 h-12 text-forest mx-auto" />
        <h1 className="font-heading text-3xl font-bold">Custom Evaluation Paper Ready!</h1>
        <p className="text-ink/70 text-sm">
          {b.createdResult.question_count} questions · {b.createdResult.total_marks} total marks
          {b.createdResult.delivery_id ? ' · Delivered directly to student' : ''}
        </p>
        <div className="flex justify-center gap-3 pt-2">
          {b.tierRequestId && (
            <Link to="/tier-requests" className="px-5 py-2.5 rounded-pill bg-forest text-white text-sm font-heading font-semibold">
              Back to Requests Queue
            </Link>
          )}
          <Link to={`/papers/${b.createdResult.paper_id}`} className="px-5 py-2.5 rounded-pill border border-border text-sm font-semibold">
            Open Paper
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-pill bg-grape/15 text-grape text-xs font-heading font-semibold mb-2">
            <Layers className="w-3.5 h-3.5" />
            All-Tier Custom Evaluation Builder
          </span>
          <h1 className="font-heading text-4xl font-bold tracking-tight">Build Custom Eval Paper</h1>
          <p className="text-ink/60 text-sm mt-1">
            Mix questions from any tier with your own any-format, visual/diagram questions.
          </p>
        </div>
        <Link to="/tier-requests" className="text-sm font-semibold text-ink/60 hover:text-ink">
          ← Back to Requests
        </Link>
      </div>


      <div className="grid grid-cols-12 gap-6 items-start">
        {/* Left Workspace */}
        <div className="col-span-8 space-y-5">
          {/* Paper Meta */}
          <div className="bg-surface border border-border rounded-card p-5 grid grid-cols-2 gap-4">
            <label className="block text-xs font-semibold uppercase tracking-wider text-ink/60 col-span-2">
              Paper Title
              <input value={b.title} onChange={(e) => b.setTitle(e.target.value)} className="mt-1 w-full px-3.5 py-2.5 rounded-card border border-border bg-bg/40 text-sm text-ink" />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wider text-ink/60">
              Subject
              <input value={b.subject} onChange={(e) => b.setSubject(e.target.value)} placeholder="e.g. Mathematics" className="mt-1 w-full px-3.5 py-2.5 rounded-card border border-border bg-bg/40 text-sm text-ink" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink/60">
                Duration (min)
                <input type="number" min={5} max={600} value={b.durationMinutes} onChange={(e) => b.setDurationMinutes(Number(e.target.value))} className="mt-1 w-full px-3 py-2.5 rounded-card border border-border bg-bg/40 text-sm text-ink" />
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink/60">
                Target Tier
                <div className="mt-1">
                  <CustomSelect
                    value={b.targetTier}
                    onChange={(val) => b.setTargetTier(val ? Number(val) : '')}
                    options={[
                      { value: '', label: 'Mixed' },
                      ...FRIENDLY_TIERS.map((t) => ({ value: String(t.tier), label: `T${t.tier} ${t.label}` })),
                    ]}
                    triggerClassName="px-2.5 py-2.5 text-sm bg-bg/40"
                  />
                </div>
              </label>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="flex gap-2">
            <button type="button" onClick={() => setTab('BANK')} className={`px-5 py-2 rounded-pill text-xs font-heading font-semibold cursor-pointer ${tab === 'BANK' ? 'bg-ink text-white' : 'bg-surface border border-border text-ink/70'}`}>
              Pick from All Tiers ({b.bankResults.length})
            </button>
            <button type="button" onClick={() => setTab('CUSTOM')} className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-pill text-xs font-heading font-semibold cursor-pointer ${tab === 'CUSTOM' ? 'bg-ink text-white' : 'bg-surface border border-border text-ink/70'}`}>
              <PlusCircle className="w-3.5 h-3.5" /> Add Own Question
            </button>
          </div>

          {tab === 'BANK' ? (
            <div className="bg-surface border border-border rounded-card p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <input value={b.filterSearch} onChange={(e) => b.setFilterSearch(e.target.value)} placeholder="Search question text..." className="px-3 py-2 rounded-card border border-border bg-bg/40 text-sm" />
                <CustomSelect
                  value={b.filterTier}
                  onChange={(val) => b.setFilterTier(val ? Number(val) : '')}
                  options={[
                    { value: '', label: 'All Tiers' },
                    ...FRIENDLY_TIERS.map((t) => ({ value: String(t.tier), label: `Tier ${t.tier} — ${t.label}` })),
                  ]}
                  triggerClassName="px-3 py-2 text-sm bg-bg/40"
                />
                <CustomSelect
                  value={b.filterType}
                  onChange={b.setFilterType}
                  searchable={false}
                  options={[
                    { value: '', label: 'All Formats' },
                    { value: 'MCQ', label: 'MCQ' },
                    { value: 'SHORT_ANSWER', label: 'Short Answer' },
                    { value: 'LONG_ANSWER', label: 'Long Answer' },
                    { value: 'DIAGRAM_BASED', label: 'Diagram Based' },
                  ]}
                  triggerClassName="px-3 py-2 text-sm bg-bg/40"
                />
              </div>
              {b.loadingBank ? (
                <div className="py-10 text-center text-sm text-ink/50">Loading questions across all tiers...</div>
              ) : b.bankResults.length === 0 ? (
                <div className="py-10 text-center text-sm text-ink/50">No matching questions found. Try clearing filters or add your own custom question.</div>
              ) : (
                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                  {b.bankResults.map((item, idx) => {
                    const isSelected = b.selectedBank.some((s) => s.question_text === item.question_text && s.source === item.source);
                    return (
                      <button
                        key={`${item.source}_${item.question_id ?? idx}`}
                        type="button"
                        onClick={() => b.toggleBankQuestion(item)}
                        className={`w-full text-left p-3.5 rounded-card border transition-colors cursor-pointer ${
                          isSelected ? 'border-forest bg-forest/5' : 'border-border hover:bg-bg/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="text-sm text-ink flex-1 min-w-0"><MathText text={item.question_text || ''} as="div" /></div>
                          <span className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-pill ${isSelected ? 'bg-forest text-white' : 'bg-bg text-ink/70'}`}>
                            {isSelected ? 'Added' : `+ ${item.marks}m`}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink/50 mt-1.5 font-mono">
                          {item.question_type} · {item.tier_label ? `T${item.proficiency_tier} ${item.tier_label}` : item.difficulty} · {item.source}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-surface border border-border rounded-card p-5">
              <CustomQuestionEditorForm
                uploadingImage={b.uploadingImage}
                onUploadDiagram={b.handleDiagramUpload}
                onAdd={b.addCustomQuestion}
              />
            </div>
          )}
        </div>

        {/* Right Sticky Summary */}
        <aside className="col-span-4 sticky top-20 bg-surface border border-border rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h2 className="font-heading text-lg font-bold">Paper Summary</h2>
              <p className="text-xs text-ink/55">{b.totalCount} questions</p>
            </div>
            <span className="font-heading text-2xl font-bold text-forest">{b.totalMarks}m</span>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {b.totalCount === 0 && <p className="text-xs text-ink/50 py-6 text-center">No questions added yet.</p>}
            {b.selectedBank.map((q, i) => (
              <div key={`b_${i}`} className="flex items-start justify-between gap-2 p-2.5 rounded-sm bg-bg/50 text-xs">
                <div className="line-clamp-2 flex-1 min-w-0"><MathText text={q.question_text || ''} as="span" /></div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono font-semibold">{q.marks}m</span>
                  <button type="button" onClick={() => b.toggleBankQuestion(q)} className="text-ember cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
            {b.customQuestions.map((q) => (
              <div key={q.localId} className="flex items-start justify-between gap-2 p-2.5 rounded-sm bg-grape/10 text-xs">
                <div className="flex-1">
                  <div className="line-clamp-2"><MathText text={q.question_text || ''} as="span" /></div>
                  <p className="text-[10px] font-mono text-grape mt-0.5">
                    {q.question_type}{q.diagram_url ? ' · With Visual' : ''}{q.save_to_bank ? ' · Saves to Bank' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono font-semibold">{q.marks}m</span>
                  <button type="button" onClick={() => b.removeCustomQuestion(q.localId)} className="text-ember cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={b.submitting || b.totalCount === 0}
            onClick={() => void b.publish()}
            className="w-full min-h-[44px] rounded-pill bg-forest text-white text-sm font-heading font-semibold inline-flex items-center justify-center gap-2 active:scale-95 transition-transform duration-100 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {b.submitting
              ? 'Creating...'
              : b.studentId
                ? 'Finalize & Send to Student'
                : 'Finalize Custom Paper'}
          </button>
        </aside>
      </div>
    </div>
  );
};

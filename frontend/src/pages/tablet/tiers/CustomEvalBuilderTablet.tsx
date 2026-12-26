import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Send, Trash2 } from 'lucide-react';
import { FRIENDLY_TIERS } from '../../../api/tierRequests';
import { CustomSelect } from '../../../components/ui/custom-select';
import { MathText } from '../../../components/ui/MathText';
import { CustomQuestionEditorForm } from '../../tiers/CustomQuestionEditorForm';
import { useCustomEvalBuilder } from '../../tiers/useCustomEvalBuilder';

export const CustomEvalBuilderTablet: React.FC = () => {
  const b = useCustomEvalBuilder();
  const [tab, setTab] = useState<'BANK' | 'CUSTOM' | 'REVIEW'>('BANK');

  if (b.createdResult) {
    return (
      <div className="px-6 py-16 text-center space-y-4">
        <CheckCircle2 className="w-12 h-12 text-forest mx-auto" />
        <h1 className="font-heading text-2xl font-bold">Custom Paper Created!</h1>
        <p className="text-sm text-ink/70">{b.createdResult.question_count} questions · {b.createdResult.total_marks}m</p>
        <Link to="/tier-requests" className="inline-flex px-5 py-3 rounded-pill bg-forest text-white text-sm font-semibold">Back to Requests</Link>
      </div>
    );
  }

  return (
    <div className="px-6 py-6 space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-heading text-2xl font-bold">Custom Eval Builder</h1>
        <span className="font-heading font-bold text-forest">{b.totalCount} Q · {b.totalMarks}m</span>
      </div>
      <div className="flex gap-2">
        {(['BANK', 'CUSTOM', 'REVIEW'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`flex-1 min-h-[44px] rounded-pill text-xs font-semibold cursor-pointer ${tab === t ? 'bg-ink text-white' : 'bg-surface border border-border text-ink/70'}`}>
            {t === 'BANK' ? 'All Tiers' : t === 'CUSTOM' ? 'Own Question' : `Review (${b.totalCount})`}
          </button>
        ))}
      </div>

      {tab === 'BANK' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input value={b.filterSearch} onChange={(e) => b.setFilterSearch(e.target.value)} placeholder="Search..." className="px-3 py-2.5 rounded-card border border-border bg-surface text-sm" />
            <CustomSelect
              value={b.filterTier}
              onChange={(val) => b.setFilterTier(val ? Number(val) : '')}
              options={[
                { value: '', label: 'All Tiers' },
                ...FRIENDLY_TIERS.map((t) => ({ value: String(t.tier), label: `T${t.tier} ${t.label}` })),
              ]}
              triggerClassName="px-3 py-2.5 text-sm bg-surface min-h-[44px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {b.bankResults.map((item, idx) => {
              const sel = b.selectedBank.some((s) => s.question_text === item.question_text && s.source === item.source);
              return (
                <button key={idx} type="button" onClick={() => b.toggleBankQuestion(item)} className={`text-left p-4 rounded-card border cursor-pointer ${sel ? 'border-forest bg-forest/5' : 'bg-surface border-border'}`}>
                  <div className="text-sm line-clamp-3"><MathText text={item.question_text || ''} as="div" /></div>
                  <p className="text-[11px] font-mono text-ink/50 mt-2">{item.marks}m · {item.tier_label || item.difficulty}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'CUSTOM' && (
        <div className="bg-surface border border-border rounded-card p-5">
          <CustomQuestionEditorForm uploadingImage={b.uploadingImage} onUploadDiagram={b.handleDiagramUpload} onAdd={b.addCustomQuestion} />
        </div>
      )}

      {tab === 'REVIEW' && (
        <div className="space-y-4">
          <input value={b.title} onChange={(e) => b.setTitle(e.target.value)} placeholder="Paper title" className="w-full px-4 py-3 rounded-card border border-border bg-surface text-sm" />
          <div className="space-y-2">
            {b.customQuestions.map((q) => (
              <div key={q.localId} className="flex items-center justify-between p-3 rounded-card bg-surface border border-border text-sm">
                <span className="line-clamp-2 flex-1 min-w-0"><MathText text={q.question_text || ''} as="span" /></span>
                <button type="button" onClick={() => b.removeCustomQuestion(q.localId)} className="text-ember ml-2 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
          <button type="button" disabled={b.submitting || b.totalCount === 0} onClick={() => void b.publish()} className="w-full min-h-[48px] rounded-pill bg-forest text-white font-heading font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
            <Send className="w-4 h-4" /> {b.submitting ? 'Creating...' : b.studentId ? 'Finalize & Send to Student' : 'Finalize Paper'}
          </button>
        </div>
      )}
    </div>
  );
};

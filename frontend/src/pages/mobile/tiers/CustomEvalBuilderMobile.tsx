import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Send, Trash2 } from 'lucide-react';
import { CustomQuestionEditorForm } from '../../tiers/CustomQuestionEditorForm';
import { MathText } from '../../../components/ui/MathText';
import { useCustomEvalBuilder } from '../../tiers/useCustomEvalBuilder';

export const CustomEvalBuilderMobile: React.FC = () => {
  const b = useCustomEvalBuilder();
  const [tab, setTab] = useState<'BANK' | 'CUSTOM' | 'REVIEW'>('CUSTOM');

  if (b.createdResult) {
    return (
      <div className="px-4 py-16 text-center space-y-4">
        <CheckCircle2 className="w-10 h-10 text-forest mx-auto" />
        <h1 className="font-heading text-xl font-bold">Paper Ready!</h1>
        <p className="text-xs text-ink/70">{b.createdResult.question_count} Q · {b.createdResult.total_marks}m</p>
        <Link to="/tier-requests" className="inline-flex px-5 py-2.5 rounded-pill bg-forest text-white text-xs font-semibold">Back to Requests</Link>
      </div>
    );
  }

  return (
    <div className="px-4 py-5 pb-28 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-heading text-xl font-bold">Custom Eval</h1>
        <span className="text-xs font-mono font-bold text-forest">{b.totalCount}Q · {b.totalMarks}m</span>
      </div>
      <div className="flex gap-1.5">
        {(['BANK', 'CUSTOM', 'REVIEW'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`flex-1 min-h-[38px] rounded-pill text-[11px] font-semibold cursor-pointer ${tab === t ? 'bg-ink text-white' : 'bg-surface border border-border text-ink/70'}`}>
            {t === 'BANK' ? 'All Tiers' : t === 'CUSTOM' ? 'Custom Q' : `Review (${b.totalCount})`}
          </button>
        ))}
      </div>

      {tab === 'BANK' && (
        <div className="space-y-2.5">
          <input value={b.filterSearch} onChange={(e) => b.setFilterSearch(e.target.value)} placeholder="Search..." className="w-full px-3 py-2.5 rounded-card border border-border bg-surface text-xs" />
          {b.bankResults.map((item, idx) => {
            const sel = b.selectedBank.some((s) => s.question_text === item.question_text && s.source === item.source);
            return (
              <button key={idx} type="button" onClick={() => b.toggleBankQuestion(item)} className={`w-full text-left p-3.5 rounded-card border text-xs cursor-pointer ${sel ? 'border-forest bg-forest/5' : 'bg-surface border-border'}`}>
                <div><MathText text={item.question_text || ''} as="div" /></div>
                <p className="text-[10px] font-mono text-ink/50 mt-1">{item.marks}m · {item.tier_label || item.difficulty}</p>
              </button>
            );
          })}
        </div>
      )}

      {tab === 'CUSTOM' && (
        <div className="bg-surface border border-border rounded-card p-4">
          <CustomQuestionEditorForm uploadingImage={b.uploadingImage} onUploadDiagram={b.handleDiagramUpload} onAdd={b.addCustomQuestion} />
        </div>
      )}

      {tab === 'REVIEW' && (
        <div className="space-y-3">
          <input value={b.title} onChange={(e) => b.setTitle(e.target.value)} placeholder="Paper title" className="w-full px-3 py-2.5 rounded-card border border-border bg-surface text-xs" />
          {b.selectedBank.map((q, i) => (
            <div key={`b_${i}`} className="flex items-center justify-between p-3 rounded-card bg-surface border border-border text-xs">
              <span className="line-clamp-2 flex-1 min-w-0"><MathText text={q.question_text || ''} as="span" /></span>
              <button type="button" onClick={() => b.toggleBankQuestion(q)} className="text-ember ml-2"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          {b.customQuestions.map((q) => (
            <div key={q.localId} className="flex items-center justify-between p-3 rounded-card bg-grape/10 text-xs">
              <span className="line-clamp-2 flex-1 min-w-0"><MathText text={q.question_text || ''} as="span" /></span>
              <button type="button" onClick={() => b.removeCustomQuestion(q.localId)} className="text-ember ml-2"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}

      {/* Sticky Bottom Bar */}
      <div className="fixed bottom-16 left-0 right-0 px-4 py-2.5 bg-surface/95 border-t border-border">
        <button type="button" disabled={b.submitting || b.totalCount === 0} onClick={() => void b.publish()} className="w-full min-h-[44px] rounded-pill bg-forest text-white text-xs font-heading font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer">
          <Send className="w-3.5 h-3.5" /> {b.submitting ? 'Creating...' : b.studentId ? 'Send to Student' : 'Finalize Paper'} ({b.totalMarks}m)
        </button>
      </div>
    </div>
  );
};

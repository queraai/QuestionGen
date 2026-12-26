import React from 'react';
import type { PaperPrintData } from '../../types';
import { MathText } from '../ui/MathText';
import { GeographyMapWork } from '../ui/GeographyMapWork';
import { formatFriendlyVersionName } from '../../utils/versionLabelUtils';
import {
  cleanAcademicCaption,
  isRtlText,
  resolveMediaUrl as resolveImageUrl,
} from '../../utils/academicText';

export { cleanAcademicCaption };

interface PrintablePaperSheetProps {
  printData: PaperPrintData;
  linesPerMark?: number;
  questionLineOverrides?: Record<number, number>;
  onOverrideChange?: (questionId: number, lines: number) => void;
  interactive?: boolean;
}

export const PrintablePaperSheet: React.FC<PrintablePaperSheetProps> = ({
  printData,
  linesPerMark = 2,
  questionLineOverrides = {},
  onOverrideChange,
  interactive = false,
}) => {
  const institutionName = printData.school_name
    ? printData.school_name.toUpperCase()
    : 'INSTITUTIONAL EXAMINATION PAPER';

  let formattedTitle = (printData.title || '').replace(/_/g, ' ');
  if (formattedTitle.includes('---') || /\[page\s*\d+\]/i.test(formattedTitle)) {
    const subjectPrefix = formattedTitle.split(':')[0].trim();
    formattedTitle = subjectPrefix && !subjectPrefix.includes('-') ? `${subjectPrefix} Exam Paper` : 'Exam Paper';
  }

  // Filter out raw file codes, page markers, or extensions from subject presentation
  const validSubjects = (printData.subjects || []).filter(
    (s) =>
      s &&
      !s.toLowerCase().endsWith('.pdf') &&
      !s.toLowerCase().includes('page') &&
      !s.includes('---') &&
      !/^[a-z]{2,5}\d{1,5}$/i.test(s.trim())
  );

  return (
    <div className="printable-paper-sheet bg-white text-black border border-border print:border-none p-6 sm:p-12 rounded-card print:rounded-none print:p-0 shadow-card print:shadow-none space-y-8 font-body min-w-0 max-w-full overflow-hidden">
      {/* Formal Institutional Header */}
      <div className="border-b-2 border-black pb-5 text-center space-y-2.5 min-w-0">
        <div className="text-xs sm:text-sm font-heading font-bold tracking-widest uppercase text-black break-words [overflow-wrap:anywhere]">
          {institutionName}
        </div>

        <h1 className="font-heading font-bold text-2xl sm:text-3xl tracking-tight text-black uppercase break-words [overflow-wrap:anywhere]">
          {formattedTitle}
        </h1>

        <div className="flex flex-wrap justify-between items-center text-xs font-mono pt-3 border-t border-gray-300 font-semibold text-black gap-2">
          <span>SET: {formatFriendlyVersionName(printData).displayName}</span>
          <span>TOTAL QUESTIONS: {printData.question_count}</span>
          {printData.duration_minutes ? (
            <span>TIME ALLOWED: {printData.duration_minutes} MIN</span>
          ) : null}
          <span>MAXIMUM MARKS: {printData.total_marks}</span>
        </div>

        {/* Proctored Print / PDF Running Header, Footer & Page Numbers */}
        <style>{`
          @media print {
            @page {
              size: A4 portrait;
              margin-top: 14mm;
              margin-bottom: 12mm;
              margin-left: 14mm;
              margin-right: 14mm;

              @top-left {
                content: ${JSON.stringify(formattedTitle.toUpperCase())};
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                font-size: 8pt;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                color: #374151;
                border-bottom: 0.5pt solid #d1d5db;
                padding-bottom: 2mm;
              }

              @top-right {
                content: "Question Generation System";
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                font-size: 8pt;
                font-weight: 500;
                color: #6b7280;
                border-bottom: 0.5pt solid #d1d5db;
                padding-bottom: 2mm;
              }

              @bottom-center {
                content: "Page " counter(page) " of " counter(pages);
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                font-size: 8pt;
                font-weight: 500;
                color: #6b7280;
                border-top: 0.5pt solid #e5e7eb;
                padding-top: 2mm;
                width: 100%;
              }
            }

            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background: #ffffff !important;
            }

            .printable-paper-sheet {
              padding: 0 !important;
              margin: 0 !important;
              border: none !important;
              box-shadow: none !important;
            }
          }
        `}</style>

        {validSubjects.length > 0 && (
          <div className="text-xs font-mono font-medium text-black text-center pt-1 break-words [overflow-wrap:anywhere]">
            {validSubjects.length === 1 ? 'SUBJECT' : 'SUBJECTS'}: {validSubjects.join(' • ')}
          </div>
        )}

        {printData.instructions && (
          <div className="pt-2 text-left text-xs italic text-gray-800 border-t border-dashed border-gray-300 break-words [overflow-wrap:anywhere]">
            <strong className="font-mono not-italic uppercase text-[10px] text-black">
              Candidate Instructions:
            </strong>{' '}
            {printData.instructions}
          </div>
        )}
      </div>

      {/* Candidate Identification Table */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono border border-black p-3.5 bg-white">
        <div className="space-y-2.5">
          <div className="flex items-center gap-1">
            <span className="shrink-0">STUDENT NAME:</span>
            <span className="flex-1 border-b border-black inline-block min-w-[120px]" />
          </div>
          <div className="flex items-center gap-1">
            <span className="shrink-0">ROLL / ADMISSION ID:</span>
            <span className="flex-1 border-b border-black inline-block min-w-[100px]" />
          </div>
        </div>
        <div className="space-y-2.5 sm:text-right">
          <div className="flex items-center sm:justify-end gap-1">
            <span className="shrink-0">EXAMINATION DATE:</span>
            <span className="border-b border-black inline-block w-36" />
          </div>
          <div className="flex items-center sm:justify-end gap-1">
            <span className="shrink-0">INVIGILATOR SIGNATURE:</span>
            <span className="border-b border-black inline-block w-32" />
          </div>
        </div>
      </div>

      {/* Questions Body: Section-Wise or Flat Fallback */}
      {printData.sections && printData.sections.length > 0 ? (
        <div className="space-y-10 pt-2">
          {printData.sections.map((sec) => (
            <div key={sec.section_code} className="space-y-6 pt-2">
              {/* Formal Academic Section Banner with Instructions */}
              <div className="border-t-2 border-b-2 border-black py-2.5 px-3 bg-gray-100/70 print:bg-transparent flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 break-after-avoid">
                <div className="space-y-1">
                  <div className="text-xs sm:text-sm font-heading font-bold uppercase tracking-wider text-black break-words [overflow-wrap:anywhere]">
                    {sec.title}
                  </div>
                  {sec.instructions && (
                    <div className="text-[11px] sm:text-xs font-serif italic text-gray-800 break-words [overflow-wrap:anywhere]">
                      {sec.instructions}
                    </div>
                  )}
                </div>
                <div className="text-xs font-mono font-bold shrink-0 text-black">
                  [{sec.question_count} {sec.question_count === 1 ? 'Question' : 'Questions'} • {sec.total_marks} Marks]
                </div>
              </div>

              {/* Dedicated Geography Map Work Section Outline Map Stimulus */}
              {sec.title.toLowerCase().includes('map work') &&
                !sec.questions.some((q) => q.diagram?.image_url || (q.question_text && q.question_text.includes('```map'))) && (
                  <GeographyMapWork
                    title={sec.title}
                    instructions={sec.instructions}
                    className="mb-4"
                  />
                )}

              {/* Section Questions */}
              <div className="space-y-8 pt-1">
                {sec.questions.map((q, idx) => {
                  const displayNum = (q as any).question_number || (q as any).global_question_number || idx + 1;
                  const qId = q.question_id || (q as any).id || displayNum;
                  const isOverridden = questionLineOverrides && qId in questionLineOverrides;
                  const defaultLines =
                    q.question_type === 'MCQ'
                      ? 0
                      : Math.max(0, Math.round(q.marks * (linesPerMark ?? 2)));
                  const currentLines = isOverridden
                    ? questionLineOverrides[qId]
                    : defaultLines;
                  const isRtl = isRtlText(q.question_text);

                  return (
                    <div key={qId} className="space-y-3 break-inside-avoid">
                      {(q as any).case_study_passage && (
                        <div
                          className={`p-3.5 mb-2 rounded-card bg-sky-50 border-l-4 border-sky-600 text-xs text-ink/85 italic leading-relaxed break-words [overflow-wrap:anywhere] ${
                            isRtl ? 'border-l-0 border-r-4 text-right' : ''
                          }`}
                          dir={isRtl ? 'rtl' : 'ltr'}
                        >
                          <strong className="block not-italic font-heading font-semibold text-sky-900 mb-1">
                            {isRtl ? 'مطالعہ عبارت / CASE STUDY PASSAGE:' : 'CASE STUDY / COMPREHENSION PASSAGE:'}
                          </strong>
                          <MathText text={(q as any).case_study_passage} />
                        </div>
                      )}
                      <div
                        className={`flex justify-between items-baseline gap-4 ${isRtl ? 'flex-row-reverse text-right' : ''}`}
                        dir={isRtl ? 'rtl' : 'ltr'}
                      >
                        <div className="text-sm font-medium leading-relaxed break-words [overflow-wrap:anywhere]">
                          <span className={`font-bold ${isRtl ? 'ml-1.5' : 'mr-1.5'}`}>{displayNum}.</span>
                          <MathText text={q.question_text} as="span" />
                        </div>
                        <span className="font-mono font-bold text-xs shrink-0 whitespace-nowrap">
                          [{q.marks} {q.marks === 1 ? 'Mark' : 'Marks'}]
                        </span>
                      </div>

                      {/* Diagram / Visual Asset Display */}
                      {q.diagram && q.diagram.image_url && (
                        <div className="py-2.5 flex flex-col items-center justify-center px-5">
                          <img
                            src={resolveImageUrl(q.diagram.image_url)}
                            alt={q.diagram.title || 'Question Diagram'}
                            className="max-h-60 max-w-md object-contain border border-gray-300 rounded p-1"
                            onError={(e) => {
                              const currentSrc = (e.currentTarget as HTMLImageElement).src;
                              if (!currentSrc.includes(':8000') && q.diagram?.image_url?.startsWith('/')) {
                                (e.currentTarget as HTMLImageElement).src = `http://127.0.0.1:8000${q.diagram.image_url}`;
                              }
                            }}
                          />
                          {q.diagram.title && (
                            <span className="text-[11px] font-mono text-gray-600 mt-1 italic">
                              {cleanAcademicCaption(q.diagram.title)}
                            </span>
                          )}
                        </div>
                      )}

                      {/* MCQ Options Display */}
                      {q.options && Object.keys(q.options).length > 0 && (
                        <div
                          className={`grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs ${isRtl ? 'pr-5 text-right' : 'pl-5'} pt-1`}
                          dir={isRtl ? 'rtl' : 'ltr'}
                        >
                          {Object.entries(q.options).map(([key, val]) => (
                            <div key={key} className={`flex items-baseline gap-1.5 ${isRtl ? 'flex-row-reverse' : ''}`}>
                              <span className="font-bold font-mono">({key})</span>
                              <MathText text={val} as="span" />
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Lined writing space for answers */}
                      {currentLines > 0 && (
                        <div className={`pt-2 space-y-3 ${isRtl ? 'pr-5' : 'pl-5'}`}>
                          {Array.from({ length: currentLines }).map((_, lIdx) => (
                            <div
                              key={lIdx}
                              className="h-4 border-b border-dashed border-gray-300 w-full"
                            />
                          ))}
                        </div>
                      )}

                      {/* Interactive Per-Question Line Stepper (Non-printed) */}
                      {interactive && onOverrideChange && (
                        <div className="print:hidden flex flex-wrap items-center justify-between text-xs text-ink/60 bg-surface-muted/60 border border-border/80 rounded-card px-3 py-1.5 mt-2 gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-heading font-medium text-[11px] text-ink/70">
                              Answer lines:
                            </span>
                            <div className="flex items-center border border-border rounded-pill overflow-hidden bg-surface shadow-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  onOverrideChange(qId, Math.max(0, currentLines - 1))
                                }
                                className="px-2.5 py-0.5 hover:bg-surface-muted text-ink font-bold text-xs cursor-pointer select-none"
                                title="Decrease lines"
                              >
                                −
                              </button>
                              <span className="px-2 py-0.5 font-mono text-[11px] font-semibold text-ink bg-surface border-x border-border min-w-[55px] text-center">
                                {currentLines} {currentLines === 1 ? 'line' : 'lines'}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOverrideChange(qId, currentLines + 1)}
                                className="px-2.5 py-0.5 hover:bg-surface-muted text-ink font-bold text-xs cursor-pointer select-none"
                                title="Increase lines"
                              >
                                +
                              </button>
                            </div>

                            {isOverridden && (
                              <span className="text-[10px] bg-forest/10 text-forest font-semibold px-2 py-0.5 rounded-pill border border-forest/20">
                                Custom
                              </span>
                            )}
                          </div>

                          {isOverridden && (
                            <button
                              type="button"
                              onClick={() => onOverrideChange(qId, defaultLines)}
                              className="text-[11px] font-heading font-medium text-ink/50 hover:text-ink underline cursor-pointer"
                            >
                              Reset to default ({defaultLines})
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-8 pt-2">
          {printData.questions?.map((q, idx) => {
            const qId = q.question_id || idx + 1;
            const isOverridden = questionLineOverrides && qId in questionLineOverrides;
            const defaultLines =
              q.question_type === 'MCQ'
                ? 0
                : Math.max(0, Math.round(q.marks * (linesPerMark ?? 2)));
            const currentLines = isOverridden
              ? questionLineOverrides[qId]
              : defaultLines;
            const isRtl = isRtlText(q.question_text);

            return (
              <div key={q.question_id || idx} className="space-y-3 break-inside-avoid">
                {(q as any).case_study_passage && (
                  <div
                    className={`p-3.5 mb-2 rounded-card bg-sky-50 border-l-4 border-sky-600 text-xs text-ink/85 italic leading-relaxed break-words [overflow-wrap:anywhere] ${
                      isRtl ? 'border-l-0 border-r-4 text-right' : ''
                    }`}
                    dir={isRtl ? 'rtl' : 'ltr'}
                  >
                    <strong className="block not-italic font-heading font-semibold text-sky-900 mb-1">
                      {isRtl ? 'مطالعہ عبارت / CASE STUDY PASSAGE:' : 'CASE STUDY / COMPREHENSION PASSAGE:'}
                    </strong>
                    <MathText text={(q as any).case_study_passage} />
                  </div>
                )}
                <div
                  className={`flex justify-between items-baseline gap-4 ${isRtl ? 'flex-row-reverse text-right' : ''}`}
                  dir={isRtl ? 'rtl' : 'ltr'}
                >
                  <div className="text-sm font-medium leading-relaxed">
                    <span className={`font-bold ${isRtl ? 'ml-1.5' : 'mr-1.5'}`}>{idx + 1}.</span>
                    <MathText text={q.question_text} as="span" />
                  </div>
                  <span className="font-mono font-bold text-xs shrink-0 whitespace-nowrap">
                    [{q.marks} {q.marks === 1 ? 'Mark' : 'Marks'}]
                  </span>
                </div>

                {/* Diagram / Visual Asset Display */}
                {q.diagram && q.diagram.image_url && (
                  <div className="py-2.5 flex flex-col items-center justify-center px-5">
                    <img
                      src={resolveImageUrl(q.diagram.image_url)}
                      alt={q.diagram.title || 'Question Diagram'}
                      className="max-h-60 max-w-md object-contain border border-gray-300 rounded p-1"
                      onError={(e) => {
                        const currentSrc = (e.currentTarget as HTMLImageElement).src;
                        if (!currentSrc.includes(':8000') && q.diagram?.image_url?.startsWith('/')) {
                          (e.currentTarget as HTMLImageElement).src = `http://127.0.0.1:8000${q.diagram.image_url}`;
                        }
                      }}
                    />
                    {q.diagram.title && (
                      <span className="text-[11px] font-mono text-gray-600 mt-1 italic">
                        {cleanAcademicCaption(q.diagram.title)}
                      </span>
                    )}
                  </div>
                )}

                {/* MCQ Options Display */}
                {q.options && Object.keys(q.options).length > 0 && (
                  <div
                    className={`grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs ${isRtl ? 'pr-5 text-right' : 'pl-5'} pt-1`}
                    dir={isRtl ? 'rtl' : 'ltr'}
                  >
                    {Object.entries(q.options).map(([key, val]) => (
                      <div key={key} className={`flex items-baseline gap-1.5 ${isRtl ? 'flex-row-reverse' : ''}`}>
                        <span className="font-bold font-mono">({key})</span>
                        <MathText text={val} as="span" />
                      </div>
                    ))}
                  </div>
                )}

                {/* Lined writing space for answers */}
                {currentLines > 0 && (
                  <div className={`pt-2 space-y-3 ${isRtl ? 'pr-5' : 'pl-5'}`}>
                    {Array.from({ length: currentLines }).map((_, lIdx) => (
                      <div
                        key={lIdx}
                        className="h-4 border-b border-dashed border-gray-300 w-full"
                      />
                    ))}
                  </div>
                )}

                {/* Interactive Per-Question Line Stepper (Non-printed) */}
                {interactive && onOverrideChange && (
                  <div className="print:hidden flex flex-wrap items-center justify-between text-xs text-ink/60 bg-surface-muted/60 border border-border/80 rounded-card px-3 py-1.5 mt-2 gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-heading font-medium text-[11px] text-ink/70">
                        Answer lines:
                      </span>
                      <div className="flex items-center border border-border rounded-pill overflow-hidden bg-surface shadow-xs">
                        <button
                          type="button"
                          onClick={() =>
                            onOverrideChange(qId, Math.max(0, currentLines - 1))
                          }
                          className="px-2.5 py-0.5 hover:bg-surface-muted text-ink font-bold text-xs cursor-pointer select-none"
                          title="Decrease lines"
                        >
                          −
                        </button>
                        <span className="px-2 py-0.5 font-mono text-[11px] font-semibold text-ink bg-surface border-x border-border min-w-[55px] text-center">
                          {currentLines} {currentLines === 1 ? 'line' : 'lines'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOverrideChange(qId, currentLines + 1)}
                          className="px-2.5 py-0.5 hover:bg-surface-muted text-ink font-bold text-xs cursor-pointer select-none"
                          title="Increase lines"
                        >
                          +
                        </button>
                      </div>

                      {isOverridden && (
                        <span className="text-[10px] bg-forest/10 text-forest font-semibold px-2 py-0.5 rounded-pill border border-forest/20">
                          Custom
                        </span>
                      )}
                    </div>

                    {isOverridden && (
                      <button
                        type="button"
                        onClick={() => onOverrideChange(qId, defaultLines)}
                        className="text-[11px] font-heading font-medium text-ink/50 hover:text-ink underline cursor-pointer"
                      >
                        Reset to default ({defaultLines})
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* End of Examination Marker */}
      <div className="text-center font-mono text-[11px] text-gray-500 border-t border-black pt-6">
        *** END OF QUESTION PAPER • DO NOT WRITE BEYOND THIS LINE ***
      </div>
    </div>
  );
};

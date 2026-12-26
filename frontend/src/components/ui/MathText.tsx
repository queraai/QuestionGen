import React, { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
// @ts-ignore - KaTeX mhchem chemical equation extension
import 'katex/dist/contrib/mhchem';
import { ChemicalStructure } from './ChemicalStructure';
import { CladogramTree } from './CladogramTree';
import { GeographyMapWork } from './GeographyMapWork';
import {
  MATH_DELIMITER_SPLIT_RE,
  cleanLatexFormula,
  sanitizeLatexText,
} from '../../utils/latexSanitizer';

interface MathTextProps {
  text: string;
  className?: string;
  as?: 'span' | 'div' | 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'label';
  block?: boolean;
  dir?: 'auto' | 'ltr' | 'rtl';
}

const ESCAPED_DOLLAR_SENTINEL = '\u0000ESCDOLLAR\u0000';

/**
 * HTML entity escaper to guarantee zero unescaped HTML/XML injection into DOM.
 */
function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Safely render a LaTeX segment using KaTeX with HTML-escaped fallback.
 */
function renderKatexHtml(math: string, displayMode: boolean): string {
  const restored = math.replace(new RegExp(ESCAPED_DOLLAR_SENTINEL, 'g'), '\\$');
  try {
    const cleaned = cleanLatexFormula(restored);
    return katex.renderToString(cleaned, {
      displayMode,
      throwOnError: false,
      output: 'htmlAndMathml',
      strict: false,
      trust: false,
    });
  } catch (err) {
    console.warn('KaTeX rendering error:', err);
    return `<span class="katex-fallback font-mono text-xs">${escapeHtml(restored)}</span>`;
  }
}

/**
 * Parse a brace-balanced argument starting at `pos` (expects `{` at `pos`).
 * Returns the index immediately after the matching `}`, or -1 if unbalanced.
 */
function skipBalancedBraces(str: string, pos: number): number {
  if (str[pos] !== '{') return -1;
  let depth = 0;
  for (let i = pos; i < str.length; i++) {
    if (str[i] === '\\' && i + 1 < str.length) {
      i++;
      continue;
    }
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Match plain-text inverse trig (`Sin^-1`, `Cosec^-1`), **bold**, and line breaks
 * inside prose that has no LaTeX commands.
 */
function renderProseFormatting(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text) return [];
  const restored = text.replace(new RegExp(ESCAPED_DOLLAR_SENTINEL, 'g'), '$');

  // Split by **bold** and plain-text inverse trig (sin^-1 .. cosec^-1)
  const parts = restored.split(
    /(\*\*[^*]+?\*\*|\b(?:sin|cos|tan|cot|sec|cosec|csc)\^-1\b)/gi,
  );

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-bold">
          {renderWithLineBreaks(inner, `${keyPrefix}-bi-${idx}`)}
        </strong>
      );
    }

    const trigInvMatch = part.match(/^(sin|cos|tan|cot|sec|cosec|csc)\^-1$/i);
    if (trigInvMatch) {
      return (
        <span key={`${keyPrefix}-ti-${idx}`} className="whitespace-nowrap">
          {trigInvMatch[1]}
          <sup>-1</sup>
        </span>
      );
    }

    return (
      <React.Fragment key={`${keyPrefix}-p-${idx}`}>
        {renderWithLineBreaks(part, `${keyPrefix}-pl-${idx}`)}
      </React.Fragment>
    );
  });
}

function renderWithLineBreaks(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text.includes('\n')) return [text];
  const lines = text.split('\n');
  const out: React.ReactNode[] = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push(<br key={`${keyPrefix}-br-${i}`} />);
    if (line) out.push(line);
  });
  return out;
}

/**
 * Determine whether a non-delimited string looks purely like a standalone formula
 * (as opposed to an English sentence containing one inline LaTeX command).
 */
function isPureMathFragment(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  // Remove LaTeX commands and brace contents to inspect leftover prose words
  const stripped = trimmed
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/[0-9+\-*/=^_.,()\[\]|<>:;!?'"]/g, ' ')
    .trim();
  const words = stripped.split(/\s+/).filter((w) => /^[a-zA-Z]{2,}$/.test(w));
  return words.length <= 1;
}

/**
 * Extract and render inline un-delimited LaTeX commands (\frac{1}{2}, \ce{H2O},
 * \sqrt{3}, \alpha, etc.) and braced scripts (a_{32}, x^{2}) WITHOUT swallowing
 * adjacent English prose into KaTeX math mode.
 */
function renderMixedProseAndUndelimitedMath(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text) return [];

  if (isPureMathFragment(text) && (/\\[a-zA-Z]{2,}/.test(text) || /[a-zA-Z0-9)](\^\{[^}]+\}|_\{[^}]+\})/.test(text))) {
    const html = renderKatexHtml(text, false);
    return [
      <span
        key={`${keyPrefix}-pure`}
        className="katex-inline-wrapper inline-block align-baseline whitespace-normal"
        dangerouslySetInnerHTML={{ __html: html }}
      />,
    ];
  }

  const out: React.ReactNode[] = [];
  const cmdRe = /\\([a-zA-Z]{2,})|([a-zA-Z0-9)\]]+(?:[_^]\{[^{}]+\})+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let segCounter = 0;

  while ((match = cmdRe.exec(text)) !== null) {
    const start = match.index;
    if (start < lastIndex) continue;

    if (start > lastIndex) {
      out.push(
        ...renderProseFormatting(text.slice(lastIndex, start), `${keyPrefix}-t-${segCounter++}`),
      );
    }

    let end = cmdRe.lastIndex;
    if (match[1]) {
      // Consume optional [...] (e.g. \sqrt[3]{8}) and consecutive {...} args (e.g. \frac{1}{2}, \ce{H2O})
      let cursor = end;
      if (text[cursor] === '[') {
        const closeBracket = text.indexOf(']', cursor + 1);
        if (closeBracket !== -1 && closeBracket - cursor < 32) {
          cursor = closeBracket + 1;
        }
      }
      let argCount = 0;
      while (argCount < 3 && text[cursor] === '{') {
        const nextPos = skipBalancedBraces(text, cursor);
        if (nextPos === -1) break;
        cursor = nextPos;
        argCount++;
      }
      // Consume trailing simple ^... / _... attached directly to command (e.g., \sin^2, x_1)
      const tailScript = text.slice(cursor).match(/^(?:[_^](?:\{[^}]+\}|[a-zA-Z0-9+\-]+))+/);
      if (tailScript) {
        cursor += tailScript[0].length;
      }
      end = cursor;
      cmdRe.lastIndex = end;
    }

    const expr = text.slice(start, end);
    const html = renderKatexHtml(expr, false);
    out.push(
      <span
        key={`${keyPrefix}-u-${segCounter++}`}
        className="katex-inline-wrapper inline-block align-baseline whitespace-normal"
        dangerouslySetInnerHTML={{ __html: html }}
      />,
    );
    lastIndex = end;
  }

  if (lastIndex < text.length) {
    out.push(...renderProseFormatting(text.slice(lastIndex), `${keyPrefix}-tail`));
  }

  return out;
}

/**
 * Split a non-table, non-code text segment on math delimiters ($...$, $$...$$, \(...\), \[...\]).
 */
function renderMathAndProse(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text) return [];

  const tokens = text.split(MATH_DELIMITER_SPLIT_RE);

  return tokens.map((token, index) => {
    if (!token) return null;

    // Display math $$...$$
    if (token.startsWith('$$') && token.endsWith('$$') && token.length >= 4) {
      const math = token.slice(2, -2);
      const html = renderKatexHtml(math, true);
      return (
        <span
          key={`${keyPrefix}-md-${index}`}
          className="katex-block-wrapper block my-1.5 overflow-x-auto text-center whitespace-normal"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Display math \[...\]
    if (token.startsWith('\\[') && token.endsWith('\\]') && token.length >= 4) {
      const math = token.slice(2, -2);
      const html = renderKatexHtml(math, true);
      return (
        <span
          key={`${keyPrefix}-mdb-${index}`}
          className="katex-block-wrapper block my-1.5 overflow-x-auto text-center whitespace-normal"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Inline math $...$
    if (token.startsWith('$') && token.endsWith('$') && token.length >= 2) {
      const math = token.slice(1, -1);
      const html = renderKatexHtml(math, false);
      return (
        <span
          key={`${keyPrefix}-mi-${index}`}
          className="katex-inline-wrapper inline-block align-baseline whitespace-normal"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Inline math \(...\)
    if (token.startsWith('\\(') && token.endsWith('\\)') && token.length >= 4) {
      const math = token.slice(2, -2);
      const html = renderKatexHtml(math, false);
      return (
        <span
          key={`${keyPrefix}-mip-${index}`}
          className="katex-inline-wrapper inline-block align-baseline whitespace-normal"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Plain prose that may contain un-delimited LaTeX, bold, inverse trig, or line breaks
    if (/\\[a-zA-Z]{2,}|[a-zA-Z0-9)](\^\{[^}]+\}|_\{[^}]+\})/.test(token)) {
      return (
        <React.Fragment key={`${keyPrefix}-mx-${index}`}>
          {renderMixedProseAndUndelimitedMath(token, `${keyPrefix}-mx-${index}`)}
        </React.Fragment>
      );
    }

    return (
      <React.Fragment key={`${keyPrefix}-pr-${index}`}>
        {renderProseFormatting(token, `${keyPrefix}-pr-${index}`)}
      </React.Fragment>
    );
  });
}

/**
 * Render two-column "Match the Following" blocks (without Markdown pipes),
 * mirroring papers/docx_export.py `_parse_content_blocks`.
 */
function renderTextWithMatchTables(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text) return [];
  if (!text.includes('\n')) {
    return renderMathAndProse(text, keyPrefix);
  }

  const matchRowRe =
    /^\s*(\([a-zA-Z0-9ivxLCDM]+\)|[a-zA-Z0-9ivxLCDM]+[.)])\s*(.+?)\s{2,}(\([a-zA-Z0-9ivxLCDM]+\)|[a-zA-Z0-9ivxLCDM]+[.)])\s*(.+)$/;
  const hdrRe =
    /^\s*(?:Column|List|ستون|सूची)\s*([A-Za-z0-9IV]+|[I|1])\s{2,}(?:Column|List|ستون|सूची)\s*([A-Za-z0-9IV]+|[II|2])\s*$/i;

  const lines = text.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;
  let buffer: string[] = [];

  const flushBuffer = () => {
    if (buffer.length > 0) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-buf-${blockIdx++}`}>
          {renderMathAndProse(buffer.join('\n'), `${keyPrefix}-bufm-${blockIdx}`)}
        </React.Fragment>,
      );
      buffer = [];
    }
  };

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    const isHdr = hdrRe.test(trimmed);
    const startRow = isHdr ? i + 1 : i;

    if (
      (isHdr && startRow < lines.length && matchRowRe.test(lines[startRow].trim())) ||
      matchRowRe.test(trimmed)
    ) {
      let j = startRow;
      const rows: [string, string][] = [];
      while (j < lines.length) {
        const m = lines[j].trim().match(matchRowRe);
        if (!m) break;
        rows.push([`${m[1]} ${m[2].trim()}`, `${m[3]} ${m[4].trim()}`]);
        j++;
      }

      if (rows.length >= 2) {
        flushBuffer();
        let headers: [string, string] = ['Column I', 'Column II'];
        if (isHdr) {
          const hm = trimmed.match(hdrRe);
          if (hm) headers = [`Column ${hm[1]}`, `Column ${hm[2]}`];
        }
        nodes.push(
          <div
            key={`${keyPrefix}-match-${blockIdx++}`}
            className="overflow-x-auto my-3 block clear-both whitespace-normal"
          >
            <table className="min-w-full border-collapse border border-gray-300 text-xs text-left bg-white print:border-black">
              <thead className="bg-gray-100 print:bg-gray-100/90 border-b-2 border-gray-300 print:border-black font-heading font-bold text-gray-900">
                <tr>
                  <th className="border border-gray-300 print:border-black px-3 py-1.5 w-1/2">
                    <MathText text={headers[0]} as="span" />
                  </th>
                  <th className="border border-gray-300 print:border-black px-3 py-1.5 w-1/2">
                    <MathText text={headers[1]} as="span" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-gray-50/70 print:bg-transparent' : 'bg-white'}>
                    <td className="border border-gray-300 print:border-black px-3 py-1.5 align-top">
                      <MathText text={row[0]} as="span" />
                    </td>
                    <td className="border border-gray-300 print:border-black px-3 py-1.5 align-top">
                      <MathText text={row[1]} as="span" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        i = j;
        continue;
      }
    }

    buffer.push(lines[i]);
    i++;
  }

  flushBuffer();
  return nodes;
}

/**
 * Renders structured Markdown elements BEFORE math delimiter splitting so that:
 * - Code blocks with `$` (shell/PHP/JS/SMILES) are never treated as math
 * - Pipe-delimited Markdown tables containing `$...$` math cells stay intact
 * - Two-column Match-the-Following tables render cleanly
 */
function renderBlocksThenMath(text: string, keyPrefix: string): React.ReactNode[] {
  if (!text) return [];

  const parts = text.split(
    /(```[\s\S]*?```|`[^`\n]+?`|(?:(?:^|\n)[ \t]*\|[^\n]+\|[ \t]*(?:\r?\n[ \t]*\|(?:\s*:?-+:?\s*\|)+)+(?:\r?\n[ \t]*\|[^\n]+\|[ \t]*)+))/g,
  );

  return parts.map((part, pIdx) => {
    if (!part) return null;

    // Fenced code block ```...```
    if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
      const inner = part.slice(3, -3);
      const firstLineMatch = inner.match(/^([a-zA-Z0-9_-]+)\r?\n/);
      const lang = firstLineMatch ? firstLineMatch[1].toLowerCase() : '';
      const codeContent = lang ? inner.replace(/^[a-zA-Z0-9_-]+\r?\n/, '').trim() : inner.trim();

      if (lang === 'smiles' || lang === 'chemical') {
        return (
          <ChemicalStructure
            key={`${keyPrefix}-chem-${pIdx}`}
            smiles={codeContent}
            className="my-2 whitespace-normal"
          />
        );
      }

      if (lang === 'cladogram' || lang === 'taxonomy' || lang === 'tree') {
        return (
          <CladogramTree
            key={`${keyPrefix}-clado-${pIdx}`}
            content={codeContent}
            className="my-2 whitespace-normal"
          />
        );
      }

      if (lang === 'mapwork' || lang === 'map') {
        const lines = codeContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
        return (
          <GeographyMapWork
            key={`${keyPrefix}-map-${pIdx}`}
            features={lines.length > 0 ? lines : undefined}
            className="my-2 whitespace-normal"
          />
        );
      }

      return (
        <pre
          key={`${keyPrefix}-code-block-${pIdx}`}
          className="my-2 p-2.5 bg-gray-50 print:bg-gray-100/80 border border-gray-200 rounded font-mono text-xs overflow-x-auto whitespace-pre text-left block text-gray-900"
        >
          <code>{codeContent}</code>
        </pre>
      );
    }

    // Inline code `...`
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      const codeContent = part
        .slice(1, -1)
        .replace(new RegExp(ESCAPED_DOLLAR_SENTINEL, 'g'), '\\$');
      return (
        <code
          key={`${keyPrefix}-code-inline-${pIdx}`}
          className="px-1.5 py-0.5 bg-gray-100 print:bg-gray-100/90 border border-gray-200 rounded font-mono text-xs text-indigo-700 print:text-black font-semibold whitespace-normal"
        >
          {codeContent}
        </code>
      );
    }

    // Structured Markdown Table (Financial Journals, Ledgers, Accounting, Scientific Data)
    if (part.trim().startsWith('|') && part.includes('\n') && /\|(?:\s*:?-+:?\s*\|)+/.test(part)) {
      const lines = part.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length >= 2) {
        const parseRow = (line: string) => {
          const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
          return trimmed.split('|').map((c) => c.trim());
        };
        const headers = parseRow(lines[0]);
        const sepIdx = lines.findIndex((l, idx) => idx > 0 && /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/.test(l));
        const dataLines = sepIdx !== -1 ? lines.slice(sepIdx + 1) : lines.slice(1);
        const dataRows = dataLines.map(parseRow);

        const isJournal = headers.some((h) => /debit|credit|l\.?f\.?/i.test(h));
        const isLedger =
          headers.some((h) => /\b(dr|cr)\b/i.test(h)) ||
          (headers.length >= 6 && headers.filter((h) => /particulars/i.test(h)).length >= 2);

        return (
          <div key={`${keyPrefix}-table-${pIdx}`} className="overflow-x-auto my-3 block clear-both whitespace-normal">
            {isJournal && (
              <div className="text-[10px] font-mono font-bold tracking-wider text-forest print:text-black mb-1 uppercase">
                [FINANCIAL JOURNAL BOOK — 5-COLUMN FORMAT]
              </div>
            )}
            {isLedger && (
              <div className="text-[10px] font-mono font-bold tracking-wider text-forest print:text-black mb-1 uppercase">
                [T-ACCOUNT FINANCIAL LEDGER]
              </div>
            )}
            <table className="min-w-full border-collapse border border-gray-300 text-xs font-mono text-left bg-white print:border-black shadow-xs">
              <thead className="bg-gray-100 print:bg-gray-100/90 border-b-2 border-gray-300 print:border-black font-heading font-bold text-gray-900">
                <tr>
                  {headers.map((h, hIdx) => {
                    const isAmountCol = /debit|credit|amount|rs|balance|\(₹\)|\(rs\)/i.test(h);
                    return (
                      <th
                        key={hIdx}
                        className={`border border-gray-300 print:border-black px-3 py-1.5 ${
                          isAmountCol ? 'text-right' : 'text-center'
                        }`}
                      >
                        <MathText text={h} as="span" />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {dataRows.map((row, rIdx) => {
                  const isTotalRow = row.some((cell) => /total|balance\s*c\/d|balance\s*b\/d/i.test(cell));
                  return (
                    <tr
                      key={rIdx}
                      className={
                        isTotalRow
                          ? 'border-b-4 border-double border-gray-900 font-bold bg-gray-50 print:bg-transparent print:border-black'
                          : rIdx % 2 === 1
                          ? 'bg-gray-50/70 print:bg-transparent'
                          : 'bg-white'
                      }
                    >
                      {row.map((cell, cIdx) => {
                        const hName = headers[cIdx] || '';
                        const isAmountCol = /debit|credit|amount|rs|balance|\(₹\)|\(rs\)/i.test(hName);
                        return (
                          <td
                            key={cIdx}
                            className={`border border-gray-300 print:border-black px-3 py-1.5 align-middle ${
                              isAmountCol ? 'text-right font-mono' : 'text-left'
                            }`}
                          >
                            <MathText text={cell} as="span" />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      }
    }

    return (
      <React.Fragment key={`${keyPrefix}-txt-${pIdx}`}>
        {renderTextWithMatchTables(part, `${keyPrefix}-mt-${pIdx}`)}
      </React.Fragment>
    );
  });
}

/**
 * Unified academic text & math renderer with full PDF-export parity:
 * - Deterministic LaTeX sanitization (JSON escape healing, matrix row breaks,
 *   literal \n/\t, regional script splitting, naked envs, LLM typos, figure IDs)
 * - Inline & display KaTeX + mhchem (\ce{...}) for Chemistry
 * - Markdown pipe tables (Journal / Ledger / Scientific) & 2-col Match tables
 * - Fenced code blocks, inline code, SMILES chemical structures, Cladograms, Map Work
 * - Markdown **bold**, plain-text inverse trig (sin^-1), RTL direction support
 */
export const MathText: React.FC<MathTextProps> = ({
  text,
  className = '',
  as: Component = 'span',
  block = false,
  dir = 'auto',
}) => {
  const renderedContent = useMemo(() => {
    if (!text) return null;

    // Step 1: Apply all PDF/extraction sanitization rules (idempotent, skips code fences)
    const sanitized = sanitizeLatexText(String(text));

    // Fast path for completely plain text with no special syntax
    const hasDelimiters = /(\$\$[\s\S]*?\$\$|\$[^\$]+?\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\))/.test(sanitized);
    const hasLatexCommands = /\\[a-zA-Z]+|\^\{|_\{|\^-1\b/.test(sanitized);
    const hasCodeBlocks = /```|`[^`\n]+?`/.test(sanitized);
    const hasMarkdownTable = /\|[^\n]+\|/.test(sanitized);
    const hasMatchColumns = /\s{2,}(?:\([a-zA-Z0-9ivxLCDM]+\)|[a-zA-Z0-9ivxLCDM]+[.)])/.test(sanitized);
    const hasBold = /\*\*[^*]+?\*\*/.test(sanitized);
    const hasNewline = sanitized.includes('\n');

    if (
      !hasDelimiters &&
      !hasLatexCommands &&
      !hasCodeBlocks &&
      !hasMarkdownTable &&
      !hasMatchColumns &&
      !hasBold &&
      !hasNewline
    ) {
      return sanitized;
    }

    // Standalone display-mode block math string
    if (block && !hasDelimiters && hasLatexCommands && !hasCodeBlocks && !hasMarkdownTable) {
      const html = renderKatexHtml(sanitized, true);
      return (
        <div
          className="katex-display-container my-2 overflow-x-auto whitespace-normal"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Mask escaped literal dollars (\$) outside code fences before splitting blocks/delimiters
    const masked = sanitized.includes('```')
      ? sanitized
          .split(/(```[\s\S]*?```)/g)
          .map((seg, i) => (i % 2 === 1 ? seg : seg.replace(/\\\$/g, ESCAPED_DOLLAR_SENTINEL)))
          .join('')
      : sanitized.replace(/\\\$/g, ESCAPED_DOLLAR_SENTINEL);

    return renderBlocksThenMath(masked, 'mt');
  }, [text, block]);

  return (
    <Component className={className} dir={dir}>
      {renderedContent}
    </Component>
  );
};

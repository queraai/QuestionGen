/**
 * Shared academic LaTeX sanitization & RTL detection utilities.
 *
 * Mirrors ALL deterministic rules used in PDF paper extraction & export:
 * - generation/services/latex_validator.py (sanitize_latex_text)
 * - generation/services/llm_generation.py (_clean_latex_string)
 * - papers/docx_export.py (clean_latex)
 * - papers/pdf_export.py (_escape_and_format_plain)
 */

// Unicode blocks for Indic & RTL regional scripts that should never be swallowed
// inside raw $...$ math delimiters (outside \text{...}).
const REGIONAL_CHAR_CLASS =
  '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF' + // Arabic / Urdu
  '\\u0900-\\u097F' + // Devanagari (Hindi / Sanskrit / Marathi)
  '\\u0980-\\u09FF' + // Bengali
  '\\u0A80-\\u0AFF' + // Gujarati
  '\\u0B80-\\u0BFF' + // Tamil
  '\\u0C00-\\u0C7F' + // Telugu
  '\\u0C80-\\u0CFF' + // Kannada
  '\\u0D00-\\u0D7F'; // Malayalam

const REGIONAL_SCRIPT_RE = new RegExp(`[${REGIONAL_CHAR_CLASS}]+`);
const REGIONAL_SPLIT_RE = new RegExp(
  `([${REGIONAL_CHAR_CLASS}][${REGIONAL_CHAR_CLASS}\\s,.:;!?()\\-]*)`,
  'g',
);

export const RTL_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function isRtlText(text?: string | null): boolean {
  return Boolean(text && RTL_REGEX.test(text));
}

// Valid LaTeX command suffixes starting with \n (matched AFTER `\n`).
const VALID_N_SUFFIXES =
  'eq|e|u|abla|otin|ot|eg|atural|orm|subset|subseteq|' +
  'leftarrow|rightarrow|Leftarrow|Rightarrow|leftrightarrow|' +
  'exists|parallel|mid|geq|leq|gtr|less|i|warrow|earrow|' +
  'onumber|otag|ewline|ormalsize|oindent|ewtheorem';

// Valid LaTeX command suffixes starting with \t (matched AFTER `\t`).
const VALID_T_SUFFIXES =
  'ext|extbf|extit|exttt|extrm|extsf|extnormal|imes|heta|' +
  'o|au|an|anh|ilde|op|riangle|riangleq|ag|frac|herefore|' +
  'iny|oday|binom|hicksim|hickapprox|riangledown|riangleleft|riangleright';

const COLLIDING_PREFIX_CMDS =
  'Delta|Gamma|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|' +
  'angle|triangle|perp|parallel|vec|hat|bar';

const MATH_ENV_NAMES =
  'pmatrix|bmatrix|vmatrix|Vmatrix|matrix|Bmatrix|smallmatrix|' +
  'cases|aligned|align\\*?|array|split|gather\\*?|eqnarray\\*?';

const MATH_ENV_GLOBAL_RE = new RegExp(
  `(\\\\begin\\{(?:${MATH_ENV_NAMES})\\}[\\s\\S]*?\\\\end\\{(?:${MATH_ENV_NAMES})\\})`,
  'g',
);

// Matches delimited math blocks while skipping escaped \$
export const MATH_DELIMITER_SPLIT_RE =
  /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^\$]+?\$|\\\([\s\S]*?\\\))/g;

const LITERAL_N_RE = new RegExp(`(?<!\\\\)\\\\n(?!(?:${VALID_N_SUFFIXES})(?![a-zA-Z]))`, 'g');
const LITERAL_T_RE = new RegExp(`(?<!\\\\)\\\\t(?!(?:${VALID_T_SUFFIXES})(?![a-zA-Z]))`, 'g');
const CMD_GLUED_LABEL_RE = new RegExp(`\\\\(${COLLIDING_PREFIX_CMDS})([A-Z]{2,})\\b`, 'g');
const BROKEN_CARET_CMD_RE = /([+\-])\^(\\[a-zA-Z]+)/g;
const REGIONAL_BEFORE_MATH_RE = new RegExp(
  `([${REGIONAL_CHAR_CLASS}])(\\$|\\b[a-zA-Z]_(?:\\{[^}]+\\}|[0-9a-zA-Z]+)|\\\\[a-zA-Z]+)`,
  'g',
);
const MATH_END_BEFORE_REGIONAL_RE = new RegExp(
  `(\\$|\\\\end\\{[^}]+\\})([${REGIONAL_CHAR_CLASS}])`,
  'g',
);

const ESCAPED_DOLLAR_SENTINEL = '\u0000ESCDOLLAR\u0000';

/**
 * Restore real control-character collisions caused by JSON escape handling
 * (\t, \r, \x0c, \x08, \n before eq) without corrupting normal English words.
 */
function healCollapsedControlChars(s: string): string {
  let out = s;
  out = out.replace(/\t(?=ext|imes|heta|au|an|ilde|op|riangle|ag|tfrac)/g, '\\t');
  out = out.replace(/\r(?=\s*ightarrow|\s*ight|\s*ho|\s*angle|\s*eal|\s*oot|\s*eq)/g, '\\r');
  out = out.replace(/\x0c(?=rac|orall|lat|rown)/g, '\\f');
  out = out.replace(
    /\x08(?=eta|ar|inom|egin|f|mathbf|boldsymbol|mathbb|ullet|ot|ox|owtie|race|mod)/g,
    '\\b',
  );
  out = out.replace(/(?<![a-zA-Z0-9])\n(?=eq(?:[^a-zA-Z]|$))/g, '\\n');
  return out;
}

/**
 * Repair single-backslash matrix/multiline row breaks inside LaTeX environments.
 */
function healMatrixRowBreaks(s: string): string {
  return s.replace(MATH_ENV_GLOBAL_RE, (envContent) => {
    let fixed = envContent.replace(
      /(?<!\\)\\(?:\s+|\r?\n)(?=[&0-9a-zA-Z\-])/g,
      '\\\\ \n',
    );
    fixed = fixed.replace(
      /(\d+|[a-zA-Z]|[&])\s*\\(?![a-zA-Z\\])\s*(\d+|[a-zA-Z]|[&])/g,
      '$1 \\\\ $2',
    );
    return fixed;
  });
}

function fixLiteralEscapes(text: string): string {
  let s = text.replace(/\\r\\n/g, '\n');
  s = s.replace(LITERAL_N_RE, '\n');
  s = s.replace(LITERAL_T_RE, ' ');
  return s;
}

function fixCommonLlmTypos(text: string): string {
  let s = text.replace(BROKEN_CARET_CMD_RE, '$1$2');
  s = s.replace(CMD_GLUED_LABEL_RE, '\\$1 $2');
  return s;
}

/**
 * If a $...$ span illegally swallows regional-language prose (Gujarati, Hindi,
 * Sanskrit, Urdu, etc.) outside \text{...}, split it so math stays isolated and
 * prose renders cleanly in the regional font.
 */
function splitRegionalInsideMath(
  mathContent: string,
  delimOpen: string,
  delimClose: string,
): string {
  if (!REGIONAL_SCRIPT_RE.test(mathContent)) {
    return `${delimOpen}${mathContent}${delimClose}`;
  }

  const masked: string[] = [];
  const temp = mathContent.replace(/\\(?:text|mathrm|mathbf|operatorname)\{[^}]*\}/g, (match) => {
    const idx = masked.length;
    masked.push(match);
    return `\u0000MASK${idx}\u0000`;
  });

  if (!REGIONAL_SCRIPT_RE.test(temp)) {
    return `${delimOpen}${mathContent}${delimClose}`;
  }

  const parts = temp.split(REGIONAL_SPLIT_RE);
  const rebuilt: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      const prose = part.trim();
      if (prose) {
        rebuilt.push(` ${prose} `);
      }
    } else {
      let chunk = part.trim();
      if (chunk) {
        for (let m = 0; m < masked.length; m++) {
          chunk = chunk.replace(`\u0000MASK${m}\u0000`, masked[m]);
        }
        rebuilt.push(`${delimOpen}${chunk}${delimClose}`);
      }
    }
  }

  return rebuilt
    .join('')
    .replace(/\s+([,.:;!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
}

function wrapNakedMathEnvs(text: string): string {
  const parts = text.split(MATH_DELIMITER_SPLIT_RE);
  return parts
    .map((part, i) => {
      if (!part) return '';
      if (i % 2 === 1) return part;
      return part.replace(MATH_ENV_GLOBAL_RE, (m) => `$${m}$`);
    })
    .join('');
}

function fixRegionalMathSpacing(text: string): string {
  let s = text.replace(REGIONAL_BEFORE_MATH_RE, '$1 $2');
  s = s.replace(MATH_END_BEFORE_REGIONAL_RE, '$1 $2');
  return s;
}

/**
 * Strip raw internal diagram IDs like `fig_p30_vdiag_2` (mirrors pdf_export.py).
 */
export function stripInternalDiagramIds(text: string): string {
  return text.replace(/\s*\bfig_p\d+_[a-zA-Z0-9_]+\b\s*/g, ' ').replace(/ {2,}/g, ' ');
}

function sanitizeSegment(text: string): string {
  if (!text) return '';

  // Mask escaped literal dollars (\$) so delimiter splitting never pairs them.
  let s = text.replace(/\\\$/g, ESCAPED_DOLLAR_SENTINEL);

  s = healCollapsedControlChars(s);
  if (s.includes('\\begin{')) {
    s = healMatrixRowBreaks(s);
  }
  s = fixLiteralEscapes(s);
  s = fixCommonLlmTypos(s);
  s = stripInternalDiagramIds(s);

  if (s.includes('$') || s.includes('\\(') || s.includes('\\[')) {
    const tokens = s.split(MATH_DELIMITER_SPLIT_RE);
    s = tokens
      .map((tok, idx) => {
        if (!tok) return '';
        if (idx % 2 !== 1) return tok;
        if (tok.startsWith('$$') && tok.endsWith('$$') && tok.length >= 4) {
          return splitRegionalInsideMath(tok.slice(2, -2), '$$', '$$');
        }
        if (tok.startsWith('\\[') && tok.endsWith('\\]') && tok.length >= 4) {
          return splitRegionalInsideMath(tok.slice(2, -2), '\\[', '\\]');
        }
        if (tok.startsWith('\\(') && tok.endsWith('\\)') && tok.length >= 4) {
          return splitRegionalInsideMath(tok.slice(2, -2), '\\(', '\\)');
        }
        if (tok.startsWith('$') && tok.endsWith('$') && tok.length >= 2) {
          return splitRegionalInsideMath(tok.slice(1, -1), '$', '$');
        }
        return tok;
      })
      .join('');
  }

  if (s.includes('\\begin{')) {
    s = wrapNakedMathEnvs(s);
  }

  s = fixRegionalMathSpacing(s);

  // Restore escaped dollars after all delimiter processing
  return s.replace(new RegExp(ESCAPED_DOLLAR_SENTINEL, 'g'), '\\$');
}

/**
 * Full idempotent sanitizer matching PDF extraction + export rules.
 * Skips fenced code blocks (python, smiles, cladogram, mapwork, etc.) untouched.
 */
export function sanitizeLatexText(text: string): string {
  if (!text || typeof text !== 'string') return text || '';

  if (text.includes('```')) {
    const segments = text.split(/(```[\s\S]*?```)/g);
    return segments
      .map((seg, idx) => (idx % 2 === 1 ? seg : sanitizeSegment(seg)))
      .join('');
  }

  return sanitizeSegment(text);
}

/**
 * Clean an isolated math formula right before passing to KaTeX.
 * Safe against double-escaping `\ce{` -> `\\ce{` or corrupting English words.
 */
export function cleanLatexFormula(formula: string): string {
  if (!formula) return '';
  // Heal collapsed control chars BEFORE .trim() so leading \t/\r/\x0c/\x08 are preserved for recovery!
  let s = healCollapsedControlChars(formula).trim();
  if (s.includes('\\begin{')) {
    s = healMatrixRowBreaks(s);
  }

  // Repair unescaped mhchem \ce{...} WITHOUT double-escaping already-valid \ce{
  s = s.replace(/(?<!\\)\bce\{/g, '\\ce{');

  // Normalize reaction arrows and typographic dashes
  s = s.replace(/→/g, '\\rightarrow ').replace(/⇌/g, '\\rightleftharpoons ');
  s = s.replace(/[–—]/g, '-');

  // Fix OCR pipe mistaken for closing bracket in intervals/matrices
  s = s.replace(/\|(\s*\\?(?:left)?\s*\()/g, ']$1');
  s = s.replace(/\|(?=\s*[+\-=→\\])/g, ']');

  // Clean trailing OCR equation labels (e.g., \qquad (1))
  s = s.replace(/\\mathrm\{[q\s]*quad\s*\([0-9.]+\)\s*\}\s*\\right\)?\s*$/i, '');
  s = s.replace(/\\[q]?quad\s*\([0-9.]+\s*\\right\)?\s*$/i, '');
  s = s.replace(/\\[q]?quad\s*\([0-9.]+\)\s*$/i, '');

  // Fix stray -^\sin typo if formula passed directly
  s = s.replace(BROKEN_CARET_CMD_RE, '$1$2');
  s = s.replace(CMD_GLUED_LABEL_RE, '\\$1 $2');

  return s;
}

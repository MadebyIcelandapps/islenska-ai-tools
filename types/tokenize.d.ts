export type DocumentFormat = "plain" | "markdown" | "html";

export type TokenKind =
  | "word"
  | "compound-hyphen"
  | "word-prefix"
  | "abbrev"
  | "number"
  | "ordinal"
  | "date"
  | "clock"
  | "quote-open"
  | "quote-close"
  | "quote-open-en"
  | "quote-close-en"
  | "dash"
  | "punct"
  | "symbol";

export interface TokenLineCol {
  line: number;
  col: number;
}

export interface MaskedSpan {
  kind: string;
  start: number;
  end: number;
  isHardBoundary: boolean;
}

export interface Token {
  id: number;
  sentenceId: number;
  paragraphId: number;
  kind: TokenKind;
  raw: string;
  lower: string;
  folded: string;
  start: number;
  end: number;
  line: number;
  col: number;
  endLine: number;
  endCol: number;
  hasSpaceBefore: boolean;
  hasNewlineBefore: boolean;
  hasHardBoundaryBefore: boolean;
  isCapitalized: boolean;
  isAllCaps: boolean;
  hasIcelandicLetter: boolean;
  isAsciiIcelandicCandidate: boolean;
  value?: number | string;
  rawFormat?: string;
  parts?: string[];
}

export interface SentenceSpan {
  id: number;
  paragraphId: number;
  start: number;
  end: number;
  tokenStart: number;
  tokenEnd: number;
  raw: string;
  lang: "is" | "da" | "en" | "unknown";
  langScore: { is: number; da: number; en: number };
  wordCount: number;
  hasAsciiIcelandic: boolean;
  inQuote: boolean;
}

export interface ParagraphSpan {
  id: number;
  start: number;
  end: number;
  sentenceStart: number;
  sentenceEnd: number;
}

export interface TokenizedDocument {
  text: string;
  maskedText: string;
  format: DocumentFormat;
  lineStarts: number[];
  maskedSpans: MaskedSpan[];
  tokens: Token[];
  sentences: SentenceSpan[];
  paragraphs: ParagraphSpan[];
  offsetToLineCol(index: number): TokenLineCol;
}

export interface TokenizeOptions {
  format?: DocumentFormat | "auto";
  fileName?: string;
  maskEmailQuotes?: boolean;
}

export function foldWord(word: string): string;
export function buildLineStarts(text: string): number[];
export function offsetToLineCol(lineStarts: readonly number[], index: number): TokenLineCol;
export function maskDocument(
  text: string,
  options?: TokenizeOptions,
): { maskedText: string; maskedSpans: MaskedSpan[]; format: DocumentFormat };
export function tokenize(text: string, options?: TokenizeOptions): TokenizedDocument;

export type DetectedLanguage = "is" | "da" | "en" | "unknown";
export type ExpectedLanguage = "is" | "da" | "en";

export interface LanguageScore {
  is: number;
  da: number;
  en: number;
}

export interface LanguageDetection {
  lang: DetectedLanguage;
  score: LanguageScore;
}

export interface ForeignSentence extends LanguageDetection {
  sentence: string;
}

export interface ForeignSentenceOptions {
  minWords?: number;
}

export function detectLanguage(text: string): LanguageDetection;
export function foreignSentences(
  text: string,
  expected: ExpectedLanguage | (string & {}),
  options?: ForeignSentenceOptions,
): ForeignSentence[];

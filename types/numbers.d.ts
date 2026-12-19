export interface ExtractedDate {
  raw: string;
  day: number;
  month: number;
  year: number | null;
  key: string;
  monthDay: string;
  index: number;
  end: number;
}

export interface ExtractedNumber {
  raw: string;
  value: number | string;
  index: number;
}

export interface UntracedNumbersOptions {
  allowUpTo?: number;
  allow?: ReadonlyArray<string | number>;
}

export function extractDates(text: string): ExtractedDate[];
export function extractNumbers(text: string): ExtractedNumber[];
export function untracedNumbers(
  reply: string,
  sources: ReadonlyArray<string | null | undefined>,
  options?: UntracedNumbersOptions,
): ExtractedNumber[];

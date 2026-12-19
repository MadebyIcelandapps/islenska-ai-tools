export * from "./declension.js";
export * from "./style.js";
export * from "./evals.js";
export * from "./scoreboard.js";
export * from "./language.js";
export * from "./numbers.js";

export interface LineCol {
  line: number;
  column: number;
}

export const LB: string;
export const RB: string;

export function escapeRe(s: string): string;
export function maskAddresses(text: string): string;
export function visibleText(fileName: string | undefined, text: string): string;
export function lineCol(text: string, index: number): LineCol;
export function lineAt(text: string, index: number): string;
export function keepCase(from: string, to: string): string;

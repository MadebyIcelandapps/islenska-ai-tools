import type { BridgeAdapter } from "./pipeline.js";

export const BIN_API_BASE: string;
export const BIN_ATTRIBUTION: string;

export interface BinWordEntry {
  lemma: string;
  wordClass: string;
  gender: "kk" | "kvk" | "hk" | null;
  forms: {
    sgIndef: Record<string, string>;
    sgDef: Record<string, string>;
    plIndef: Record<string, string>;
    plDef: Record<string, string>;
  };
}

export interface BinLookupResult {
  ok: boolean;
  disabled?: boolean;
  aborted?: boolean;
  cached?: boolean;
  word: string;
  entries: BinWordEntry[];
  attribution: string;
  error?: string;
}

export interface BinLookupOptions {
  allowExternalData?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal | null;
}

export interface BinAdapterOptions {
  allowExternalData?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxEntries?: number;
  maxCacheEntries?: number;
  ttlMs?: number;
  cacheTtlMs?: number;
  maxConcurrency?: number;
  maxWordsPerRun?: number;
  maxLookupsPerDoc?: number;
  knownLookup?: ((word: string) => boolean) | null;
}

export interface BinApiAdapter extends BridgeAdapter {
  attribution: string;
  enabled: boolean;
  lookupWord(word: string, signal?: AbortSignal | null): Promise<BinLookupResult>;
  lookup(word: string, signal?: AbortSignal | null): Promise<BinLookupResult>;
  clearCache(): void;
}

export function lookupBinWord(word: string, options?: BinLookupOptions): Promise<BinLookupResult>;
export function createBinApiAdapter(options?: BinAdapterOptions): BinApiAdapter;

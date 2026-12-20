// Offline-safe adapter registry and dry-run planner for Íslenska-Bench v2.
// Live paid execution is strictly blocked unless explicitly authorized with a verified budget cap.

import { canonicalJson, renderPromptV2, sha256Hex } from "./bench-v2.mjs";
import { estimateRunCost } from "./bench-cost.mjs";

export const TOKEN_PROBE_INSTRUCTION = "Reply OK.";

export const BENCH_ADAPTERS = Object.freeze({
  openai: Object.freeze({
    id: "openai",
    endpoint: "Responses API",
    capabilities: { systemRole: true, temperature0: true, seed: true, reasoningEffort: true, caching: true },
    render(c, opts = {}) {
      const p = renderPromptV2(c);
      return {
        model: opts.model,
        instructions: p.system,
        input: p.messages,
        max_output_tokens: opts.maxOutputTokens ?? 512,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      };
    },
    renderTokenProbe(text, opts = {}) {
      return {
        model: opts.model,
        instructions: TOKEN_PROBE_INSTRUCTION,
        input: [{ role: "user", content: text }],
        max_output_tokens: opts.maxOutputTokens ?? 8,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      };
    },
    usage(raw) {
      return {
        inputTotal: raw?.input_tokens ?? null,
        cachedRead: raw?.input_tokens_details?.cached_tokens ?? null,
        cacheWrite: null,
        outputTotal: raw?.output_tokens ?? null,
        reasoningSubset: raw?.output_tokens_details?.reasoning_tokens ?? null,
      };
    },
  }),
  anthropic: Object.freeze({
    id: "anthropic",
    endpoint: "Messages API",
    capabilities: { systemRole: true, temperature0: true, seed: false, reasoningEffort: true, caching: true },
    render(c, opts = {}) {
      const p = renderPromptV2(c);
      return {
        model: opts.model,
        system: p.system,
        messages: p.messages,
        max_tokens: opts.maxOutputTokens ?? 512,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
      };
    },
    renderTokenProbe(text, opts = {}) {
      return {
        model: opts.model,
        system: TOKEN_PROBE_INSTRUCTION,
        messages: [{ role: "user", content: text }],
        max_tokens: opts.maxOutputTokens ?? 8,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
      };
    },
    usage(raw) {
      return {
        inputTotal: raw?.input_tokens ?? null,
        cachedRead: raw?.cache_read_input_tokens ?? null,
        cacheWrite: raw?.cache_creation_input_tokens ?? null,
        outputTotal: raw?.output_tokens ?? null,
        reasoningSubset: null,
      };
    },
  }),
  gemini: Object.freeze({
    id: "gemini",
    endpoint: "generateContent",
    capabilities: { systemRole: true, temperature0: true, seed: true, reasoningEffort: true, caching: true },
    render(c, opts = {}) {
      const p = renderPromptV2(c);
      return {
        model: opts.model,
        systemInstruction: { parts: [{ text: p.system }] },
        contents: p.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          maxOutputTokens: opts.maxOutputTokens ?? 512,
          ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
          ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
        },
      };
    },
    renderTokenProbe(text, opts = {}) {
      return {
        model: opts.model,
        systemInstruction: { parts: [{ text: TOKEN_PROBE_INSTRUCTION }] },
        contents: [{ role: "user", parts: [{ text }] }],
        generationConfig: {
          maxOutputTokens: opts.maxOutputTokens ?? 8,
          ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
          ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
        },
      };
    },
    usage(raw) {
      return {
        inputTotal: raw?.promptTokenCount ?? null,
        cachedRead: raw?.cachedContentTokenCount ?? null,
        cacheWrite: null,
        outputTotal: raw?.candidatesTokenCount ?? null,
        reasoningSubset: raw?.thoughtsTokenCount ?? null,
      };
    },
  }),
  openrouter: Object.freeze({
    id: "openrouter",
    endpoint: "Pinned upstream route (fallback disabled)",
    capabilities: { systemRole: true, temperature0: true, seed: true, reasoningEffort: false, caching: false },
    render(c, opts = {}) {
      const p = renderPromptV2(c);
      return {
        model: opts.model,
        provider: { allow_fallbacks: false, ...(opts.route ? { only: [opts.route] } : {}) },
        messages: [{ role: "system", content: p.system }, ...p.messages],
        max_tokens: opts.maxOutputTokens ?? 512,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      };
    },
    renderTokenProbe(text, opts = {}) {
      return {
        model: opts.model,
        provider: { allow_fallbacks: false, ...(opts.route ? { only: [opts.route] } : {}) },
        messages: [
          { role: "system", content: TOKEN_PROBE_INSTRUCTION },
          { role: "user", content: text },
        ],
        max_tokens: opts.maxOutputTokens ?? 8,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      };
    },
    usage(raw) {
      return {
        inputTotal: raw?.prompt_tokens ?? null,
        cachedRead: null,
        cacheWrite: null,
        outputTotal: raw?.completion_tokens ?? null,
        reasoningSubset: null,
      };
    },
  }),
  ollama: Object.freeze({
    id: "ollama",
    endpoint: "Local chat API",
    capabilities: { systemRole: true, temperature0: true, seed: true, reasoningEffort: false, caching: false },
    render(c, opts = {}) {
      const p = renderPromptV2(c);
      return {
        model: opts.model,
        stream: false,
        messages: [{ role: "system", content: p.system }, ...p.messages],
        options: {
          num_predict: opts.maxOutputTokens ?? 512,
          ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
          ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
        },
      };
    },
    renderTokenProbe(text, opts = {}) {
      return {
        model: opts.model,
        stream: false,
        messages: [
          { role: "system", content: TOKEN_PROBE_INSTRUCTION },
          { role: "user", content: text },
        ],
        options: {
          num_predict: opts.maxOutputTokens ?? 8,
          ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
          ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
        },
      };
    },
    usage(raw) {
      return {
        inputTotal: raw?.prompt_eval_count ?? null,
        cachedRead: null,
        cacheWrite: null,
        outputTotal: raw?.eval_count ?? null,
        reasoningSubset: null,
      };
    },
  }),
  vllm: Object.freeze({
    id: "vllm",
    endpoint: "OpenAI-compatible local chat service",
    capabilities: { systemRole: true, temperature0: true, seed: true, reasoningEffort: false, caching: false },
    render(c, opts = {}) {
      const p = renderPromptV2(c);
      return {
        model: opts.model,
        messages: [{ role: "system", content: p.system }, ...p.messages],
        max_tokens: opts.maxOutputTokens ?? 512,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      };
    },
    renderTokenProbe(text, opts = {}) {
      return {
        model: opts.model,
        messages: [
          { role: "system", content: TOKEN_PROBE_INSTRUCTION },
          { role: "user", content: text },
        ],
        max_tokens: opts.maxOutputTokens ?? 8,
        ...(opts.temperatureMode === "default-omitted" ? {} : { temperature: opts.temperature ?? 0 }),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      };
    },
    usage(raw) {
      return {
        inputTotal: raw?.prompt_tokens ?? null,
        cachedRead: null,
        cacheWrite: null,
        outputTotal: raw?.completion_tokens ?? null,
        reasoningSubset: null,
      };
    },
  }),
});

function stripNonHashableConfigFields(config) {
  const clean = {};
  for (const [k, v] of Object.entries(config)) {
    if (k === "transport" || k === "dryRun" || k === "allowPaidCalls") continue;
    if (typeof v === "function" || v === undefined) continue;
    clean[k] = v;
  }
  return clean;
}

/**
 * Offline dry-run planner: validates adapters, checks unsupported options, computes hashes
 * and upper-bound USD/ISK costs with zero network calls and $0 spend.
 */
export function dryRunBenchV2(cases, tokenPairs, config) {
  if (!config || !Array.isArray(config.models) || !config.models.length) {
    throw new Error("dryRunBenchV2 requires config.models");
  }
  const unsupportedNotes = [];
  const renderedSampleHashes = {};

  for (const m of config.models) {
    const adapter = BENCH_ADAPTERS[m.provider];
    if (!adapter) throw new Error(`Unknown provider adapter "${m.provider}" for model "${m.id}"`);
    if (m.seed !== undefined && !adapter.capabilities.seed) {
      unsupportedNotes.push(`${m.id} (${m.provider}): seed parameter not supported by provider`);
    }
    if (cases.length > 0) {
      const sampleReq = adapter.render(cases[0], {
        model: m.id,
        maxOutputTokens: config.maxOutputTokens ?? 512,
        temperature: m.temperature ?? 0,
        temperatureMode: m.temperatureMode,
        seed: adapter.capabilities.seed ? m.seed : undefined,
        route: m.route,
      });
      renderedSampleHashes[m.id] = sha256Hex(canonicalJson(sampleReq));
    }
  }

  const costPlan = estimateRunCost(cases, tokenPairs, config);
  return {
    dryRun: true,
    liveCallsMade: 0,
    configHash: sha256Hex(canonicalJson(stripNonHashableConfigFields(config))),
    unsupportedNotes,
    renderedSampleHashes,
    ...costPlan,
  };
}

/**
 * Execution entry point for Íslenska-Bench v2.
 * Always defaults to dryRun: true. Non-dry-run paid execution requires explicit allowPaidCalls: true,
 * a verified budget cap covering worstCaseUSD, and a caller-supplied transport function.
 */
export async function runBenchV2(cases, tokenPairs, config = {}) {
  const dryRun = config.dryRun !== false;
  const plan = dryRunBenchV2(cases, tokenPairs, config);
  if (dryRun) return plan;

  if (config.allowPaidCalls !== true) {
    throw new Error("Live paid calls are blocked by default: set allowPaidCalls: true only after explicit budget approval.");
  }
  if (!Number.isFinite(config.budgetCapUSD) || config.budgetCapUSD <= 0) {
    throw new Error("Live paid calls require a positive budgetCapUSD.");
  }
  if (!plan.withinBudget) {
    throw new Error(
      `Estimated worst-case spend ($${plan.totals.worstCaseUSD}) exceeds budgetCapUSD ($${config.budgetCapUSD}).`,
    );
  }
  if (typeof config.transport !== "function") {
    throw new Error("Live execution requires an explicit caller-supplied transport(model, request, caseObj) function.");
  }

  const recordsByModel = {};
  const tokenPairBaselinesByModel = {};
  const tokenPairRecordsByModel = {};
  for (const m of config.models) {
    const adapter = BENCH_ADAPTERS[m.provider];
    const records = [];
    for (const c of cases) {
      const request = adapter.render(c, {
        model: m.id,
        maxOutputTokens: config.maxOutputTokens ?? 512,
        temperature: m.temperature ?? 0,
        temperatureMode: m.temperatureMode,
        seed: adapter.capabilities.seed ? m.seed : undefined,
        route: m.route,
      });
      const startedAtUTC = new Date().toISOString();
      const resp = await config.transport(m, request, c);
      const finishedAtUTC = new Date().toISOString();
      records.push({
        id: c.id,
        provider: m.provider,
        requestedModel: m.id,
        returnedModel: resp?.returnedModel ?? m.id,
        startedAtUTC,
        finishedAtUTC,
        status: resp?.status ?? "ok",
        reply: typeof resp?.reply === "string" ? resp.reply : "",
        replyHash: sha256Hex(String(resp?.reply ?? "")),
        usage: adapter.usage(resp?.rawUsage ?? {}),
      });
    }
    recordsByModel[m.id] = records;

    const pairRecords = [];
    const probeOpts = {
      model: m.id,
      maxOutputTokens: 8,
      temperature: m.temperature ?? 0,
      temperatureMode: m.temperatureMode,
      seed: adapter.capabilities.seed ? m.seed : undefined,
      route: m.route,
    };
    let baselineInputTokens = null;
    if (tokenPairs && tokenPairs.length > 0) {
      const baseReq = adapter.renderTokenProbe("", probeOpts);
      const baseStart = new Date().toISOString();
      const baseResp = await config.transport(m, baseReq, { kind: "token-pair-baseline" });
      const baseEnd = new Date().toISOString();
      const baseUsage = adapter.usage(baseResp?.rawUsage ?? {});
      if (Number.isFinite(baseUsage.inputTotal)) baselineInputTokens = baseUsage.inputTotal;
      tokenPairBaselinesByModel[m.id] = {
        provider: m.provider,
        requestedModel: m.id,
        returnedModel: baseResp?.returnedModel ?? m.id,
        startedAtUTC: baseStart,
        finishedAtUTC: baseEnd,
        status: baseResp?.status ?? "ok",
        instruction: TOKEN_PROBE_INSTRUCTION,
        usage: baseUsage,
      };
    }

    for (const pair of tokenPairs || []) {
      for (const lang of ["is", "en"]) {
        const request = adapter.renderTokenProbe(pair[lang], probeOpts);
        const startedAtUTC = new Date().toISOString();
        const resp = await config.transport(m, request, { kind: "token-pair", pair, lang });
        const finishedAtUTC = new Date().toISOString();
        const usage = adapter.usage(resp?.rawUsage ?? {});
        const netInputTokens =
          Number.isFinite(usage.inputTotal) && baselineInputTokens !== null
            ? Math.max(0, usage.inputTotal - baselineInputTokens)
            : null;
        pairRecords.push({
          pairId: pair.id,
          lang,
          provider: m.provider,
          requestedModel: m.id,
          returnedModel: resp?.returnedModel ?? m.id,
          startedAtUTC,
          finishedAtUTC,
          status: resp?.status ?? "ok",
          usage,
          baselineInputTokens,
          netInputTokens,
        });
      }
    }
    tokenPairRecordsByModel[m.id] = pairRecords;
  }

  return { dryRun: false, plan, recordsByModel, tokenPairBaselinesByModel, tokenPairRecordsByModel };
}

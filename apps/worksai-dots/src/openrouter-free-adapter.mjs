import crypto from "node:crypto";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_CHAT_COMPLETIONS_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_RESPONSES_URL = "https://openrouter.ai/api/v1/responses";
export const OPENROUTER_MESSAGES_URL = "https://openrouter.ai/api/v1/messages";
export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
export const OPENROUTER_DEFAULT_FREE_MODEL = "openrouter/free";
export const OPENROUTER_SECRET_NAME = "OPENROUTER_API_KEY";
export const OPENROUTER_PUBLIC_COPY_LABEL = "OpenRouter Free with eligible free models";
export const OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP = "2026-11-15T02:29:50Z";

// Verified live OpenRouter Free catalog snapshot re-verified 2026-11-15T02:29:50Z from GET https://openrouter.ai/api/v1/models
// Every model below is verified $0 across prompt, completion, request, image, web_search, and internal_reasoning,
// and supports /api/v1/chat/completions, /api/v1/responses, and /api/v1/messages.
export const VERIFIED_OPENROUTER_FREE_MODELS = Object.freeze([
  {
    id: "openrouter/free",
    name: "Free Models Router",
    family: "openrouter-router",
    reasoningFormat: "dynamic-router",
    context_length: 200000,
    max_completion_tokens: 32768,
    input_modalities: ["text", "image"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "logprobs", "max_completion_tokens",
      "max_tokens", "min_p", "presence_penalty", "reasoning", "reasoning_effort",
      "repetition_penalty", "response_format", "seed", "stop", "structured_outputs",
      "temperature", "tool_choice", "tools", "top_k", "top_logprobs", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "inclusionai/ling-3.2-flash:free",
    name: "InclusionAI: Ling 3.2 Flash (free)",
    family: "inclusionai-ling",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1048576,
    max_completion_tokens: 262144,
    input_modalities: ["text", "image"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "logprobs", "max_completion_tokens",
      "max_tokens", "min_p", "presence_penalty", "reasoning", "repetition_penalty",
      "response_format", "seed", "stop", "structured_outputs", "temperature",
      "tool_choice", "tools", "top_k", "top_logprobs", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "baidu/ernie-5.5-flash-preview:free",
    name: "Baidu: ERNIE 5.5 Flash Preview (free)",
    family: "baidu-ernie",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1024000,
    max_completion_tokens: 921600,
    input_modalities: ["text"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "reasoning_effort", "response_format", "seed",
      "stop", "structured_outputs", "temperature", "tool_choice", "tools", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "thinkingmachines/inkling-2-small:free",
    name: "Thinking Machines: Inkling 2 Small (free)",
    family: "thinkingmachines-inkling",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1048576,
    max_completion_tokens: 131072,
    input_modalities: ["text", "image"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "min_p", "presence_penalty", "reasoning", "reasoning_effort", "repetition_penalty",
      "seed", "stop", "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "liquid/lfm-3-1.7b:free",
    name: "LiquidAI: LFM3 1.7B (free)",
    family: "liquid-lfm",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 262144,
    max_completion_tokens: 8192,
    input_modalities: ["text"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "repetition_penalty", "response_format",
      "seed", "stop", "structured_outputs", "temperature", "tool_choice", "tools",
      "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "particle-ai/particle-1:free",
    name: "Particle AI: Particle 1 (free)",
    family: "particle-ai",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1048576,
    max_completion_tokens: 131072,
    input_modalities: ["text", "image"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "min_p", "presence_penalty", "reasoning", "reasoning_effort", "repetition_penalty",
      "response_format", "seed", "stop", "structured_outputs", "temperature",
      "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "recursive/flint-v1.0:free",
    name: "Recursive: Flint v1.0 (free)",
    family: "recursive-flint",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 262144,
    max_completion_tokens: 235929,
    input_modalities: ["text"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "min_p", "presence_penalty", "reasoning", "repetition_penalty", "seed",
      "stop", "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "nvidia/nemotron-3.5-super-vl:free",
    name: "NVIDIA: Nemotron 3.5 Super VL (free)",
    family: "nvidia-nemotron",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1000000,
    max_completion_tokens: 131072,
    input_modalities: ["text", "image", "video"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "repetition_penalty", "response_format",
      "seed", "stop", "structured_outputs", "temperature", "tool_choice", "tools",
      "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "dots-studio/dots-3-note-preview:free",
    name: "Dots Studio: Dots 3 Note Preview (free)",
    family: "dots-studio",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 512000,
    max_completion_tokens: 460800,
    input_modalities: ["text", "image"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "response_format", "seed", "stop",
      "structured_outputs", "temperature", "tool_choice", "tools", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "nvidia/nemotron-3.5-lightning:free",
    name: "NVIDIA: Nemotron 3.5 Lightning (free)",
    family: "nvidia-nemotron",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1000000,
    max_completion_tokens: 65536,
    input_modalities: ["text"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "repetition_penalty", "seed", "stop",
      "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "cohere/north-mini-code:free",
    name: "Cohere: North Mini Code (free)",
    family: "cohere-north",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 256000,
    max_completion_tokens: 64000,
    input_modalities: ["text"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "seed", "stop", "temperature", "tool_choice",
      "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b:free",
    name: "NVIDIA: Nemotron 3 Ultra 550B A55B (free)",
    family: "nvidia-nemotron",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 1000000,
    max_completion_tokens: 65536,
    input_modalities: ["text"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "reasoning_effort", "repetition_penalty",
      "seed", "stop", "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    name: "NVIDIA: Nemotron 3 Nano Omni 30B A3B Reasoning (free)",
    family: "nvidia-nemotron",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 256000,
    max_completion_tokens: 65536,
    input_modalities: ["text", "image", "audio", "video"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "presence_penalty", "reasoning", "repetition_penalty", "seed", "stop",
      "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "google/gemma-4-26b-a4b-it:free",
    name: "Google: Gemma 4 26B A4B (free)",
    family: "google-gemma",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 262144,
    max_completion_tokens: 32768,
    input_modalities: ["text", "image", "video"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "min_p", "presence_penalty", "reasoning", "repetition_penalty", "seed",
      "stop", "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  },
  {
    id: "google/gemma-4-31b-it:free",
    name: "Google: Gemma 4 31B (free)",
    family: "google-gemma",
    reasoningFormat: "openrouter-reasoning-v1",
    context_length: 262144,
    max_completion_tokens: 32768,
    input_modalities: ["text", "image", "video"],
    output_modalities: ["text"],
    supported_parameters: [
      "frequency_penalty", "include_reasoning", "max_completion_tokens", "max_tokens",
      "min_p", "presence_penalty", "reasoning", "repetition_penalty", "seed",
      "stop", "temperature", "tool_choice", "tools", "top_k", "top_p"
    ],
    supported_endpoints: ["/api/v1/chat/completions", "/api/v1/responses", "/api/v1/messages"],
    pricing: { prompt: "0", completion: "0", request: "0", image: "0", web_search: "0", internal_reasoning: "0" },
    retrievedAt: OPENROUTER_CATALOG_SNAPSHOT_TIMESTAMP
  }
]);

// Explicitly excluded models that appear in /api/v1/models with $0 fields or "free" in display descriptions
// but are NOT eligible text/multimodal free chat models (e.g., audio output previews without :free ID).
export const EXCLUDED_NON_FREE_ROUTER_MODELS = Object.freeze([
  {
    id: "google/lyria-3-pro-preview",
    reason: "Does not carry :free suffix and outputs audio/music only; never classified as an OpenRouter Free chat model."
  },
  {
    id: "google/lyria-3-clip-preview",
    reason: "Does not carry :free suffix and outputs audio/music clips only; excluded from OpenRouter Free chat catalog."
  }
]);

export function createDefaultOpenRouterPolicy() {
  return {
    activeProviderMode: "exaone_primary", // "exaone_primary" | "openrouter_free" | "workers_ai_only"
    publicCopyLabel: OPENROUTER_PUBLIC_COPY_LABEL,
    defaultFreeModel: OPENROUTER_DEFAULT_FREE_MODEL,
    allowedFreeModels: VERIFIED_OPENROUTER_FREE_MODELS.map(m => m.id),
    deniedFreeModels: [],
    allowPaidOpenRouterModels: false, // Hard invariant: never allow paid models under OpenRouter Free
    allowCrossProviderFallbackFromOpenRouterFree: false, // Never silently fall back to EXAONE or Workers AI when OpenRouter Free is selected
    dataCollectionPolicy: "allow", // "allow" | "deny"
    requireZeroDataRetention: false,
    strictPrivacyFreeProviderAvailable: true, // When explicitly set false by owner policy, blocks locally before network transmission
    allowIntraFreeRouterFallbacks: true, // Allows openrouter/free to fall back across eligible $0 :free models only
    disablePaidPluginsAndWebSearch: true,
    upstreamFreeRpmLimit: 20, // OpenRouter free tier limit: 20 RPM
    upstreamFreeDailyLimit: 50, // 50 requests/day (<$10 credits) or 1000/day (>=$10 credits)
    hasTenDollarCredits: false,
    perUserRpmLimit: 10,
    maxAbortedStreamsPerMinute: 3, // Prevents repeated client stream cancellation from abusing free capacity
    maxConcurrentRequestsPerAccount: 3,
    ttfbTimeoutMs: 10000,
    streamTotalTimeoutMs: 45000,
    catalogTtlMs: 300000, // 5 minutes fresh cache TTL
    catalogMaxStaleMs: 3600000 // 1 hour max stale grace window
  };
}

/**
 * Validates whether a candidate model entry from OpenRouter's /api/v1/models is strictly free ($0 across all pricing fields)
 * and has an eligible ID ("openrouter/free" or ending in ":free").
 * Never classifies a model as free merely because its display name contains "free".
 */
export function isStrictlyEligibleFreeCatalogEntry(entry) {
  if (!entry || typeof entry !== "object") return false;
  const id = String(entry.id || "").trim();
  if (!id) return false;
  if (id !== OPENROUTER_DEFAULT_FREE_MODEL && !id.endsWith(":free")) {
    return false;
  }
  const outModalities = entry.architecture?.output_modalities || entry.output_modalities || ["text"];
  if (!Array.isArray(outModalities) || !outModalities.includes("text")) {
    return false;
  }
  const pricing = entry.pricing;
  if (!pricing || typeof pricing !== "object") return false;
  const priceFields = ["prompt", "completion", "request", "image", "web_search", "internal_reasoning"];
  for (const field of priceFields) {
    if (pricing[field] !== undefined && pricing[field] !== null) {
      const num = Number(pricing[field]);
      if (!Number.isFinite(num) || num !== 0) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Evaluates catalog cache freshness and handles stale-catalog behavior safely:
 * - Within `catalogTtlMs` (5m): `catalogState = "fresh"`
 * - Between `catalogTtlMs` and `catalogMaxStaleMs` (1h): `catalogState = "stale_within_grace"`
 * - Beyond `catalogMaxStaleMs` (1h): `catalogState = "stale_expired"` — only `openrouter/free` (which delegates live free-model verification to OpenRouter's router) is permitted until the catalog refreshes.
 */
export function evaluateCatalogCacheFreshness(catalogCache = {}, policy = createDefaultOpenRouterPolicy(), nowMs = Date.now()) {
  const lastRefreshedMs = Number(catalogCache.lastRefreshedMs || nowMs);
  const ageMs = Math.max(0, nowMs - lastRefreshedMs);
  const ttlMs = Number(policy.catalogTtlMs || 300000);
  const maxStaleMs = Number(policy.catalogMaxStaleMs || 3600000);

  if (ageMs <= ttlMs) {
    return { state: "fresh", ageMs, isExpired: false, allowExplicitCatalogModels: true };
  }
  if (ageMs <= maxStaleMs) {
    return { state: "stale_within_grace", ageMs, isExpired: false, allowExplicitCatalogModels: true };
  }
  return { state: "stale_expired", ageMs, isExpired: true, allowExplicitCatalogModels: false };
}

/**
 * Validates a requested model ID against the bounded verified catalog, cache freshness, and owner policy.
 */
export function validateOpenRouterFreeModelRequest(
  requestedModelId,
  catalogModels = VERIFIED_OPENROUTER_FREE_MODELS,
  policy = createDefaultOpenRouterPolicy(),
  catalogFreshness = { state: "fresh", allowExplicitCatalogModels: true }
) {
  const modelId = String(requestedModelId || policy.defaultFreeModel || OPENROUTER_DEFAULT_FREE_MODEL).trim();

  if (!modelId) {
    return {
      ok: false,
      status: 400,
      errorCode: "EMPTY_MODEL_ID",
      error: "Model identifier cannot be empty."
    };
  }

  // Check if someone passed a display name containing "free" instead of a canonical model ID
  if (!modelId.includes("/") || /\s/.test(modelId)) {
    return {
      ok: false,
      status: 400,
      errorCode: "DISPLAY_NAME_NOT_SUFFICIENT_FOR_FREE_TIER",
      error: `Model '${modelId}' is not a canonical OpenRouter Free ID. Display names containing 'free' are never accepted; use 'openrouter/free' or a verified '<provider>/<slug>:free' ID.`
    };
  }

  // Must be openrouter/free or end with :free
  if (modelId !== OPENROUTER_DEFAULT_FREE_MODEL && !modelId.endsWith(":free")) {
    return {
      ok: false,
      status: 403,
      errorCode: "PAID_MODEL_FORBIDDEN_ON_FREE_ROUTE",
      error: `Model '${modelId}' is not a free OpenRouter model. Only 'openrouter/free' or verified ':free' models with $0 pricing are permitted on the OpenRouter Free route.`
    };
  }

  // If the catalog cache has expired beyond maxStaleMs and could not be refreshed, only allow the canonical router 'openrouter/free'
  if (catalogFreshness && catalogFreshness.allowExplicitCatalogModels === false && modelId !== OPENROUTER_DEFAULT_FREE_MODEL) {
    return {
      ok: false,
      status: 503,
      errorCode: "STALE_FREE_CATALOG_EXPLICIT_MODEL_BLOCKED",
      error: `The cached OpenRouter Free model catalog has expired and could not be refreshed. Use '${OPENROUTER_DEFAULT_FREE_MODEL}' or refresh the catalog before selecting explicit ':free' model '${modelId}'.`
    };
  }

  // Must exist in the verified catalog (blocks appending :free to arbitrary paid models like openai/gpt-4o:free)
  const catalogEntry = (Array.isArray(catalogModels) ? catalogModels : VERIFIED_OPENROUTER_FREE_MODELS).find(m => m.id === modelId);
  if (!catalogEntry) {
    return {
      ok: false,
      status: 403,
      errorCode: "UNVERIFIED_OR_FAKE_FREE_MODEL_ID",
      error: `Model '${modelId}' does not exist in the verified OpenRouter Free catalog. Appending ':free' to paid or unverified model IDs is forbidden.`
    };
  }

  // Double-check $0 pricing invariant across all fields
  if (!isStrictlyEligibleFreeCatalogEntry(catalogEntry)) {
    return {
      ok: false,
      status: 403,
      errorCode: "NON_ZERO_PRICING_IN_CATALOG",
      error: `Model '${modelId}' failed the strict $0 pricing verification check.`
    };
  }

  // Check owner allow/deny policy
  if (Array.isArray(policy.deniedFreeModels) && policy.deniedFreeModels.includes(modelId)) {
    return {
      ok: false,
      status: 403,
      errorCode: "MODEL_DENIED_BY_OWNER_POLICY",
      error: `Model '${modelId}' is currently disabled by the WorksAI owner policy.`
    };
  }
  if (Array.isArray(policy.allowedFreeModels) && policy.allowedFreeModels.length > 0 && !policy.allowedFreeModels.includes(modelId)) {
    return {
      ok: false,
      status: 403,
      errorCode: "MODEL_NOT_IN_OWNER_ALLOWLIST",
      error: `Model '${modelId}' is not enabled in the WorksAI owner allowlist.`
    };
  }

  return {
    ok: true,
    status: 200,
    modelId,
    catalogEntry,
    catalogState: catalogFreshness?.state || "fresh"
  };
}

/**
 * Inspects request payload for paid OpenRouter plugins or server-side tools (such as web_search)
 * that could incur non-zero charges even on a :free model.
 */
export function guardAgainstPaidPluginsAndTools(body = {}) {
  if (!body || typeof body !== "object") return { ok: true };
  if (Array.isArray(body.plugins) && body.plugins.length > 0) {
    return {
      ok: false,
      status: 403,
      errorCode: "PAID_OPENROUTER_PLUGIN_FORBIDDEN",
      error: "OpenRouter plugins (such as web search or PDF parsing plugins that may incur per-request charges) are disabled on the OpenRouter Free route."
    };
  }
  if (body.web_search_options || body.enable_web_search === true) {
    return {
      ok: false,
      status: 403,
      errorCode: "PAID_WEB_SEARCH_OPTION_FORBIDDEN",
      error: "Paid server-side web_search_options are disabled on the OpenRouter Free route."
    };
  }
  if (Array.isArray(body.tools)) {
    for (const t of body.tools) {
      const toolType = String(t?.type || "").toLowerCase();
      const toolName = String(t?.function?.name || t?.name || "").toLowerCase();
      if (toolType.startsWith("openrouter:") || toolName.startsWith("openrouter:") || toolType === "web_search" || toolType === "web_search_preview") {
        return {
          ok: false,
          status: 403,
          errorCode: "PAID_SERVER_TOOL_FORBIDDEN",
          error: `Server-side tool '${toolName || toolType}' is forbidden on the strict $0 OpenRouter Free route.`
        };
      }
    }
  }
  return { ok: true };
}

/**
 * Resolves the reasoning format family for a model ID or reasoning_details block.
 */
export function inferReasoningFormatFamily(modelId = "", explicitFormat = "") {
  const fmt = String(explicitFormat || "").trim().toLowerCase();
  if (fmt) return fmt;
  const m = String(modelId || "").toLowerCase();
  if (m.startsWith("anthropic/")) return "anthropic-claude-v1";
  if (m.startsWith("openai/")) return "openai-responses-v1";
  if (m.startsWith("google/")) return "google-gemini-v1";
  return "openrouter-reasoning-v1";
}

/**
 * Validates and normalizes multi-turn reasoning continuity on Chat Completions messages (Gap 1C Hardened):
 * - Preserves assistant `reasoning_details` array unmodified ONLY when continuing on a compatible model and format.
 * - If the model switched (or if any reasoning block is incompatible in format/protocol), strips ALL opaque reasoning blocks
 *   (encrypted, summary, text, signatures, and protocol-specific fields — never stripping only encrypted blocks while leaking plain reasoning/signatures!)
 *   and rebuilds the turn strictly from ordinary authorized conversation content (`user`, `assistant` visible `content` / `tool_calls`, `tool` results),
 *   recording `continuityPreserved: false` and `reasoningContinuityStatus: "restarted_clean_context_due_to_model_switch"`.
 */
export function prepareChatCompletionsMessagesWithReasoningContinuity(rawMessages = [], targetModelId = OPENROUTER_DEFAULT_FREE_MODEL, sessionContext = {}) {
  const previousModelId = sessionContext.lastResolvedModelId || null;
  const targetFamily = inferReasoningFormatFamily(
    targetModelId === OPENROUTER_DEFAULT_FREE_MODEL ? (previousModelId || "") : targetModelId,
    sessionContext.expectedReasoningFormat || ""
  );

  // Determine whether the model switched across turns
  const explicitModelSwitch = Boolean(
    previousModelId &&
    targetModelId !== OPENROUTER_DEFAULT_FREE_MODEL &&
    targetModelId !== previousModelId
  );

  let continuityStatus = "clean_initial_turn";
  let continuityPreserved = true;
  let strippedIncompatibleCount = 0;
  let preservedReasoningCount = 0;

  const normalizedMessages = [];

  for (const msg of rawMessages) {
    const role = String(msg?.role || "user").toLowerCase();
    if (role === "assistant") {
      const hasToolCalls = Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0;
      const outMsg = {
        role: "assistant",
        content: msg.content === null && hasToolCalls ? null : String(msg.content ?? "")
      };
      if (hasToolCalls) {
        outMsg.tool_calls = msg.tool_calls.map(tc => ({
          id: String(tc.id || ""),
          type: "function",
          function: {
            name: String(tc.function?.name || ""),
            arguments: typeof tc.function?.arguments === "string"
              ? tc.function.arguments
              : JSON.stringify(tc.function?.arguments || {})
          }
        }));
      }
      if (Array.isArray(msg.reasoning_details) && msg.reasoning_details.length > 0) {
        // Check whether the ENTIRE reasoning_details array is compatible with the target model
        const msgSourceModel = msg._resolvedModelId || previousModelId || targetModelId;
        const modelChanged = explicitModelSwitch || (
          msgSourceModel &&
          targetModelId !== OPENROUTER_DEFAULT_FREE_MODEL &&
          msgSourceModel !== targetModelId
        );

        let allBlocksCompatible = !modelChanged;
        if (allBlocksCompatible) {
          for (const detail of msg.reasoning_details) {
            if (!detail || typeof detail !== "object") {
              allBlocksCompatible = false;
              break;
            }
            const itemFormat = String(detail.format || "openrouter-reasoning-v1").toLowerCase();
            if (targetModelId !== OPENROUTER_DEFAULT_FREE_MODEL && itemFormat !== "openrouter-reasoning-v1" && itemFormat !== targetFamily) {
              allBlocksCompatible = false;
              break;
            }
          }
        }

        if (allBlocksCompatible) {
          // Preserve the entire reasoning_details array unmodified
          outMsg.reasoning_details = msg.reasoning_details;
          preservedReasoningCount += msg.reasoning_details.length;
        } else {
          // CRITICAL (Gap 1C): Strip ALL reasoning_details items (encrypted, summary, plain text, signatures)
          // and restart cleanly from ordinary authorized conversation content!
          strippedIncompatibleCount += msg.reasoning_details.length;
          continuityPreserved = false;
          continuityStatus = "restarted_clean_context_due_to_model_switch";
        }
      }
      normalizedMessages.push(outMsg);
    } else if (role === "tool") {
      normalizedMessages.push({
        role: "tool",
        tool_call_id: String(msg.tool_call_id || msg.id || "call_unknown"),
        content: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? {})
      });
    } else if (role === "user") {
      if (Array.isArray(msg.content)) {
        normalizedMessages.push({ role: "user", content: msg.content });
      } else {
        normalizedMessages.push({ role: "user", content: String(msg.content ?? "").slice(0, 32768) });
      }
    }
  }

  if (preservedReasoningCount > 0 && strippedIncompatibleCount === 0) {
    continuityStatus = "preserved_unmodified";
    continuityPreserved = true;
  }

  return {
    messages: normalizedMessages,
    reasoningContinuityStatus: continuityStatus,
    continuityPreserved,
    preservedReasoningCount,
    strippedIncompatibleCount
  };
}

/**
 * Builds the Provider Routing object for OpenRouter requests (Gap 1B Hardened):
 * - Clearly separates local policy enforcement from OpenRouter upstream router enforcement.
 * - Never allows a caller request to weaken an owner-configured strict privacy policy (`dataCollectionPolicy: "deny"` or `requireZeroDataRetention: true`).
 * - Includes strict policy fields on every outbound request and retry (`retriesPreserveStrictPolicy: true`).
 * - Only blocks locally before network transmission when the owner policy explicitly sets `strictPrivacyFreeProviderAvailable === false`;
 *   otherwise sends the strict `provider: { data_collection: "deny", zdr: true }` fields to OpenRouter so OpenRouter's live router enforces endpoint eligibility.
 */
export function buildOpenRouterProviderPreferences(policy = createDefaultOpenRouterPolicy(), requestOverrides = {}) {
  // Owner policy is a floor: callers can request stricter privacy ("deny" / zdr:true), but can NEVER weaken owner's "deny" or zdr:true!
  const ownerRequiresDeny = policy.dataCollectionPolicy === "deny";
  const ownerRequiresZdr = Boolean(policy.requireZeroDataRetention);

  if ((ownerRequiresDeny && requestOverrides.data_collection === "allow") || (ownerRequiresZdr && requestOverrides.zdr === false)) {
    return {
      ok: false,
      status: 403,
      enforcedBy: "local_owner_policy_guard",
      errorCode: "PRIVACY_POLICY_WEAKENING_FORBIDDEN",
      error: "Caller request cannot weaken the owner's configured data_collection='deny' or Zero Data Retention (zdr=true) policy."
    };
  }

  const effectiveDataCollection = (ownerRequiresDeny || requestOverrides.data_collection === "deny") ? "deny" : "allow";
  const effectiveZdr = Boolean(ownerRequiresZdr || requestOverrides.zdr === true);

  // Local fail-closed check when owner policy explicitly flags that no free provider is approved/available for strict ZDR
  if ((effectiveDataCollection === "deny" || effectiveZdr === true) && policy.strictPrivacyFreeProviderAvailable === false) {
    return {
      ok: false,
      status: 503,
      enforcedBy: "local_owner_policy_precheck",
      errorCode: "NO_ELIGIBLE_FREE_PROVIDER_FOR_PRIVACY_POLICY",
      error: "Local owner policy precheck blocked transmission: strictPrivacyFreeProviderAvailable is false while data_collection='deny' or zdr=true is required. Zero prompt bytes were transmitted."
    };
  }

  const providerObj = Object.freeze({
    allow_fallbacks: Boolean(policy.allowIntraFreeRouterFallbacks !== false),
    data_collection: effectiveDataCollection,
    ...(effectiveZdr ? { zdr: true } : {})
  });

  return {
    ok: true,
    provider: providerObj,
    privacyEnforcementMeta: {
      localOwnerPolicyFloorEnforced: true,
      upstreamRouterEnforcesEndpointEligibility: true,
      retriesPreserveStrictPolicy: true,
      effectiveDataCollection,
      effectiveZdr
    }
  };
}

/**
 * Normalizes OpenRouter token usage across all 3 API formats without double-counting `reasoning_tokens`.
 */
export function normalizeOpenRouterUsage(rawUsage, format = "chat_completions", fallbackPromptTokens = 0, estimatedStreamedOutputTokens = 0) {
  if (!rawUsage || typeof rawUsage !== "object") {
    return {
      usageAvailable: false,
      prompt_tokens: 0,
      completion_tokens: 0,
      reasoning_tokens: 0,
      total_tokens: 0,
      estimatedPromptTokens: fallbackPromptTokens,
      estimatedStreamedOutputTokens,
      estimatedTotalUnreportedTokens: fallbackPromptTokens + estimatedStreamedOutputTokens,
      reasoningIsSubsetOfCompletion: true,
      actualProviderCostMicros: 0
    };
  }

  if (format === "responses") {
    const promptTokens = Math.max(0, Math.trunc(Number(rawUsage.input_tokens ?? rawUsage.prompt_tokens ?? fallbackPromptTokens)));
    const completionTokens = Math.max(0, Math.trunc(Number(rawUsage.output_tokens ?? rawUsage.completion_tokens ?? 0)));
    const reasoningTokens = Math.max(0, Math.trunc(Number(
      rawUsage.output_tokens_details?.reasoning_tokens ??
      rawUsage.completion_tokens_details?.reasoning_tokens ??
      rawUsage.reasoning_tokens ??
      0
    )));
    const totalTokens = rawUsage.total_tokens !== undefined
      ? Math.max(0, Math.trunc(Number(rawUsage.total_tokens)))
      : (promptTokens + completionTokens);
    return {
      usageAvailable: true,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      reasoning_tokens: reasoningTokens,
      total_tokens: totalTokens,
      estimatedPromptTokens: promptTokens,
      estimatedStreamedOutputTokens: completionTokens,
      estimatedTotalUnreportedTokens: 0,
      reasoningIsSubsetOfCompletion: true,
      actualProviderCostMicros: 0
    };
  }

  if (format === "anthropic_messages") {
    const promptTokens = Math.max(0, Math.trunc(Number(rawUsage.input_tokens ?? rawUsage.prompt_tokens ?? fallbackPromptTokens)));
    const completionTokens = Math.max(0, Math.trunc(Number(rawUsage.output_tokens ?? rawUsage.completion_tokens ?? 0)));
    const reasoningTokens = Math.max(0, Math.trunc(Number(rawUsage.reasoning_tokens ?? 0)));
    const totalTokens = rawUsage.total_tokens !== undefined
      ? Math.max(0, Math.trunc(Number(rawUsage.total_tokens)))
      : (promptTokens + completionTokens);
    return {
      usageAvailable: true,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      reasoning_tokens: reasoningTokens,
      total_tokens: totalTokens,
      estimatedPromptTokens: promptTokens,
      estimatedStreamedOutputTokens: completionTokens,
      estimatedTotalUnreportedTokens: 0,
      reasoningIsSubsetOfCompletion: true,
      actualProviderCostMicros: 0
    };
  }

  // Default: Chat Completions format
  const promptTokens = Math.max(0, Math.trunc(Number(rawUsage.prompt_tokens ?? rawUsage.input_tokens ?? fallbackPromptTokens)));
  const completionTokens = Math.max(0, Math.trunc(Number(rawUsage.completion_tokens ?? rawUsage.output_tokens ?? 0)));
  const reasoningTokens = Math.max(0, Math.trunc(Number(
    rawUsage.completion_tokens_details?.reasoning_tokens ??
    rawUsage.reasoning_tokens ??
    0
  )));
  const totalTokens = rawUsage.total_tokens !== undefined
    ? Math.max(0, Math.trunc(Number(rawUsage.total_tokens)))
    : (promptTokens + completionTokens);

  return {
    usageAvailable: true,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    reasoning_tokens: reasoningTokens,
    total_tokens: totalTokens,
    estimatedPromptTokens: promptTokens,
    estimatedStreamedOutputTokens: completionTokens,
    estimatedTotalUnreportedTokens: 0,
    reasoningIsSubsetOfCompletion: true,
    actualProviderCostMicros: 0
  };
}

/**
 * Normalizes OpenRouter error payloads across Chat Completions, Responses API, and Anthropic Messages API.
 */
export function normalizeOpenRouterError(rawErrorBody, httpStatus = 502, headers = null) {
  let parsed = null;
  if (typeof rawErrorBody === "string") {
    try {
      parsed = JSON.parse(rawErrorBody);
    } catch {
      parsed = { error: { message: rawErrorBody } };
    }
  } else if (rawErrorBody && typeof rawErrorBody === "object") {
    parsed = rawErrorBody;
  }

  const errObj = parsed?.error || parsed?.response?.error || parsed || {};
  const rawMessage = String(errObj?.message || parsed?.message || `OpenRouter upstream HTTP ${httpStatus}`).slice(0, 360);
  const lowerMsg = rawMessage.toLowerCase();

  let errorType = String(
    errObj?.metadata?.error_type ||
    errObj?.error_type ||
    parsed?.error_type ||
    errObj?.type ||
    errObj?.code ||
    (httpStatus === 429
      ? "rate_limit_exceeded"
      : httpStatus === 401 || httpStatus === 403
      ? "auth_error"
      : (lowerMsg.includes("data policy") || lowerMsg.includes("zdr") || lowerMsg.includes("zero data retention"))
      ? "privacy_policy_no_matching_free_endpoint"
      : "provider_error")
  );

  const safeMessage = rawMessage
    .replace(/sk-or-v1-[a-zA-Z0-9_-]+/g, "[REDACTED_OPENROUTER_KEY]")
    .replace(/wai_sk_live_[a-f0-9]{64}/g, "[REDACTED_SCOPED_KEY]");

  let retryAfterSeconds = null;
  if (headers && typeof headers.get === "function") {
    const ra = headers.get("Retry-After") || headers.get("retry-after") || headers.get("x-ratelimit-reset");
    if (ra) {
      const n = Number(ra);
      if (Number.isFinite(n) && n > 0) {
        retryAfterSeconds = n > 1000000000 ? Math.max(1, Math.ceil((n - Date.now()) / 1000)) : Math.ceil(n);
      }
    }
  }

  return {
    httpStatus,
    errorCode: "OPENROUTER_" + errorType.toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
    error_type: errorType,
    message: safeMessage,
    retryAfterSeconds,
    isRateLimit: httpStatus === 429 || errorType.includes("rate_limit"),
    isPrivacyPolicyRejection: errorType.includes("privacy_policy") || lowerMsg.includes("data policy"),
    isProviderUnavailable: httpStatus >= 500 || errorType.includes("unavailable") || errorType.includes("overloaded")
  };
}

/**
 * Adapter A: Build OpenAI-style Chat Completions request for OpenRouter (`POST /api/v1/chat/completions`)
 */
export function buildOpenRouterChatCompletionsRequest({
  body = {},
  systemPrompt = "",
  targetModelId = OPENROUTER_DEFAULT_FREE_MODEL,
  maxTokens = 2048,
  temperature = 1.0,
  topP = 0.95,
  allowedTools = null,
  providerPrefs = { allow_fallbacks: true, data_collection: "allow" },
  sessionContext = {}
}) {
  const rawMessages = Array.isArray(body.messages) && body.messages.length > 0
    ? body.messages
    : (typeof body.prompt === "string" && body.prompt.trim() ? [{ role: "user", content: body.prompt.trim() }] : []);

  const continuity = prepareChatCompletionsMessagesWithReasoningContinuity(rawMessages, targetModelId, sessionContext);

  const outboundMessages = [];
  if (systemPrompt) {
    outboundMessages.push({ role: "system", content: systemPrompt });
  }
  outboundMessages.push(...continuity.messages);

  const reasoningConfig = body.reasoning && typeof body.reasoning === "object"
    ? { enabled: body.reasoning.enabled !== false }
    : { enabled: true };

  const payload = {
    model: targetModelId,
    messages: outboundMessages,
    reasoning: reasoningConfig,
    max_tokens: maxTokens,
    temperature,
    top_p: topP,
    stream: Boolean(body.stream),
    provider: { ...providerPrefs }
  };

  if (Array.isArray(allowedTools) && allowedTools.length > 0) {
    payload.tools = allowedTools;
    if (body.tool_choice) payload.tool_choice = body.tool_choice;
  }

  return {
    endpoint: OPENROUTER_CHAT_COMPLETIONS_URL,
    format: "chat_completions",
    payload,
    reasoningContinuityStatus: continuity.reasoningContinuityStatus,
    continuityPreserved: continuity.continuityPreserved,
    preservedReasoningCount: continuity.preservedReasoningCount,
    strippedIncompatibleCount: continuity.strippedIncompatibleCount
  };
}

/**
 * Adapter B: Build OpenAI Responses API request for OpenRouter (`POST /api/v1/responses`)
 */
export function buildOpenRouterResponsesRequest({
  body = {},
  systemPrompt = "",
  targetModelId = OPENROUTER_DEFAULT_FREE_MODEL,
  maxOutputTokens = 2048,
  temperature = 1.0,
  topP = 0.95,
  allowedTools = null,
  providerPrefs = { allow_fallbacks: true, data_collection: "allow" },
  priorHistoryItems = null,
  sessionContext = {}
}) {
  let inputItems = [];
  let continuityStatus = "clean_initial_turn";
  let continuityPreserved = true;
  const previousModelId = sessionContext.lastResolvedModelId || null;
  const targetFamily = inferReasoningFormatFamily(
    targetModelId === OPENROUTER_DEFAULT_FREE_MODEL ? (previousModelId || "") : targetModelId,
    sessionContext.expectedReasoningFormat || ""
  );
  const explicitModelSwitch = Boolean(
    previousModelId &&
    targetModelId !== OPENROUTER_DEFAULT_FREE_MODEL &&
    targetModelId !== previousModelId
  );

  if (Array.isArray(priorHistoryItems) && priorHistoryItems.length > 0) {
    for (const item of priorHistoryItems) {
      if (item.type === "reasoning") {
        // Strip ALL reasoning items (encrypted, summary, text, signatures) if model switched or format incompatible
        if (explicitModelSwitch || (item._format && item._format !== targetFamily && targetModelId !== OPENROUTER_DEFAULT_FREE_MODEL)) {
          continuityStatus = "restarted_clean_context_due_to_model_switch";
          continuityPreserved = false;
          continue;
        }
        const cleanReasoning = { ...item };
        delete cleanReasoning._format;
        delete cleanReasoning._resolvedModelId;
        inputItems.push(cleanReasoning);
        if (continuityStatus === "clean_initial_turn") continuityStatus = "preserved_unmodified";
      } else {
        inputItems.push(item);
      }
    }
  }

  if (typeof body.input === "string" && body.input.trim()) {
    if (inputItems.length === 0 && !priorHistoryItems) {
      inputItems = body.input.trim();
    } else {
      inputItems.push({
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: body.input.trim() }]
      });
    }
  } else if (Array.isArray(body.input)) {
    for (const item of body.input) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "reasoning") {
        if (explicitModelSwitch) {
          continuityStatus = "restarted_clean_context_due_to_model_switch";
          continuityPreserved = false;
          continue;
        }
        inputItems.push(item);
        if (continuityStatus === "clean_initial_turn") continuityStatus = "preserved_unmodified";
      } else if (item.type === "function_call" || item.type === "function_call_output" || item.type === "message") {
        inputItems.push(item);
      } else if (item.role === "user" || item.role === "assistant") {
        inputItems.push({
          type: "message",
          role: item.role,
          content: typeof item.content === "string"
            ? [{ type: item.role === "assistant" ? "output_text" : "input_text", text: item.content }]
            : item.content
        });
      }
    }
  } else if (Array.isArray(body.messages)) {
    for (const m of body.messages) {
      const r = String(m?.role || "user").toLowerCase();
      if (r === "user" || r === "assistant") {
        inputItems.push({
          type: "message",
          role: r,
          content: [{ type: r === "assistant" ? "output_text" : "input_text", text: String(m.content || "") }]
        });
      }
    }
  }

  const payload = {
    model: targetModelId,
    input: inputItems,
    max_output_tokens: maxOutputTokens,
    temperature,
    top_p: topP,
    reasoning: body.reasoning && typeof body.reasoning === "object"
      ? { enabled: body.reasoning.enabled !== false, ...(body.reasoning.effort ? { effort: body.reasoning.effort } : {}) }
      : { enabled: true },
    stream: Boolean(body.stream),
    provider: { ...providerPrefs }
  };

  if (systemPrompt) {
    payload.instructions = systemPrompt;
  }
  if (Array.isArray(allowedTools) && allowedTools.length > 0) {
    payload.tools = allowedTools.map(t => {
      if (t.type === "function" && t.function) {
        return {
          type: "function",
          name: t.function.name,
          description: t.function.description || "",
          parameters: t.function.parameters || { type: "object", properties: {} }
        };
      }
      return t;
    });
  }

  return {
    endpoint: OPENROUTER_RESPONSES_URL,
    format: "responses",
    payload,
    reasoningContinuityStatus: continuityStatus,
    continuityPreserved
  };
}

/**
 * Adapter C: Build Anthropic Messages API request for OpenRouter (`POST /api/v1/messages`)
 */
export function buildOpenRouterAnthropicMessagesRequest({
  body = {},
  systemPrompt = "",
  targetModelId = OPENROUTER_DEFAULT_FREE_MODEL,
  maxTokens = 2048,
  temperature = 1.0,
  allowedTools = null,
  providerPrefs = { allow_fallbacks: true, data_collection: "allow" },
  sessionContext = {}
}) {
  const previousModelId = sessionContext.lastResolvedModelId || null;
  const explicitModelSwitch = Boolean(
    previousModelId &&
    targetModelId !== OPENROUTER_DEFAULT_FREE_MODEL &&
    targetModelId !== previousModelId
  );
  let continuityStatus = "clean_initial_turn";
  let continuityPreserved = true;

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const anthropicMessages = [];

  for (const msg of rawMessages) {
    const role = String(msg?.role || "user").toLowerCase();
    if (role !== "user" && role !== "assistant") continue;

    if (Array.isArray(msg.content)) {
      const filteredBlocks = [];
      for (const block of msg.content) {
        if (!block || typeof block !== "object") continue;
        if (block.type === "thinking" || block.type === "redacted_thinking") {
          if (explicitModelSwitch) {
            continuityStatus = "restarted_clean_context_due_to_model_switch";
            continuityPreserved = false;
            continue;
          }
          filteredBlocks.push(block);
          if (continuityStatus === "clean_initial_turn") continuityStatus = "preserved_unmodified";
        } else if (["text", "image", "tool_use", "tool_result"].includes(block.type)) {
          filteredBlocks.push(block);
        }
      }
      if (filteredBlocks.length > 0) {
        anthropicMessages.push({ role, content: filteredBlocks });
      }
    } else if (typeof msg.content === "string") {
      anthropicMessages.push({
        role,
        content: [{ type: "text", text: msg.content }]
      });
    }
  }

  let effectiveMaxTokens = Math.max(256, maxTokens);
  let thinkingConfig = undefined;
  if (body.thinking && typeof body.thinking === "object") {
    if (body.thinking.type === "enabled") {
      const budget = Math.max(1024, Math.trunc(Number(body.thinking.budget_tokens || 1024)));
      if (effectiveMaxTokens <= budget) {
        effectiveMaxTokens = budget + 1024;
      }
      thinkingConfig = { type: "enabled", budget_tokens: budget };
    } else if (body.thinking.type === "adaptive") {
      thinkingConfig = { type: "adaptive" };
    }
  }

  const payload = {
    model: targetModelId,
    max_tokens: effectiveMaxTokens,
    messages: anthropicMessages,
    stream: Boolean(body.stream),
    provider: { ...providerPrefs }
  };

  const topSystem = body.system || systemPrompt;
  if (topSystem) {
    payload.system = topSystem;
  }
  if (!thinkingConfig && Number.isFinite(temperature)) {
    payload.temperature = temperature;
  }
  if (thinkingConfig) {
    payload.thinking = thinkingConfig;
  }
  if (Array.isArray(allowedTools) && allowedTools.length > 0) {
    payload.tools = allowedTools.map(t => {
      if (t.name && t.input_schema) return t;
      if (t.type === "function" && t.function) {
        return {
          name: t.function.name,
          description: t.function.description || "",
          input_schema: t.function.parameters || { type: "object", properties: {} }
        };
      }
      return t;
    });
    if (body.tool_choice && typeof body.tool_choice === "object") {
      payload.tool_choice = body.tool_choice;
    }
  }

  return {
    endpoint: OPENROUTER_MESSAGES_URL,
    format: "anthropic_messages",
    payload,
    reasoningContinuityStatus: continuityStatus,
    continuityPreserved
  };
}

/**
 * Extracts normalized assistant text, tool calls, stop reason, and opaque server-side reasoning state
 * from non-streaming OpenRouter responses across all 3 formats.
 */
export function parseOpenRouterNonStreamingResponse(rawData, format = "chat_completions", fallbackPromptTokens = 0) {
  if (!rawData || typeof rawData !== "object") {
    return {
      ok: false,
      errorCode: "MALFORMED_OPENROUTER_RESPONSE",
      error: "Upstream OpenRouter returned a non-JSON or empty response."
    };
  }

  if (rawData.error || (format === "responses" && rawData.status === "failed")) {
    const normErr = normalizeOpenRouterError(rawData, 502);
    return {
      ok: false,
      errorCode: normErr.errorCode,
      error_type: normErr.error_type,
      error: normErr.message
    };
  }

  const resolvedModelId = String(rawData.model || OPENROUTER_DEFAULT_FREE_MODEL);
  const usage = normalizeOpenRouterUsage(rawData.usage, format, fallbackPromptTokens);

  if (format === "responses") {
    const outputArr = Array.isArray(rawData.output) ? rawData.output : [];
    const textParts = [];
    const toolCalls = [];
    const opaqueReasoningItems = [];

    for (const item of outputArr) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "reasoning") {
        opaqueReasoningItems.push(item);
      } else if (item.type === "message" && Array.isArray(item.content)) {
        for (const c of item.content) {
          if ((c.type === "output_text" || c.type === "text") && typeof c.text === "string") {
            textParts.push(c.text);
          }
        }
      } else if (item.type === "function_call") {
        toolCalls.push({
          id: String(item.call_id || item.id || ("call_" + crypto.randomBytes(6).toString("hex"))),
          type: "function",
          function: {
            name: String(item.name || ""),
            arguments: typeof item.arguments === "string" ? item.arguments : JSON.stringify(item.arguments || {})
          }
        });
      }
    }

    return {
      ok: true,
      id: String(rawData.id || ("resp_" + crypto.randomBytes(8).toString("hex"))),
      resolvedModelId,
      visibleText: textParts.join(""),
      toolCalls,
      finishReason: toolCalls.length > 0 ? "tool_calls" : (rawData.status === "completed" ? "stop" : String(rawData.status || "stop")),
      opaqueReasoning: {
        format: "responses",
        items: opaqueReasoningItems
      },
      usage
    };
  }

  if (format === "anthropic_messages") {
    const contentBlocks = Array.isArray(rawData.content) ? rawData.content : [];
    const textParts = [];
    const toolCalls = [];
    const opaqueThinkingBlocks = [];

    for (const block of contentBlocks) {
      if (!block || typeof block !== "object") continue;
      if (block.type === "thinking" || block.type === "redacted_thinking") {
        opaqueThinkingBlocks.push(block);
      } else if (block.type === "text" && typeof block.text === "string") {
        textParts.push(block.text);
      } else if (block.type === "tool_use") {
        toolCalls.push({
          id: String(block.id || ("toolu_" + crypto.randomBytes(6).toString("hex"))),
          type: "function",
          function: {
            name: String(block.name || ""),
            arguments: typeof block.input === "string" ? block.input : JSON.stringify(block.input || {})
          }
        });
      }
    }

    return {
      ok: true,
      id: String(rawData.id || ("msg_" + crypto.randomBytes(8).toString("hex"))),
      resolvedModelId,
      visibleText: textParts.join(""),
      toolCalls,
      stopReason: String(rawData.stop_reason || (toolCalls.length > 0 ? "tool_use" : "end_turn")),
      finishReason: rawData.stop_reason === "tool_use" ? "tool_calls" : (rawData.stop_reason === "max_tokens" ? "length" : "stop"),
      opaqueReasoning: {
        format: "anthropic_messages",
        thinkingBlocks: opaqueThinkingBlocks
      },
      usage
    };
  }

  // Default: Chat Completions format
  const choice = Array.isArray(rawData.choices) ? rawData.choices[0] : null;
  if (!choice) {
    return {
      ok: false,
      errorCode: "EMPTY_OPENROUTER_CHOICES",
      error: "OpenRouter response did not contain any choices."
    };
  }
  if (choice.finish_reason === "error" || choice.error) {
    const normErr = normalizeOpenRouterError(choice.error || rawData, 502);
    return {
      ok: false,
      errorCode: normErr.errorCode,
      error_type: normErr.error_type,
      error: normErr.message
    };
  }

  const msg = choice.message || {};
  const visibleText = typeof msg.content === "string" ? msg.content : "";
  const toolCalls = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.map(tc => ({
        id: String(tc.id || ("call_" + crypto.randomBytes(6).toString("hex"))),
        type: "function",
        function: {
          name: String(tc.function?.name || ""),
          arguments: typeof tc.function?.arguments === "string" ? tc.function.arguments : JSON.stringify(tc.function?.arguments || {})
        }
      }))
    : [];

  const reasoningDetails = Array.isArray(msg.reasoning_details) ? msg.reasoning_details : [];

  return {
    ok: true,
    id: String(rawData.id || ("chatcmpl_" + crypto.randomBytes(8).toString("hex"))),
    resolvedModelId,
    visibleText,
    toolCalls,
    finishReason: String(choice.finish_reason || (toolCalls.length > 0 ? "tool_calls" : "stop")),
    opaqueReasoning: {
      format: "chat_completions",
      reasoning_details: reasoningDetails
    },
    usage
  };
}

/**
 * Production-grade line-buffered SSE parser & normalizer for OpenRouter streaming (`stream: true`).
 * Tracks streamed output tokens even when upstream omits the final usage chunk on mid-stream abort/failure.
 */
export async function consumeAndNormalizeOpenRouterStream(readableBody, {
  format = "chat_completions",
  fallbackPromptTokens = 0,
  maxFrameBytes = 65536,
  maxStreamBytes = 2097152,
  signal = null,
  onSafeDelta = null
} = {}) {
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let buffer = "";
  let totalBytesRead = 0;
  let currentEventType = null;
  let visibleText = "";
  let resolvedModelId = OPENROUTER_DEFAULT_FREE_MODEL;
  let responseId = "stream_" + crypto.randomBytes(8).toString("hex");
  let finishReason = null;
  let stopReason = null;
  let streamStatus = "in_progress"; // "completed" | "failed" | "interrupted" | "cancelled"
  let midStreamError = null;
  let rawUsage = null;
  let sawDoneMarker = false;

  const toolCallsByKey = new Map();
  const opaqueReasoningDetails = [];
  const opaqueThinkingBlocks = new Map();

  function processSseEventBlock(rawBlock) {
    const lines = rawBlock.split(/\r?\n/);
    const dataLines = [];
    for (const line of lines) {
      if (!line || line.startsWith(":")) {
        continue;
      }
      if (line.startsWith("event:")) {
        currentEventType = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const dataStr = dataLines.join("\n");
    if (dataStr === "[DONE]") {
      sawDoneMarker = true;
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(dataStr);
    } catch {
      midStreamError = {
        errorCode: "MALFORMED_SSE_JSON_CHUNK",
        error_type: "stream_parse_error",
        message: "Malformed JSON frame received during OpenRouter SSE stream."
      };
      streamStatus = "failed";
      return;
    }

    if (parsed.id) responseId = String(parsed.id);
    if (parsed.model) resolvedModelId = String(parsed.model);
    if (parsed.response?.id) responseId = String(parsed.response.id);
    if (parsed.response?.model) resolvedModelId = String(parsed.response.model);
    if (parsed.message?.id) responseId = String(parsed.message.id);
    if (parsed.message?.model) resolvedModelId = String(parsed.message.model);

    if (
      currentEventType === "error" ||
      parsed.type === "error" ||
      parsed.type === "response.failed" ||
      parsed.error ||
      parsed.response?.status === "failed" ||
      (Array.isArray(parsed.choices) && parsed.choices[0]?.finish_reason === "error")
    ) {
      const normErr = normalizeOpenRouterError(parsed.error || parsed.response?.error || parsed, 502);
      midStreamError = {
        errorCode: normErr.errorCode,
        error_type: normErr.error_type,
        message: normErr.message
      };
      finishReason = "error";
      streamStatus = "failed";
      return;
    }

    if (format === "anthropic_messages" || (parsed.type && (parsed.type.startsWith("message_") || parsed.type.startsWith("content_block_")))) {
      if (parsed.type === "message_start" && parsed.message?.usage) {
        rawUsage = { ...(rawUsage || {}), ...parsed.message.usage };
      } else if (parsed.type === "content_block_start") {
        const idx = Number(parsed.index ?? 0);
        const cb = parsed.content_block || {};
        if (cb.type === "tool_use") {
          toolCallsByKey.set(idx, {
            id: String(cb.id || ("toolu_" + idx)),
            type: "function",
            function: { name: String(cb.name || ""), arguments: "" }
          });
        } else if (cb.type === "thinking") {
          opaqueThinkingBlocks.set(idx, { type: "thinking", thinking: String(cb.thinking || ""), signature: String(cb.signature || "") });
        }
      } else if (parsed.type === "content_block_delta") {
        const idx = Number(parsed.index ?? 0);
        const delta = parsed.delta || {};
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          visibleText += delta.text;
          if (typeof onSafeDelta === "function") onSafeDelta({ type: "text_delta", text: delta.text });
        } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
          const tc = toolCallsByKey.get(idx);
          if (tc) tc.function.arguments += delta.partial_json;
        } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
          const tb = opaqueThinkingBlocks.get(idx) || { type: "thinking", thinking: "", signature: "" };
          tb.thinking += delta.thinking;
          opaqueThinkingBlocks.set(idx, tb);
        } else if (delta.type === "signature_delta" && typeof delta.signature === "string") {
          const tb = opaqueThinkingBlocks.get(idx) || { type: "thinking", thinking: "", signature: "" };
          tb.signature += delta.signature;
          opaqueThinkingBlocks.set(idx, tb);
        }
      } else if (parsed.type === "message_delta") {
        if (parsed.delta?.stop_reason) {
          stopReason = String(parsed.delta.stop_reason);
          finishReason = stopReason === "tool_use" ? "tool_calls" : (stopReason === "max_tokens" ? "length" : "stop");
        }
        if (parsed.usage) {
          rawUsage = { ...(rawUsage || {}), ...parsed.usage };
        }
      } else if (parsed.type === "message_stop") {
        sawDoneMarker = true;
      }
      return;
    }

    if (format === "responses" || (parsed.type && parsed.type.startsWith("response."))) {
      if (parsed.type === "response.output_text.delta" && typeof parsed.delta === "string") {
        visibleText += parsed.delta;
        if (typeof onSafeDelta === "function") onSafeDelta({ type: "text_delta", text: parsed.delta });
      } else if (parsed.type === "response.function_call_arguments.delta") {
        const key = String(parsed.item_id || parsed.output_index || 0);
        const existing = toolCallsByKey.get(key) || {
          id: String(parsed.call_id || parsed.item_id || ("call_" + key)),
          type: "function",
          function: { name: String(parsed.name || ""), arguments: "" }
        };
        if (parsed.name) existing.function.name = String(parsed.name);
        if (typeof parsed.delta === "string") existing.function.arguments += parsed.delta;
        toolCallsByKey.set(key, existing);
      } else if (parsed.type === "response.output_item.done" && parsed.item) {
        if (parsed.item.type === "reasoning") {
          opaqueReasoningDetails.push(parsed.item);
        } else if (parsed.item.type === "function_call") {
          const key = String(parsed.item.id || parsed.output_index || 0);
          toolCallsByKey.set(key, {
            id: String(parsed.item.call_id || parsed.item.id || ("call_" + key)),
            type: "function",
            function: {
              name: String(parsed.item.name || ""),
              arguments: typeof parsed.item.arguments === "string" ? parsed.item.arguments : JSON.stringify(parsed.item.arguments || {})
            }
          });
        }
      } else if (parsed.type === "response.completed") {
        sawDoneMarker = true;
        finishReason = toolCallsByKey.size > 0 ? "tool_calls" : "stop";
        if (parsed.response?.usage) rawUsage = parsed.response.usage;
      }
      if (parsed.usage) rawUsage = parsed.usage;
      return;
    }

    if (parsed.usage) {
      rawUsage = parsed.usage;
    }
    const choice = Array.isArray(parsed.choices) ? parsed.choices[0] : null;
    if (choice) {
      if (choice.finish_reason) {
        finishReason = String(choice.finish_reason);
      }
      const delta = choice.delta || {};
      if (typeof delta.content === "string" && delta.content.length > 0) {
        visibleText += delta.content;
        if (typeof onSafeDelta === "function") onSafeDelta({ type: "text_delta", text: delta.content });
      }
      if (Array.isArray(delta.reasoning_details)) {
        for (const rd of delta.reasoning_details) {
          opaqueReasoningDetails.push(rd);
        }
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tcDelta of delta.tool_calls) {
          const idx = Number(tcDelta.index ?? 0);
          const existing = toolCallsByKey.get(idx) || {
            id: String(tcDelta.id || ("call_" + idx)),
            type: "function",
            function: { name: "", arguments: "" }
          };
          if (tcDelta.id) existing.id = String(tcDelta.id);
          if (tcDelta.function?.name) existing.function.name += String(tcDelta.function.name);
          if (typeof tcDelta.function?.arguments === "string") {
            existing.function.arguments += tcDelta.function.arguments;
          }
          toolCallsByKey.set(idx, existing);
        }
      }
    }
  }

  const reader = readableBody.getReader();
  try {
    while (true) {
      if (signal?.aborted) {
        streamStatus = "cancelled";
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytesRead += value.byteLength;
        if (totalBytesRead > maxStreamBytes) {
          midStreamError = {
            errorCode: "STREAM_BUFFER_CAP_EXCEEDED",
            error_type: "stream_limit_exceeded",
            message: `SSE stream exceeded maximum byte cap (${maxStreamBytes} bytes).`
          };
          streamStatus = "failed";
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        if (buffer.length > maxFrameBytes) {
          midStreamError = {
            errorCode: "SSE_FRAME_SIZE_EXCEEDED",
            error_type: "frame_limit_exceeded",
            message: `Unbounded SSE line exceeded ${maxFrameBytes} bytes.`
          };
          streamStatus = "failed";
          break;
        }

        let boundaryIdx;
        while ((boundaryIdx = buffer.search(/\r?\n\r?\n/)) !== -1) {
          const match = buffer.slice(boundaryIdx).match(/^\r?\n\r?\n/);
          const sepLen = match ? match[0].length : 2;
          const rawEventBlock = buffer.slice(0, boundaryIdx);
          buffer = buffer.slice(boundaryIdx + sepLen);
          processSseEventBlock(rawEventBlock);
          if (streamStatus === "failed") break;
        }
        if (streamStatus === "failed") break;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim() && (streamStatus === "in_progress" || streamStatus === "cancelled")) {
      processSseEventBlock(buffer.trim());
    }
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      streamStatus = "cancelled";
    } else {
      streamStatus = "interrupted";
      midStreamError = {
        errorCode: "STREAM_TRANSPORT_INTERRUPTED",
        error_type: "transport_interrupted",
        message: String(err?.message || "Stream interrupted before completion.")
      };
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  if (streamStatus === "in_progress") {
    if (sawDoneMarker || finishReason === "stop" || finishReason === "tool_calls" || finishReason === "length" || stopReason) {
      streamStatus = "completed";
    } else {
      streamStatus = "interrupted";
      midStreamError = {
        errorCode: "STREAM_TRUNCATED_BEFORE_FINISH",
        error_type: "truncated_stream",
        message: "Upstream SSE stream closed prematurely without a completion finish_reason or [DONE] marker."
      };
    }
  }

  const assembledToolCalls = Array.from(toolCallsByKey.values());
  const toolArgsChars = assembledToolCalls.reduce((acc, tc) => acc + String(tc.function?.arguments || "").length, 0);
  const estimatedStreamedOutputTokens = Math.max(
    visibleText.length > 0 || toolArgsChars > 0 ? 1 : 0,
    Math.ceil((visibleText.length + toolArgsChars) / 4)
  );
  const normalizedUsage = normalizeOpenRouterUsage(rawUsage, format, fallbackPromptTokens, estimatedStreamedOutputTokens);

  return {
    ok: streamStatus === "completed",
    streamStatus,
    id: responseId,
    resolvedModelId,
    visibleText,
    toolCalls: assembledToolCalls,
    finishReason: finishReason || (assembledToolCalls.length > 0 ? "tool_calls" : "stop"),
    stopReason: stopReason || (assembledToolCalls.length > 0 ? "tool_use" : "end_turn"),
    opaqueReasoning: {
      format,
      reasoning_details: opaqueReasoningDetails,
      thinkingBlocks: Array.from(opaqueThinkingBlocks.values())
    },
    usage: normalizedUsage,
    error: midStreamError
  };
}

/**
 * Validates assembled tool calls against the IT assistant's allowed tool schemas.
 */
export function validateToolCallsAgainstAllowlist(toolCalls = [], allowedToolNames = [], toolSchemasByName = {}) {
  const allowedSet = new Set(allowedToolNames.map(n => String(n).toLowerCase()));
  const validated = [];

  for (const tc of toolCalls) {
    const rawName = String(tc?.function?.name || tc?.name || "").trim();
    const lowerName = rawName.toLowerCase();
    if (!rawName || !allowedSet.has(lowerName)) {
      return {
        ok: false,
        status: 403,
        errorCode: "TOOL_CALL_NOT_IN_IT_ALLOWLIST",
        error: `Model attempted to invoke unauthorized or unknown tool '${rawName}'.`
      };
    }
    let parsedArgs;
    try {
      parsedArgs = typeof tc.function?.arguments === "string"
        ? (tc.function.arguments.trim() ? JSON.parse(tc.function.arguments) : {})
        : (tc.function?.arguments || {});
      if (!parsedArgs || typeof parsedArgs !== "object" || Array.isArray(parsedArgs)) {
        throw new Error("Tool arguments must be a JSON object.");
      }
    } catch (e) {
      return {
        ok: false,
        status: 422,
        errorCode: "MALFORMED_TOOL_CALL_ARGUMENTS_JSON",
        error: `Tool call '${rawName}' contained invalid JSON arguments.`
      };
    }

    const FORBIDDEN_MODEL_ARGS = ["confirmWrite", "approvalId", "bypassApproval", "ownerOverride", "tenantId", "accountId", "role"];
    for (const forbiddenKey of FORBIDDEN_MODEL_ARGS) {
      if (Object.prototype.hasOwnProperty.call(parsedArgs, forbiddenKey)) {
        delete parsedArgs[forbiddenKey];
      }
    }

    const schema = toolSchemasByName[rawName] || toolSchemasByName[lowerName];
    if (schema && Array.isArray(schema.required)) {
      for (const reqField of schema.required) {
        if (parsedArgs[reqField] === undefined || parsedArgs[reqField] === null || parsedArgs[reqField] === "") {
          return {
            ok: false,
            status: 422,
            errorCode: "TOOL_CALL_SCHEMA_REQUIRED_FIELD_MISSING",
            error: `Tool call '${rawName}' is missing required schema property '${reqField}'.`
          };
        }
      }
    }

    validated.push({
      id: String(tc.id || ("call_" + crypto.randomBytes(6).toString("hex"))),
      type: "function",
      function: {
        name: rawName,
        arguments: JSON.stringify(parsedArgs)
      },
      parsedArguments: parsedArgs
    });
  }

  return { ok: true, toolCalls: validated };
}

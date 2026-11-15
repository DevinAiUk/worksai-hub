# Separate Change Specification: `worksai-dots` -> `worksai-live-interpreter` Service Binding (`cohere-transcribe-03-2026`)

## 1. Current Truthful State in `v4.4.0`

* On `worksai-dots` (`https://it.worksai.org`), `COHERE_API_KEY` is **not** bound.

* Calling `POST /api/audio/transcribe` on `https://it.worksai.org` without `COHERE_API_KEY` returns a truthful `HTTP 503 AUDIO_PROVIDER_NOT_CONFIGURED` pointing to the dedicated live audio surface `https://translate.worksai.org` (`worksai-live-interpreter`, where `COHERE_API_KEY` is bound).

* Audio transcription remains separated from the OpenRouter Free integration so that text/multimodal provider changes never silently alter audio secret boundaries.

## 2. Proposed Cloudflare Service Binding Architecture (Separate Owner Approval Gate)

Instead of duplicating the `COHERE_API_KEY` secret across multiple Workers, `worksai-dots` can invoke `worksai-live-interpreter` internally over a zero-latency Cloudflare Service Binding:

```
# In worksai-dots wrangler.toml (Separate Change)
[[services]]
binding = "INTERPRETER_SERVICE"
service = "worksai-live-interpreter"
environment = "production"

```

## 3. Security, Consent, Rate-Limit & Accounting Controls

1. **Explicit Consent Required**: `worksai-dots` validates `consentConfirmed === true` before forwarding any audio bytes over `env.INTERPRETER_SERVICE.fetch("https://internal.interpreter/api/transcribe", ...)`.

2. **Strict Duration & Size Caps**: `1 <= durationSeconds <= 60` and `byteLength <= 5,242,880` (5 MiB) enforced at the `worksai-dots` ingress before invoking the service binding.

3. **Internal Service Authentication**: `worksai-dots` signs an internal HMAC header (`X-WorksAI-Internal-Service-Assertion`) verified by `worksai-live-interpreter` so public callers cannot bypass `worksai-dots` per-account rate limits.

4. **Separated Ledger Accounting**: Audio transcription calls are tracked under `audioUsageSeconds` and explicitly excluded from the `$2.00` (`2,000,000` microdollars) text welcome chat credit (`audioExcludedFromTextCredit: true`).
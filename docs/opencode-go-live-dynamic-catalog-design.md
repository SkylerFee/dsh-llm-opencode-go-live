# OpenCode Go Live architecture

English | [中文](opencode-go-live-dynamic-catalog-design.zh.md)

This document describes the current catalog, credential, and request paths of `@skylerfee/dsh-llm-opencode-go-live`. Installation and operation steps are in the [usage guide](usage.md); configuration fields are in its [configuration reference](usage.md#configuration-reference).

## Components and data flow

```mermaid
flowchart LR
    A[Models.dev opencode-go catalog] --> B[source.ts fetch]
    B --> C[transform.ts validate and convert]
    P[policy.ts known model policies] --> C
    C --> D[index.ts catalog runtime]
    S[sort.ts ordering policy] --> D
    D <--> E[store.ts JSON or in-memory snapshot]
    D --> F[provider.ts dynamic PiAiAdapter]
    F --> G[DSH llm registry]
    G --> H[model picker]
    L[plugin client.js] --> M[Models page footer slot]
    M --> N[provider card and live model list]
    D --> R[GET limits read-only route]
    R --> M
    F --> Q[official model badge]
    Q --> H
    I[DSH credentials service] --> F
    F --> J[pi-ai OpenCode Go transport]
    J --> K[OpenCode Go API]
```

**Route ownership**: the plugin registers only the `opencode-go-live` route. The built-in DSH `opencode-go` route and its static model catalog stay with the original plugin; switching to it requires the user to pick a model explicitly.

**Host side**: `ctx.llm.registerAdapter()` supplies the actual models and the call capability. The route is registered before the catalog warms up, so the provider can appear even when the catalog is unavailable.

**Browser side**: the plugin's own `client.js` contributes two plugin-owned slots only — it draws the provider card through `settings.models.footer` and the frame-level usage overlay through `shell.overlay`. The session selector's badge is now supplied by the adapter through the host's **official `badge` channel** (`LlmModelInfo.badge`) and rendered natively by the host's `ModelSelect`; the plugin no longer occupies the `conversation.input.model.label` slot.

**Uninstall**: the client entry is removed with the plugin; when it is not installed, the Models page of the main repository is unchanged.

| File | Responsibility |
| --- | --- |
| `src/config.ts` | Parse the credential reference and the catalog refresh parameters. |
| `src/source.ts` | Read the Models.dev `opencode-go` provider through `@opencode-ai/models`. |
| `src/policy.ts` | Take known protocol policies from the current pi-ai OpenCode Go model table and give unknown models the generic Completions policy. |
| `src/transform.ts` | Validate source models and produce pi-ai models plus rejection diagnostics. |
| `src/store.ts` | Read and write the in-memory or JSON catalog snapshot. |
| `src/diff.ts` | Compare the previous and next catalogs to report added, updated, and removed models. |
| `src/limits.ts` | Read per-model plan allowances from the official inference listing and publish them with the snapshot for display. |
| `src/vendor.ts` | Derive each model's vendor from the `canonical_model_id` prefix for grouping in the UI. |
| `src/sort.ts` | Model list ordering policy (name or allowance, either direction) and its config-value validation. |
| `src/provider.ts` | Reuse `PiAiAdapter` and the pi-ai OpenCode Go transport, passing the session id upstream; override `listModels` to attach the official `badge`. |
| `src/index.ts` | Register the Cordis plugin, the model route, the refresh jobs, the manual refresh route, and credential resolution. |
| `client.js` | The browser entry distributed by the plugin; it provides on-demand key editing, a manual catalog refresh with a transient result notice, and the model list in the Models slot, and contributes the frame-level usage overlay. |
| `src/badge.ts` | Compute the session selector's official badge (allowance or region-limited compliance notice). |

## Catalog lifecycle

```mermaid
sequenceDiagram
    participant DSH as DSH llm
    participant Runtime as Catalog runtime
    participant Store as Snapshot store
    participant Source as Models.dev
    DSH->>Runtime: load the plugin and register the route
    Runtime->>Store: read the stored snapshot
    Store-->>Runtime: validated snapshot or empty
    opt a recoverable snapshot exists
        Runtime->>DSH: announce the model catalog update
    end
    opt refreshOnStart=true
        Runtime->>Source: fetch the opencode-go catalog
        Source-->>Runtime: model records or an error
        alt the complete result is publishable and saved
            Runtime->>Store: save the new snapshot atomically
            Runtime->>DSH: replace the catalog and announce the update
        else fetch, conversion, or save fails
            Runtime->>Runtime: keep the last successful snapshot and record a warning
        end
    end
```

**Startup**: the snapshot in the configured path is restored first, then a network refresh is attempted. A first refresh failure is retried at most 4 more times, 15 seconds apart.

**Schedule**: afterwards refreshes run on `refreshIntervalMs`; a value of `0` starts no timer.

**Backoff on failure**: a failed refresh is retried sooner than the regular interval — the wait starts at `refreshRetryMinMs` (default 1 minute) and doubles on each consecutive failure up to `refreshRetryMaxMs` (default: the regular interval), and one success resets it to the regular interval.

**Re-arming**: the schedule is re-armed after *every* refresh — startup, scheduled, or the manual refresh from the card — so the backoff applies whichever entry point failed.

**Concurrency and uninstall**: concurrent refreshes share one request; on uninstall the scheduled job is cancelled and an in-flight refresh is aborted and awaited.

**One refresh = one snapshot**: each refresh fetches the Models.dev catalog and the official allowance endpoint (`limits` and `traits`), converts and sorts, then saves and publishes the whole snapshot at once. The catalog and the allowances/attributes are never stored or published separately: on success they belong to the same new snapshot, and any failure or timeout fails the whole refresh.

**Shared timeout budget**: `catalog.refreshTimeoutMs` (default 30 seconds, `0` disables it) covers the **entire refresh** — the catalog fetch and the allowance/attribute fetch share the same `AbortSignal`. When the budget runs out both requests are aborted and the whole refresh fails, so there is never a half snapshot where the catalog is new but the allowances are missing or stale.

**Publishing is atomic**: once a conversion has completed and been saved successfully, the runtime replaces the whole snapshot at once and then tells DSH to update the model list. Later model lookups and new requests use the new catalog; calls already prepared keep the model data from when they were prepared.

**Failure keeps the old snapshot**: a failed source fetch, conversion, or save retains the previous catalog. An allowance-endpoint failure, non-2xx response, malformed body, or timeout fails the refresh the same way: the previous snapshot (with its `limits` and `traits`) is kept intact, and neither the model list nor the allowances/attributes are updated partially.

**The two empty cases**: a legitimately empty catalog clears the models; but if the source has entries and all of them are rejected for reasons other than deprecation, the old snapshot is retained — that is more likely a source fault than a genuinely empty catalog.

**Default path**: the bundle sets `catalog.cachePath` to `cache/opencode-go-live.json` under the Harness home (`~/.dsh/cache/opencode-go-live.json` by default, or under `$DSH_HOME` when set), so an installed bundle persists the catalog across restarts. A hand-mounted plugin that leaves the field unset keeps it in memory only.

**How it is written**: JSON storage first writes a temporary file with mode `0600` and then replaces the snapshot with `rename`.

**What it holds**: the check time, the converted models, and diagnostics; never the API key, conversation requests, or responses. A snapshot that cannot be read or fails validation is treated as absent.

## Manual refresh

**Entry point**: the Models card exposes a manual refresh next to the model count, backed by `POST /api/opencode-go-live/refresh`.

**Shares the scheduled request**: the route awaits the same `refresh()` the scheduled job uses, so a click during a startup or scheduled refresh shares that request instead of starting a second one.

**Response**: the model ids added, updated, and removed relative to the snapshot held before the refresh, plus the new total. The card renders those three counts as a transient notice that does not intercept pointer events and disappears on its own.

**What counts as "updated"**: the comparison is keyed by model id; a model present in both snapshots but with a different name, protocol, endpoint, limits, input modalities, reasoning flag, or compatibility fields counts as updated.

A failed refresh keeps the previous catalog and reports the failure instead of showing counts; an empty change reports that the catalog is already up to date. The route is registered only when the host mounts the `connection` service, exactly like the balance route, so a host without it leaves the button reporting a failure rather than blocking the card.

## Models and protocols

The Models.dev `opencode-go` catalog decides which models belong to the live route. Known models inherit the API protocol, endpoints, and compatibility parameters from the current pi-ai built-in model table; unknown models use the generic OpenAI Completions endpoint of OpenCode Go. The catalog never passes arbitrary source request headers or body fields upstream.

**The protocol set is not hardcoded.** Which protocols the policy table covers is decided by the pi-ai build loaded at runtime: the code reads the protocol map `opencodeGoProvider()` declares (falling back to the protocols appearing in its model table) instead of maintaining a static list. pi-ai's `Api` is an open string, and versions add protocols — 1.9.0 introduced `google-generative-ai` for `gemini-4-argon` and its dedicated endpoint `https://opencode.ai/inference/go/google/v1beta`. The development dependency therefore tracks the current host line (`1.9.0`): pinning an older build lets a host-gained protocol silently downgrade to generic Completions, so the UI still lists the model while requests go to the wrong endpoint.

Deprecated models, models without a valid context or output limit, without text input, or whose tool-calling capability cannot be established do not enter the catalog; rejected entries produce diagnostics. Known policies may supply limits or input types the source lacks, but an input range the source states explicitly is never widened. Model prices are zeroed in the snapshot and are not used for billing.

Accepted models are additionally checked for protocol consistency: within one protocol the endpoints must agree, both among the models this refresh produced and with the pinned pi-ai policy table. Borrowed from how the OpenCode Console integration groups models by provider — one protocol per endpoint — the check reports a `POLICY_GROUP_MISMATCH` diagnostic instead of dropping models, because catalog membership belongs to the source: a policy table that lags behind must not make models disappear, but the divergence should be visible in diagnostics.

## Data-attribute markers

The same endpoint's `go` object also carries three boolean attributes, documented in the official API reference (`console/api/models`):

| Field | Meaning | Surface |
| --- | --- | --- |
| `limited_regions` | Whether some countries or regions are refused | Official badge "Region-limited" in the session selector; warning-triangle icon in the Models card list |
| `training` | Whether the provider trains models on your requests | Hover text only in the Models card |
| `zdr` | Whether retention is zero (Zero Data Retention) | Hover text only in the Models card |

**The session selector uses the official `badge`**: the adapter attaches `LlmModelInfo.badge` to its `listModels` results, so a restricted model gets `{ text: { zh: '区域受限', en: 'Region-limited' }, tone: 'warning' }` rendered by the host's `ModelSelect` as its native `Tag`. A model carries one badge, so the compliance notice wins over the allowance. The plugin no longer draws its own badge and text through the `conversation.input.model.label` slot.

**The Models card keeps its icon and hover text**: the card is the plugin's own container. The 12px warning triangle after the model name uses `color: inherit` (matching the host's other icons) and the default arrow cursor; hovering for half a second shows a bubble concatenating "region-limited → trains on data → not ZDR", appending only the attributes actually present; leaving hides it immediately. A plugin-drawn bubble is used instead of a native `title` because the native delay is platform-defined and cannot be adjusted.

**Only `limited_regions === true` decides whether the marker renders.** A missing field means upstream said nothing, which is not the same as "no restriction", so it must not over-report; `training` and `zdr` never get their own markers, avoiding icon stacks in a single row.

**Independent of allowances**: `parseLimits` collects allowances and attributes separately, so a malformed `monthly_usage` never costs the region marker. Attributes persist with the snapshot and survive a restart.

**Boundary**: the API returns booleans only — **it never lists the countries**. The UI can therefore say "unavailable in some regions" but cannot tell whether the current user is affected. Note also that availability is further gated by the workspace's **Settings › Privacy › Regions** setting (Europe & United States by default), which is a separate mechanism from `limited_regions`.

## Plan allowances

The model list shows each model's monthly allowance for all three official tiers (Go, Go Plus, Go Teams) side by side. The data comes from `go.monthly_usage` in `GET https://opencode.ai/inference/go/v1/models` — the same endpoint the official Limits table uses, and it needs no authentication. The figure is an equivalent allowance (how much API usage the model's monthly quota is worth), not an account balance, so the UI always renders it as `$n/mo` rather than a bare number.

Allowances and data attributes are not side-channel data independent of the catalog: they belong to the same snapshot as the models, are fetched, validated, and published together in the same refresh, and share one timeout budget (see "Catalog lifecycle" above). A failed allowance fetch, a field rename that makes the response unparsable, a non-2xx response, or a timeout fails the whole refresh and keeps the previous complete snapshot, so the model list and the allowances/attributes are never updated partially. Snapshots saved before `limits`/`traits` existed still load because those fields stay optional. `null` means the tier is unmetered (free models) and renders as `∞`; a missing tier also renders as a dash. Allowances never trigger a request of their own.

**The session selector shows one tier through the official `badge`**: at `listModels` time the adapter attaches a `badge` for the chosen tier (the plugin's `limitPlan` config: `go` / `go-plus` / `go-teams`, default `go`, read/written by the Models card's select), such as `{ en: '$60/mo', zh: '$60/月' }` with `tone: 'neutral'`. The host's `ModelSelect` renders it with its native `Tag` in the trigger (before the name) and in menu/option rows (after the name). Changing the tier triggers the host's `settings/document-updated`, which refreshes the catalog, so the next `listModels` already returns the new tier's badge without a restart. A free model shows `∞`; a tier with no data gets no `badge` at all (falling back to the bare model name). The `warning` badge of a restricted model takes precedence over the allowance.

**Why not all three**: the trigger is capped at 360px, so three tiers side by side (about 170px) are guaranteed to truncate. Comparing tiers stays the job of the Models page list.

**Regression protection**: a slot contribution replaces the host's built-in name-plus-badge rendering, and the plugin's former self-drawn badge/icon could take every model row down when it threw. With the official `badge`, rendering is entirely the host's job and the plugin only supplies data, so other providers' model rows are no longer affected.

**`/model` popup shows no allowance**: rows in the slash command go through the command popup's own rendering API (`popupSelect`), which does not render `badge` either. `SelectOption` exposes only `id`/`label`/`badge`/`detail`/`group`/`active`/`confirmation` with hard-coded rendering, so the plugin has no registration point and cannot re-register the same command name either.

**Vendor source**: the vendor comes from the `canonical_model_id` prefix in models.dev (for example `moonshotai/kimi-k3`), with the internal code mapped to a readable name by `src/vendor.ts` (`moonshotai` → Moonshot, `zhipuai` → Z.ai). A model without `canonical_model_id` still enters the catalog, it just does not participate in grouping.

**Grouping affects display only**: the remote catalog remains the authority for which models exist. Groups are ordered by model count, and models without a vendor fall into "Other" at the end.

**Order inside a group**: comes from the `sort` config; see [Model ordering](#model-ordering).

**Why ordering lives in `src/index.ts`**: allowance ordering needs the limits table, and the limits are fetched separately from the catalog within one refresh, so only the runtime holds both. The snapshot order is what every surface sees, which keeps the session model selector, the Models card list and the `/model` popup consistent. It applies only to `opencode-go-live`'s own models and leaves every other provider's order untouched.

## Model ordering

The model list order comes from the `sort` config, one of four values:

| Value | Meaning |
| --- | --- |
| `name-asc` (default) | Display name ascending, case-insensitive, ties fall back to the model id |
| `name-desc` | Display name descending |
| `quota-asc` | Current tier's allowance, low to high |
| `quota-desc` | Current tier's allowance, high to low |

`quota-*` follows whichever tier `limitPlan` currently selects: changing the tier changes the allowance order too, otherwise the numbers on screen would not be the ones being compared. A free model's `null` ranks as positive infinity (it genuinely is the highest allowance); **models with no data for that tier always sort last**, in both directions — they have no value to compare, and mixing them in would make the order look arbitrary.

The ordering runs in the `src/index.ts` refresh pipeline rather than `src/transform.ts`: allowance ordering needs the limits table, and the limits are fetched separately from the catalog within one refresh, so only the runtime holds both. The snapshot order is what every surface sees, which keeps the session model selector, the Models card list and the `/model` popup consistent without extra work.

### Scope

| Dimension | Decided by |
| --- | --- |
| Model order **inside** each vendor group | the `sort` config |
| Order **between** vendor groups | model count descending ("Other" last) |
| Order of other providers' models | their own adapters; unaffected by this plugin |

The session model selector groups by provider too, so `sort` shows up inside each group there as well.

### Where it runs

Ordering runs in the `src/index.ts` refresh pipeline rather than `src/transform.ts`: allowance ordering needs the limits table, and the limits are fetched separately from the catalog within one refresh, so only the runtime holds both. The snapshot order is what every surface sees, which keeps the session selector, the Models card list and the `/model` popup consistent without extra work.

### Validation and degradation

An invalid `sort` value fails config resolution (no silent fallback); a reader that throws at runtime falls back to `name-asc` rather than taking the whole catalog down.

## Credentials and requests

```mermaid
sequenceDiagram
    participant UI as Models settings page
    participant Caller as Model caller
    participant Credentials as DSH credentials service
    participant Adapter as Live adapter
    participant PiAi as pi-ai OpenCode Go
    participant API as OpenCode Go API
    UI->>Credentials: save the API key under the apiKeyEnv reference
    Caller->>Adapter: start a model call
    Adapter->>Credentials: resolve the current reference per call
    Credentials-->>Adapter: API key or missing
    alt a valid API key exists
        Adapter->>PiAi: model, messages, and session id
        PiAi->>API: protocol request with x-opencode-session
        API-->>PiAi: streaming response
        PiAi-->>Adapter: DSH stream events
    else credential missing
        Adapter-->>Caller: MISSING_CREDENTIAL
    end
```

**Reference name**: `apiKeyEnv` is a credential reference name, `OPENCODE_GO_LIVE_API_KEY` by default. That default is deliberately distinct from the `OPENCODE_GO_API_KEY` the Models page derives for the built-in `opencode-go` route, so the two routes never resolve one credential record.

**Never stored**: neither the configuration nor the catalog cache stores the key value.

**Write and read**: the plugin card reads the current reference from the DSH settings description and then writes the key through the credentials service; the adapter resolves the current reference on every request. A missing credential or an unavailable service returns `MISSING_CREDENTIAL`.

**Session identity**: all three supported request protocols set `x-opencode-session` from the DSH session id so the upstream can recognize the same conversation.

**Credentials also gate visibility**: on the current host line (`@deepseek-ai/dsh-llm-pi-ai@0.4.0-rc.1`) `PiAiAdapter.listModels` resolves the API key first and returns an empty list when that fails with `MISSING_CREDENTIAL`. A route whose credential is not configured therefore still registers and appears in `ctx.llm.listProviders()` but declares no models; the host's built-in routes share that adapter and behave identically.

**No re-registration needed**: the check runs on every call, so saving the key makes the models visible again without re-registering the route or publishing another topology notification.

**Image source**: media inputs reuse the host's durable attachment service. The adapter resolves the host `attachments` service (and the `fs` service for read-only path bridging) at request time, so image references in the request history — a `read_image` tool result or a pasted screenshot — are decoded, sized to the profile's request-image budget, and sent as image content exactly like the built-in routes.

**Without an attachment service**: a request carrying an image fails with `UNSUPPORTED_CONTENT` (`pi-ai image input requires the durable attachment service`) instead of silently dropping the image.

**File attachments**: never sent as bytes on any route; request assembly projects every file block to deterministic handle text (name, byte size, and the read-only saved path).

**Input modalities**: come from the remote catalog's `modalities.input` intersected with `text` and `image`; a model that declares no image input receives text-only image placeholders.

**Output-cap recovery**: when the host replays historical assistant messages it zeroes their recorded usage, so pi-ai can only estimate the context by character counts. On a long conversation the real input may still fit the window while the estimate crosses the clamp threshold, and `clampMaxTokensToContext` squeezes `max_tokens` down to an unusable value: replies end after one token with `max-tokens`, and compaction summaries fail with `summarization truncated at the token cap`. The plugin's dynamic provider checks the clamp result before forwarding `streamSimple`; when it is below `min(caller cap, 32768)` (except when the caller itself declared a cap under 1024), it derives a per-request model copy with a larger `contextWindow`, passes the recovered output cap to `streamSimple`, and logs a `pi-ai clamped max_tokens` warning. Registered model metadata, catalog snapshots, and compaction thresholds stay unchanged; with a healthy context the request forwards untouched and no extra field is added.

## Failures and boundaries

| Situation | Behavior |
| --- | --- |
| First start with no recoverable catalog and an unavailable source | The provider is visible, but no live model can be selected; check the startup log for a refresh warning. |
| A later catalog refresh fails | The most recent successful snapshot is retained; there is no automatic switch to the built-in `opencode-go`. |
| Models exist but the API key is missing | Calls return `MISSING_CREDENTIAL`; save the key on the Models settings page first. |
| The upstream rejects or rate-limits | pi-ai returns the corresponding call error; catalog refresh and API requests are two independent paths. |
| `opencode-go-live` is taken by another adapter | Registration fails; a route can be held by only one adapter. |
| Request history carries an image but no attachment service is mounted | The call fails with `UNSUPPORTED_CONTENT`; mount the host attachment service or keep the request text-only. |

**Required services**: the DSH `llm` and `credentials`. The plugin card additionally needs the `settings` service and the `settings.models.footer` slot of the Models page.

**Optional services**: image input uses the host `attachments` service (and `fs` for read-only path bridging) when those are mounted.

**Boundary**: catalog refresh uses the public Models.dev source and does not verify whether the key may call the OpenCode Go API; listing a model does not mean a request has already succeeded.

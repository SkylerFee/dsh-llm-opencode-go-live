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
    L --> O[session model label slot]
    O --> Q[allowance label on button and rows]
    D --> R[GET limits read-only route]
    R --> O
    I[DSH credentials service] --> F
    F --> J[pi-ai OpenCode Go transport]
    J --> K[OpenCode Go API]
```

The plugin registers only the `opencode-go-live` route. The built-in DSH `opencode-go` route and its static model catalog stay with the original plugin; switching to it requires the user to pick a model explicitly. `ctx.llm.registerAdapter()` supplies the actual models and the call capability; the plugin's own `client.js` draws the provider card through the existing DSH `settings.models.footer` slot, contributes the session selector's allowance label through `conversation.input.model.label`, and reads the current models from the session model catalog. Uninstalling the plugin removes the client entry with it; when it is not installed, the Models page of the main repository is unchanged. The route is registered before the catalog warms up, so the provider can appear even when the catalog is unavailable.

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
| `src/provider.ts` | Reuse `PiAiAdapter` and the pi-ai OpenCode Go transport, passing the session id upstream. |
| `src/index.ts` | Register the Cordis plugin, the model route, the refresh jobs, the manual refresh route, and credential resolution. |
| `client.js` | The browser entry distributed by the plugin; it provides on-demand key editing, a manual catalog refresh with a transient result notice, and the model list in the Models slot, and contributes the session selector's allowance label. |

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

At startup the snapshot in the configured path is restored first, then a network refresh is attempted; a first refresh failure is retried at most 4 more times, 15 seconds apart. Afterwards refreshes run on `refreshIntervalMs`; a value of `0` starts no timer. A failed refresh is retried sooner than the regular interval: the wait starts at `refreshRetryMinMs` (default 1 minute) and doubles on each consecutive failure up to `refreshRetryMaxMs` (default: the regular interval), and one success resets it to the regular interval. The schedule is re-armed after *every* refresh — startup, scheduled, or the manual refresh from the card — so the backoff applies whichever entry point failed. Concurrent refreshes share one request. On uninstall the scheduled job is cancelled and an in-flight refresh is aborted and awaited.

Once a conversion has completed and been saved successfully, the runtime replaces the whole snapshot at once and then tells DSH to update the model list. Later model lookups and new requests use the new catalog; calls already prepared keep the model data from when they were prepared. A failed source fetch, conversion, or save retains the old snapshot. A legitimately empty catalog clears the models; if the source has entries but all of them are rejected for reasons other than deprecation, the old snapshot is retained.

The bundle sets `catalog.cachePath` by default to `cache/opencode-go-live.json` under the Harness home (`~/.dsh/cache/opencode-go-live.json` by default, or under `$DSH_HOME` when set), so an installed bundle persists the catalog across restarts; a hand-mounted plugin that leaves the field unset keeps it in memory only. When `catalog.cachePath` is configured, JSON storage first writes a temporary file with mode `0600` and then replaces the snapshot with `rename`. The snapshot contains the check time, the converted models, and diagnostics; it never contains the API key, conversation requests, or responses. A snapshot that cannot be read or fails validation is treated as absent.

## Manual refresh

The Models card exposes a manual refresh next to the model count. `POST /api/opencode-go-live/refresh` awaits the same `refresh()` the scheduled job uses, so a click during a scheduled or startup refresh shares that request instead of starting a second one. On success the route answers with the model ids added, updated, and removed relative to the snapshot the runtime held before the refresh, plus the new total; the card renders those three counts as a transient notice that does not intercept pointer events and disappears on its own. The comparison is keyed by model id: a model present in both snapshots but with a different name, protocol, endpoint, limits, input modalities, reasoning flag, or compatibility fields counts as updated.

A failed refresh keeps the previous catalog and reports the failure instead of showing counts; an empty change reports that the catalog is already up to date. The route is registered only when the host mounts the `connection` service, exactly like the balance route, so a host without it leaves the button reporting a failure rather than blocking the card.

## Models and protocols

The Models.dev `opencode-go` catalog decides which models belong to the live route. Known models inherit the API protocol, endpoints, and compatibility parameters from the current pi-ai built-in model table; unknown models use the generic OpenAI Completions endpoint of OpenCode Go. The catalog never passes arbitrary source request headers or body fields upstream.

Deprecated models, models without a valid context or output limit, without text input, or whose tool-calling capability cannot be established do not enter the catalog; rejected entries produce diagnostics. Known policies may supply limits or input types the source lacks, but an input range the source states explicitly is never widened. Model prices are zeroed in the snapshot and are not used for billing.

Accepted models are additionally checked for protocol consistency: within one protocol the endpoints must agree, both among the models this refresh produced and with the pinned pi-ai policy table. Borrowed from how the OpenCode Console integration groups models by provider — one protocol per endpoint — the check reports a `POLICY_GROUP_MISMATCH` diagnostic instead of dropping models, because catalog membership belongs to the source: a policy table that lags behind must not make models disappear, but the divergence should be visible in diagnostics.

## Plan allowances

The model list shows each model's monthly allowance for all three official tiers (Go, Go Plus, Go Teams) side by side. The data comes from `go.monthly_usage` in `GET https://opencode.ai/inference/go/v1/models` — the same endpoint the official Limits table uses, and it needs no authentication. The figure is an equivalent allowance (how much API usage the model's monthly quota is worth), not an account balance, so the UI always renders it as `$n/mo` rather than a bare number.

Allowances are a display-only enhancement, fully decoupled from model availability: if the fetch fails, a field is renamed, or the endpoint disappears, the refresh still publishes the catalog, the snapshot carries no `limits`, and the row shows a dash. `null` means the tier is unmetered (free models) and renders as `∞`; a missing tier also renders as a dash. Allowances update with the catalog refresh and never trigger a request of their own.

The session model selector (the host's `conversation.input.model.label` inline slot) shows a **single tier** only: the plugin's `limitPlan` config chooses it (`go` / `go-plus` / `go-teams`, default `go`) and the Models card's radio-style select reads and writes it. The trigger is capped at 360px, so three tiers side by side (about 170px) are guaranteed to truncate; comparing tiers stays the job of the Models page list. A slot contribution replaces the host's built-in name-plus-badge rendering, so this plugin reproduces that rendering for every other provider's models; the name may shrink while the allowance and badge do not, so a narrow composer ellipsizes the name first. When the chosen tier has no allowance nothing is appended and the label falls back to the bare model name. Rows in the `/model` slash command do **not** show an allowance: they go through the command popup's own rendering API (`popupSelect`) and are unaffected by this slot.

The model list groups models by vendor. The vendor comes from the `canonical_model_id` prefix in models.dev (for example `moonshotai/kimi-k3`), with the internal code mapped to a readable name by `src/vendor.ts` (`moonshotai` → Moonshot, `zhipuai` → Z.ai). Grouping affects display only: the remote catalog remains the authority for which models exist, order inside a group comes from the `sort` config, groups are ordered by model count, and models without a vendor fall into "Other" at the end. The ordering runs once in the `src/index.ts` refresh pipeline (allowance ordering needs the limits table, which only that path holds together with the catalog), so the session model selector, the Models card list and the `/model` popup share one snapshot order; it applies only to `opencode-go-live`'s own models and leaves every other provider's order untouched. See [Model ordering](#model-ordering). A model without `canonical_model_id` still enters the catalog, it just does not participate in grouping.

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

Ordering applies only to `opencode-go-live`'s own models; every other provider runs through its own adapter and keeps its order. An invalid `sort` value fails config resolution, and a reader that throws falls back to `name-asc` rather than taking the whole catalog down.

Note that `sort` does **not** order the groups: vendor groups in the Models card still go by model count descending (with "Other" last), and `sort` only orders the models **inside** each group. The session model selector groups by provider too, so the same holds there.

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

`apiKeyEnv` is a credential reference name, `OPENCODE_GO_LIVE_API_KEY` by default; that default is deliberately distinct from the `OPENCODE_GO_API_KEY` the Models page derives for the built-in `opencode-go` route, so the two routes never resolve one credential record. Neither the configuration nor the catalog cache stores the key value. The plugin card reads the current reference from the DSH settings description and then writes the key through the credentials service; the adapter resolves the current reference on every request. A missing credential or an unavailable service returns `MISSING_CREDENTIAL`. All three supported request protocols set `x-opencode-session` from the DSH session id so the upstream can recognize the same conversation.

The same credential path also gates model visibility. On the current host line (`@deepseek-ai/dsh-llm-pi-ai@0.2.1-rc.2`) `PiAiAdapter.listModels` resolves the API key first and returns an empty list when that fails with `MISSING_CREDENTIAL`, so a route whose credential is not configured still registers and appears in `ctx.llm.listProviders()` but declares no models; the host's built-in routes share that adapter and behave identically. The check runs on every call, so saving the key makes the models visible again without re-registering the route or publishing another topology notification.

Media inputs reuse the host's durable attachment service. The adapter resolves the host `attachments` service (and the `fs` service for read-only path bridging) at request time, so image references in the request history — a `read_image` tool result or a pasted screenshot — are decoded, sized to the profile's request-image budget, and sent as image content exactly like the built-in routes. Without a mounted attachment service, a request carrying an image fails with `UNSUPPORTED_CONTENT` (`pi-ai image input requires the durable attachment service`) instead of silently dropping the image. File attachments are never sent as bytes on any route: request assembly projects every file block to deterministic handle text (name, byte size, and the read-only saved path). Declared input modalities come from the remote catalog's `modalities.input` intersected with `text` and `image`; a model that declares no image input receives text-only image placeholders.

## Failures and boundaries

| Situation | Behavior |
| --- | --- |
| First start with no recoverable catalog and an unavailable source | The provider is visible, but no live model can be selected; check the startup log for a refresh warning. |
| A later catalog refresh fails | The most recent successful snapshot is retained; there is no automatic switch to the built-in `opencode-go`. |
| Models exist but the API key is missing | Calls return `MISSING_CREDENTIAL`; save the key on the Models settings page first. |
| The upstream rejects or rate-limits | pi-ai returns the corresponding call error; catalog refresh and API requests are two independent paths. |
| `opencode-go-live` is taken by another adapter | Registration fails; a route can be held by only one adapter. |
| Request history carries an image but no attachment service is mounted | The call fails with `UNSUPPORTED_CONTENT`; mount the host attachment service or keep the request text-only. |

The plugin depends on the DSH `llm` and `credentials` services, and the plugin card additionally needs the DSH `settings` service and the `settings.models.footer` slot of the Models page. Image input additionally uses the host `attachments` service (and `fs` for read-only path bridging) when those are mounted. Catalog refresh uses the public Models.dev source and does not verify whether the key may call the OpenCode Go API; listing a model does not mean a request has already succeeded.

# Using OpenCode Go Live

English | [中文](usage.zh.md)

This guide targets a DeepSeek Harness installation whose Web profile already starts. The plugin provides the separate `opencode-go-live` route: once installed you can configure an API key on the DSH Models provider page and select dynamic catalog models in the model picker.

## Prerequisites and installation

**Runtime**: Node.js 22.19 or newer (the floor pi-ai declares), pnpm, and a DeepSeek Harness Web profile at 0.1.7-rc.1 or newer. The DSH Web profile must start correctly.

**Harness peer dependencies** (lower bound only):

| Package | Range |
| --- | --- |
| `@deepseek-ai/cordis` | `~4.0.4 \|\| ~4.0.5-alpha.1 \|\| ~4.1.0 \|\| ~4.2.0-alpha.1 \|\| ~4.3.0` (keeps its upper bound) |
| `@deepseek-ai/dsh-credentials` | `>=0.1.7-rc.1` |
| `@deepseek-ai/dsh-llm` | `>=0.1.7-rc.1` |
| `@deepseek-ai/dsh-llm-pi-ai` | `>=0.1.7-rc.1` |
| `@deepseek-ai/dsh-settings` | `>=0.1.7-rc.1` |

The host checks peers with `includePrerelease: true`. The four harness peers have no upper bound, so passing the version check does not guarantee API compatibility; Cordis keeps upper bounds because a major bump there is a protocol change, and its range names each line hosts shipped (`~4.2.0` alone would reject the `4.2.0-alpha.x` builds of dsh 0.2.3-alpha.2 through alpha.4).

**pi-ai**: the host must also provide `@earendil-works/pi-ai` `^0.87.1 || ^1.0.0`. DSH resolves this peer to the host's pi-ai at runtime, including linked source installs, and the range covers both the 0.87.1 line and the 1.x builds hosts ship (1.0.2, 1.1.0, 1.9.0, 1.11.0). The plugin's pi-ai `1.11.0` development dependency supplies its standalone build and tests and keeps its policy table in step with the current host line.

**Host API migration**: the plugin probes for each moved capability rather than branching on a version number.

| Capability | Older hosts | Newer hosts |
| --- | --- | --- |
| API-key well-formedness | `dsh-llm` `assertUsableApiKey` (up to 0.2.2-rc.1) | `dsh-credentials` `normalizeApiKey` (0.2.3-alpha.1 onward) |
| Client model catalog | `remote.session.modelCatalog()` (up to 0.2.3-alpha.3) | `remote.models.catalog()` (0.2.3-alpha.4 onward) |

### Install from npm

Installing from npm is recommended. Use the installed `dsh` CLI to add the published package to the Web profile:

```sh
dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live
```

Without a version or tag, this installs `latest`. Append `@0.5.4` to pin this release. Then restart the Web profile.

When running DSH from source, use this command from the DSH repository root:

```sh
pnpm dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live
```

Installation does three things:

1. adds the package's `cordis.patch.yml` to the Web profile bundle layer;
2. sets the default credential reference `OPENCODE_GO_LIVE_API_KEY`;
3. places the catalog snapshot at `cache/opencode-go-live.json` under the Harness home — `~/.dsh/cache/opencode-go-live.json` by default, or under `$DSH_HOME` when that variable is set.

Installation does not change the default model. Restart the Web profile after installing or updating the bundle; when running DSH from source, the main repository must already have build artifacts.

### Install from source

For development or debugging, run these commands from the DSH repository root. They clone the default `main` branch beside DSH, build it, and install that directory. If you already have a checkout on `main`, skip the clone command and use the checkout's path in the remaining commands:

```sh
git clone https://github.com/SkylerFee/dsh-llm-opencode-go-live.git ../dsh-llm-opencode-go-live
pnpm --dir ../dsh-llm-opencode-go-live install
pnpm --dir ../dsh-llm-opencode-go-live run check
pnpm dsh plugin --profile web add ../dsh-llm-opencode-go-live
```

The profile records a `link:` dependency on the plugin directory, so leave that directory in place. Confirm the built entry point is available through the profile:

```sh
ls ~/.dsh/profiles/web/node_modules/@skylerfee/dsh-llm-opencode-go-live/lib/index.js
```

If `DSH_HOME` is set, check `profiles/web/node_modules/` under that directory instead.

For an installation independent of the checkout, run `pnpm pack` in the built plugin directory and install the resulting tarball with `pnpm dsh plugin --profile web add /absolute/path/to/skylerfee-dsh-llm-opencode-go-live-0.5.4.tgz` from the DSH repository root.

Where the `dsh` CLI is already installed, the last line can also be `dsh plugin --profile web add ../dsh-llm-opencode-go-live` from the DSH repository root.

#### Switching a profile from the npm build to a local build

The host's plugin manager treats a package that already sits in the profile's dependencies as installed (`already-installed`) while HMR is available, so `add` is rejected until that entry is removed. `--profile` names the profile that is actually running — `desktop` for the desktop app, `web` for the Web client.

```sh
# 1) Build the local plugin; lib/ is gitignored and produced by the build
cd /path/to/dsh-llm-opencode-go-live
pnpm install
pnpm run check

# 2) Switch the profile over. Without a `dsh` CLI, call the CLI entry from the
#    DSH checkout directly; it forwards the arguments to the profile's pnpm.
DSH_CLI=/path/to/deepseek-harness/apps/cli/lib/bin.js
node "$DSH_CLI" plugin --profile desktop remove @skylerfee/dsh-llm-opencode-go-live
node "$DSH_CLI" plugin --profile desktop add /path/to/dsh-llm-opencode-go-live
```

The profile records a `link:` dependency on the checkout (a symlink inside `node_modules`). Once it points at your directory, **quit the host completely and start it again**; afterwards a rebuild plus a restart is enough:

```sh
readlink ~/.dsh/profiles/desktop/node_modules/@skylerfee/dsh-llm-opencode-go-live
```

Installing a `pnpm pack` tarball (`add /absolute/path/to/skylerfee-dsh-llm-opencode-go-live-0.5.4.tgz`) works as well. That records a `file:` dependency and copies the files, so **keep the tarball where it is** — do not put it in a temporary directory (such as `tmp/`) that gets cleaned up, or the next `pnpm install` fails to find it.

To return to the npm build:

```sh
node "$DSH_CLI" plugin --profile desktop remove @skylerfee/dsh-llm-opencode-go-live
node "$DSH_CLI" plugin --profile desktop add @skylerfee/dsh-llm-opencode-go-live@0.5.4
```

The same install and enable flow driven from the Web client's plugin page:

![Installing and enabling the plugin from the Web client's plugin page](img/install-plugin.gif)

## Configure the key and use a model

1. Start the Web profile, open **Settings → Models**, and find the plugin-owned **OpenCode Go (Live)** card.
2. The card shows only the key status and the model list by default. Click **Edit**, enter the OpenCode Go key in the **API Key** field, and apply it — or click **Cancel** to discard the input. The key is written to the DSH credentials service and the page never echoes the stored value; the status line indicates that the reference is known to hold a credential.
3. Wait for the dynamic catalog to load, expand the card's model list, or find the models under `opencode-go-live` in the model picker. Select one to start a conversation; to use it as the default model, choose this route and model in the DSH default-model settings.
4. Expanding the model list shows each model's monthly allowance for Go, Go Plus and Go Teams (for example `Go $15/mo · Plus $60/mo · Teams $20/mo`). This is an equivalent allowance, not an account balance; free models show `∞` and a tier the upstream omits shows a dash.
5. To check for upstream catalog changes immediately, click **Refresh model list** next to the model count. A transient notice then reports how many models were added, updated, and removed (or that the list is already up to date); a failed refresh keeps the last successful catalog and reports the failure. While refreshing, the button reads **Refreshing…** and is disabled.

The catalog comes from Models.dev and fetching it needs no API key; the key is resolved only when a request actually reaches the OpenCode Go API. If a selected model still cannot be called, use [Troubleshooting](#troubleshooting) below to separate credential errors from upstream responses.

![Saving the API key in the OpenCode Go (Live) card and choosing a live model in the model picker](img/add-key.gif)

![Clicking Refresh model list next to the model count; the transient notice reports the added, updated, and removed model counts](img/refresh.png)

Expanded, the model list groups models by vendor — each group header shows the vendor and its model count, order inside a group follows the card's **Model list order** setting (name ascending by default), and every model carries a line with its monthly allowance for Go, Go Plus and Go Teams:

![The model list grouped by vendor with per-model allowances for all three tiers; free models show ∞](img/model-list.png)

### The card's two settings

![The card's Model selector quota tier and Model list order selects with their explanatory lines](img/model-setting.png)

#### Model selector quota tier (`limitPlan`)

Picks which tier the session model selector shows: one of **Go** / **Go Plus** / **Go Teams**, defaulting to **Go**.

- It only affects the composer's model button and model rows; the Models page list still shows all three tiers.
- When the allowance for the chosen tier is unavailable no badge is shown and the label falls back to the bare model name; a free model (that tier is `null`) shows `∞`.
- The session badge comes from the host's **official `badge`** channel and is rendered natively by the host's `ModelSelect` (`Tag` styling). Switching the tier makes the host refresh the catalog and pick up the new tier's badge automatically.
- A region-limited model shows a warning-toned "Region-limited" badge instead of the allowance.

#### Model list order (`sort`)

Decides how models are ordered:

| Value | Meaning |
| --- | --- |
| `name-asc` (default) | Name ascending, case-insensitive |
| `name-desc` | Name descending |
| `quota-asc` | Allowance low to high |
| `quota-desc` | Allowance high to low |

- Allowance ordering follows whichever tier **Model selector quota tier** currently selects, so changing the tier changes the order too.
- Models with no data for that tier always sort last.
- Ordering applies only to this plugin's models — other providers keep their own order.
- Switching the setting triggers one catalog refresh so the new order takes effect immediately.

In the session model menu every model name is followed by the chosen tier's allowance (the tier is Go and the order is the default name ascending below). This is the official `badge` rendered by the host's native `ModelSelect`:

![The session model menu with each model showing the chosen tier's monthly allowance](img/model-select.png)

The composer's model button carries the same allowance, e.g. `$100/月  DeepSeek V4.1 Flash 1214` (the official `badge` renders before the name in the trigger):

![The composer model button showing the model name and the chosen tier's allowance](img/session-model.png)

The allowance badge never shrinks, so a narrow composer ellipsizes the model name rather than the amount. Rows in the `/model` slash command do not render the official `badge`, so they show no allowance there.

### Data-attribute markers

A model that is unavailable in some countries or regions shows a warning-toned "Region-limited" badge in the session model selector, rendered natively from the host's official `badge`.

In the **Models card list**, the model name still carries a **warning-triangle icon** (inheriting the row's text colour). Resting the pointer on the icon for about half a second shows the model's compliance notes:

- **Region-limited**: the model is unavailable in some countries or regions.
- **Trains on data**: the provider uses your requests to train models.
- **Not ZDR**: the provider retains request data; how long varies by provider.

The latter two appear only when the model actually has that attribute, and they never get **their own icons** — stacking several icons in one row hurts scanability.

The session selector now shows the "Region-limited" text badge instead of the triangle icon, with **no hover text**. Open the Models card to read the full compliance notes (trains on data, not ZDR).
- **The region marker cannot say where**: the official API returns a boolean, never a country list, so the plugin cannot tell whether you are affected. If a model fails locally, the likelier cause is the workspace's **Settings › Privacy › Regions** setting (Europe & United States by default) — a separate mechanism from `limited_regions`.

## Usage overlay

The card's **Show usage overlay** switch controls the bottom-right usage control and writes the plugin's `showBalanceOverlay` config.

- **Default on**: a fresh install shows the control, and the choice survives a profile restart.
- **Counts as on when the host cannot report the field** (for example before any config write).

The control has three forms, driven by the pointer and the buttons:

| Form | Look | Content | Buttons |
| --- | --- | --- | --- |
| **Collapsed** (default) | ring pill | the ring's arc length is the 5-hour used share; text reads e.g. `Go-38%` | none |
| **Brief** (hover) | horizontal pill | `Go` + bar + percent | expand, pin, refresh, close |
| **Full** (expand) | card | three billing windows + updated time + resize handle | collapse, pin, refresh, close |

**Collapsed** (the default): the ring's arc is the used share with the exact number beside it, and no buttons are shown.

![Collapsed: ring pill reading Go-2%](img/default-ring.png)

**Brief** (after the pointer enters the collapsed form): `Go` + bar + percent, with expand, pin, refresh, and close on the right. The body is display-only and clicking it does nothing.

![Brief: Go + bar + percent with four action buttons](img/hover-ring.png)

**Full** (after clicking Expand): the 5-hour, weekly, and monthly windows with usage and reset countdowns, plus the updated time at the bottom; the title-bar buttons become collapse, pin, refresh, and close.

![Full: three billing windows and the updated time](img/full-card.png)

> The animation below records the **older** two-form "chip ↔ full panel" interaction. It differs from the three forms above and is kept only for historical reference; the screenshots take precedence.

![The older chip expanding into the full panel](img/usage-view.gif)

**Colours and degradation**:

| State | Appearance |
| --- | --- |
| Room left | green |
| ≥80% | amber |
| `rate-limited` | error colour |
| No data | only the track is drawn; text reads `Go-…` |
| Failed query | text reads `Go-⚠` |

The ring's **value arc** carries the same meaning as the full panel. Its **track** uses a neutral grey so the full circle stays visible in both the light and the dark theme, and the bar's track uses the same grey so its unfilled part is visible in the light theme too.

| Action | Behavior |
| --- | --- |
| Move the mouse onto the collapsed form | Promotes it to the brief form, where all four action buttons appear. |
| Move the mouse off the brief form | Returns to the collapsed form automatically. |
| Click the Expand button | Enters the full form with the three billing windows. The brief body is display-only and clicking it does nothing — **this button is the only way in**. |
| Move the mouse off the full form | **Nothing happens.** The full form exists to read the windows, so only Collapse leaves it. |
| Click Collapse | Returns to the brief form; if the pointer is still over the control it stays brief, and only a pointer leave returns it to collapsed. |
| Click / Enter / Space on the collapsed form | Enters the brief form. Touch devices have no hover, so this is their only entry point. |
| Drag any form (while unpinned) | Moves it; anywhere on the full form except its buttons and the resize handle works as a drag handle. A click at the end of a drag is not treated as a click. |
| Click the pin button | Locks or unlocks the current position. The icon is a vector pin: **filled = pinned, hollow = unpinned**, and **the default is unpinned**. While pinned, none of the three forms can be dragged. |

The expand/collapse button is a vector square frame with an arrow: the arrow points **outward** in the brief form (expand) and **inward** in the full form (collapse). It is independent of pinning the position — the former decides the form, the latter whether the position can be dragged.

The full panel shows the OpenCode Go subscription usage across three billing windows:

| Window | Meaning |
| --- | --- |
| 5-hour | Rolling window carrying 20% of the monthly limit. |
| This week | Weekly window carrying 50% of the monthly limit. |
| This month | Monthly window carrying 100%; exhaustion reports `rate-limited`. |

Each row shows the percent, a bar, and a reset countdown; the bar turns amber near the limit and switches to the error color under `rate-limited`. The panel title bar carries:

| Button | Behavior |
| --- | --- |
| Expand / Collapse | Switches between the brief and full forms, sharing one state with the brief form's button. |
| Pin | Locks or unlocks the position, sharing one state with the brief form's button. |
| ⟳ Refresh | Queries immediately. The button has only two states: clickable, and **Refreshing…** (the glyph becomes a spinning loader and the button is disabled until the result arrives or the 20-second fallback timeout exits the animation). **It becomes clickable again the moment the animation ends** — there is no cooldown wait; consecutive refreshes are limited only by "one request at a time". With the system's "reduce motion" setting on, the icon stops spinning but still shows the loader and the "Refreshing…" label. |
| × Close | Writes the plugin's `showBalanceOverlay` to `false`, which **turns the Models-card switch off in step**; reopen that switch to show the control again. |

### Button tooltips

Rest the pointer on any of the overlay's icon buttons and after about 0.2s a tip appears below it describing what the button does (pin, expand/collapse, refresh, close). The plugin draws that bubble itself rather than relying on the browser's native tooltip, so it appears faster and follows the theme.

Moving the pointer away or pressing the button hides it immediately, and a disabled button (such as Refresh while a request is in flight) never shows a tip. The resize handle in the bottom-right corner still uses the native browser tooltip.

### Resizing the panel

The expanded panel has a resize handle in its bottom-right corner (two diagonal strokes, with a diagonal resize cursor):

| Action | Behavior |
| --- | --- |
| Drag the handle | Changes the panel's width and height together; the handle never moves the panel itself. |
| Arrow keys (with the handle focused) | ←/→ change the width and ↑/↓ the height, 16px per press. |
| Size limits | Minimum 200×120 and maximum 480×520; a smaller viewport shrinks the cap further (keeping a 24px margin), and it is never below the minimum. |

**Default size**: width 264px with content-driven height. Once resized, both dimensions are fixed and any overflow scrolls inside the content area (the title row and handle stay visible).

**What persists where**:

| Item | Stored in |
| --- | --- |
| Position, pinning, size | browser `localStorage`, keys `opencode-go-live.overlay.pos`/`.pinned`/`.size` |
| Whether the control is shown | plugin config `showBalanceOverlay` |
| The current form | not persisted; a reload always starts collapsed |

A hand-edited size or a smaller window converges to the legal range on mount. The form itself is driven by the pointer and the buttons.

### Data source

The host queries `https://opencode.ai/zen/go/v1/usage` with the credential named by `apiKeyEnv` and hands only the normalized usage to the browser through `GET /api/opencode-go-live/balance` — the **API key never leaves the host process**.

That endpoint does not appear in OpenCode's public documentation and is an upstream implementation convention; if upstream changes it, the panel reports a failed query rather than affecting model calls.

### When it queries

- once on mount;
- then every 5 minutes;
- on demand from the refresh button (never more than once per 10 seconds);
- after the key is updated.

## Configuration reference

The bundled `cordis.patch.yml` already sets `catalog.cachePath` to `dshHomePath('cache', 'opencode-go-live.json')`, so an installed bundle persists the catalog by default. When mounting the Cordis plugin by hand, these fields are available in the owning config; `apiKeyEnv` holds the credential reference name, not the key value:

```yaml
llm-opencode-go-live:
  apiKeyEnv: OPENCODE_GO_LIVE_API_KEY
  catalog:
    cachePath: /absolute/path/to/opencode-go-live.json
    refreshOnStart: true
    refreshIntervalMs: 600000
    refreshTimeoutMs: 30000
    refreshRetryMinMs: 60000
    refreshRetryMaxMs: 600000
  showBalanceOverlay: true
  limitPlan: go
  sort: name-asc
```

#### Credentials

| Field | Default | Effect |
| --- | --- | --- |
| `apiKeyEnv` | `OPENCODE_GO_LIVE_API_KEY` | Reference resolved by the DSH credentials service on every model call; independent of the reference the built-in `opencode-go` route uses. |

#### Catalog cache

| Field | Default | Effect |
| --- | --- | --- |
| `catalog.cachePath` | `dshHomePath('cache', 'opencode-go-live.json')` | Absolute path; the bundle points it at `cache/opencode-go-live.json` under the Harness home (`~/.dsh/cache/opencode-go-live.json` by default, or under `$DSH_HOME`), which is how the catalog survives restarts. Only a hand-mounted plugin that leaves it unset keeps the catalog in memory. |

#### Refresh schedule

| Field | Default | Effect |
| --- | --- | --- |
| `catalog.refreshOnStart` | `true` | Refresh the catalog from Models.dev at startup. |
| `catalog.refreshIntervalMs` | `600000` (10 minutes) | Interval for later refreshes in milliseconds; `0` disables scheduled refreshes. Lowering it raises the request rate against Models.dev proportionally. |
| `catalog.refreshTimeoutMs` | `30000` | Shared timeout budget for one catalog refresh, in milliseconds; the catalog fetch and the allowance/attribute fetch share it, and when it runs out the whole refresh fails and the previous snapshot is kept. `0` disables the timeout. |
| `catalog.refreshRetryMinMs` | `60000` | Wait before retrying after a failed refresh, in milliseconds; each consecutive failure doubles it. `0` retries immediately. |
| `catalog.refreshRetryMaxMs` | `refreshIntervalMs` | Upper bound for that backoff, in milliseconds; defaults to the regular interval so a failure is never retried less often than the schedule. |

#### Display

| Field | Default | Effect |
| --- | --- | --- |
| `showBalanceOverlay` | `true` | Whether the usage overlay is shown; the Models card switch reads and writes it, and the host runtime never consumes it. |
| `limitPlan` | `go` | Which allowance tier the session model selector shows: one of `go`, `go-plus`, `go-teams`. The Models card select reads and writes it. The host runtime reads it too: both `quota-*` ordering and the allowance in the model's official `badge` follow this tier. An unknown tier fails config resolution instead of silently falling back. |
| `sort` | `name-asc` | Model list order: `name-asc`, `name-desc`, `quota-asc`, or `quota-desc`. The Models card select reads and writes it; ordering is applied to the snapshot during a catalog refresh, so it reaches the session selector, the Models card, and the `/model` popup alike. An unknown value fails config resolution. |

The catalog fields belong to plugin config; the plugin's Models card edits the API key, toggles the usage overlay, picks the allowance tier and the order, and can refresh the model catalog on demand. A refresh first tries to restore the snapshot; a failed refresh (including a failed allowance/attribute fetch or the shared timeout budget running out) retains the most recent successful snapshot as a whole, models and allowances together. The API key is never written to the catalog snapshot.

## Troubleshooting

| Symptom | Check and fix |
| --- | --- |
| The OpenCode Go (Live) provider is missing | Check that the plugin is installed in the current `web` profile, restart that profile, and look for plugin load errors in the startup log. |
| The plugin installs but the provider never appears, and `lib/index.js` is missing from the installed package | Build the source checkout with `pnpm run check`, then install its directory again or pack and install its tarball. |
| The provider is visible but has no live models | Check whether the DSH process can reach Models.dev; the first load has no snapshot and keeps an empty catalog, and a failed startup refresh writes a warning. |
| `MISSING_CREDENTIAL` is returned | Save the API key in the plugin's Models card; confirm the running DSH uses the same profile and credential reference. Upgrading from a build whose default reference was `OPENCODE_GO_API_KEY` requires entering the key once more for this card. |
| A model is selectable but API calls fail | Catalog loading and model calls are independent. Check DSH call errors and service logs, and use the error code to separate authentication, permission, rate-limit, and network problems; never paste keys into logs or tickets. |
| A reply ends after a single token with `max-tokens`, or compaction reports `summarization truncated at the token cap` | The host replays historical usage as zero, so pi-ai falls back to character estimates and can clamp the output cap to an unusable value. The plugin detects this clamp, raises the temporary context window only for that request, restores a usable output cap, and writes a `pi-ai clamped max_tokens` warning; the registered model window and catalog are unchanged. If it still happens, retry in a new session or shorten the context first and capture that warning. |
| Old models still show after a refresh | Check the refresh warning; the plugin retains the last successful catalog when the source fails, every entry is rejected, or the snapshot cannot be saved. |
| The switch is on but no overlay appears | The overlay lives on the browser frame's floating layer, so confirm the page is the Web client rather than a terminal session; if the panel's × was used, the Models-card switch was turned off in step — turn it back on. |
| Only a small ring appears in the corner | That is the collapsed default form: the ring shows the 5-hour used share with `Go-<percent>` beside it, promotes to the brief form on hover, and returns there when the mouse leaves. |
| The overlay cannot be dragged | It is pinned; click the pin button (filled means pinned) to unlock it. All three forms can then be dragged. |
| Dragging the overlay at the top moves the whole window | An older defect: the host composes window drag regions by geometry, and an overlay moved to the top overlapped a drag row without being subtracted. This fix subtracts the whole overlay with `no-drag` and asks the host to re-collect the drag regions after expanding, moving, resizing, or a data change; it takes effect after upgrading the plugin and reloading the client. |
| The panel stays expanded after the mouse leaves | That is deliberate: the full form exists to read the three billing windows, and only Collapse returns it to the brief form. |
| The panel is too narrow/tall, or resizing does nothing | The size is limited to between 200×120 and 480×520 and never exceeds the viewport; drag the bottom-right handle, or focus it and use the arrow keys. Clearing `opencode-go-live.overlay.size` restores the default width and content-driven height. |
| The position or pinned state is wrong | These preferences live in the browser's `localStorage` (keys `opencode-go-live.overlay.*`); clear them to restore the defaults (bottom-right, unpinned, default size). The form itself is not persisted, so a reload always starts collapsed. |
| The overlay reports a missing API key | The card has no saved key yet, or this profile uses a different credential reference; enter and apply the key in the card. |
| The overlay reports no OpenCode Go subscription | Upstream answered 403, meaning the key's account has no Go subscription (the Zen prepaid balance is outside this panel's scope). |
| The overlay reports a failed query | The host cannot reach `https://opencode.ai/zen/go/v1/usage`, or upstream has moved that endpoint; model calls are unaffected — check against the endpoint note above. |
| The refresh button will not click | It is disabled only while the current request is in flight (the tooltip reads "Refreshing…" and a loader spins); it becomes clickable again as soon as the result arrives or the 20-second fallback timeout fires. There is no post-refresh cooldown wait. |
| I refreshed but the numbers did not change | Upstream usage changes slowly, so the percentages often stay identical; check the "Updated" time at the panel footer to confirm the request took effect (it is always a 24-hour `HH:MM:SS`, e.g. `Updated 14:30:05`). |

`opencode-go-live` never falls back to the built-in `opencode-go`. To fall back, explicitly select the built-in route in the model picker or the default-model settings.

## Development verification

Run `pnpm run check` in the plugin checkout for the TypeScript build and offline tests; run `pnpm pack --dry-run` before publishing to inspect the package contents. Tests use fixed catalog and usage doubles and never reach the real model API or usage endpoint. See the [architecture document](opencode-go-live-dynamic-catalog-design.md) for how the catalog and the call paths are implemented, and the [usage overlay design](opencode-go-live-balance-overlay-design.md) for the data source and route contract.

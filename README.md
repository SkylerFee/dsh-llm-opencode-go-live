# @skylerfee/dsh-llm-opencode-go-live

English | [中文](README.zh.md)

[![CI](https://github.com/SkylerFee/dsh-llm-opencode-go-live/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SkylerFee/dsh-llm-opencode-go-live/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) [![Node: >=22.19](https://img.shields.io/badge/Node-%3E%3D22.19-brightgreen.svg)](https://nodejs.org) [![Release: v0.5.2](https://img.shields.io/badge/release-v0.5.2-orange.svg)](https://github.com/SkylerFee/dsh-llm-opencode-go-live/releases) [![npm downloads](https://img.shields.io/npm/dt/@skylerfee/dsh-llm-opencode-go-live.svg?label=npm%20downloads)](https://www.npmjs.com/package/@skylerfee/dsh-llm-opencode-go-live) [![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/skylerfee/dsh-llm-opencode-go-live) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

An OpenCode Go live model catalog plugin for DeepSeek Harness. It reads the `opencode-go` catalog from Models.dev, registers the separate `opencode-go-live` route, contributes its own Models settings card, and uses pi-ai for model requests. The model list shows each model's monthly equivalent allowance for Go, Go Plus and Go Teams, and can be ordered by name or allowance in either direction. The card can refresh the catalog on demand and reports the added, updated, and removed model counts in a transient notice. The session model selector shows the selected tier's allowance beside each model through the host's official `badge` channel, with a warning-toned badge for region-limited models. The built-in `opencode-go` route remains available. A switch in that card renders the OpenCode Go subscription usage in a frame-wide floating panel.

## Quick Start

**Runtime**: Node.js 22.19 or newer (the floor pi-ai declares), pnpm, and DeepSeek Harness 0.1.7-rc.1 or newer.

**Peers**: `@deepseek-ai/cordis` `~4.0.4 || ~4.0.5-alpha.1 || ~4.1.0 || ~4.2.0-alpha.1 || ~4.3.0` together with `@deepseek-ai/dsh-credentials`, `@deepseek-ai/dsh-llm`, `@deepseek-ai/dsh-llm-pi-ai` and `@deepseek-ai/dsh-settings` at `>=0.1.7-rc.1`. The four harness peers declare a lower bound only.

The host checks them with `semver.satisfies(version, range, { includePrerelease: true })`, so prereleases compare like ordinary versions. The four harness peers have no upper bound; passing the version check does not guarantee API compatibility. Cordis keeps upper bounds because a major bump there is a protocol change: the range lists every line hosts have shipped (`~4.1.0` for dsh 0.2.2-rc.1 through 0.2.3-alpha.1, `~4.2.0-alpha.1` for 0.2.3-alpha.2 through 0.2.3-alpha.4 — a bare `~4.2.0` would exclude those prereleases; `~4.3.0` for 0.4.0-rc.1). The image-input hooks it wires in ship in those versions.

**Development dependencies track the host line**: all five harness packages (including `@deepseek-ai/cordis`) are pinned to the current host line (four at `0.4.0-rc.1`, cordis at `4.3.0`, pi-ai at `1.11.0`), guarded by a test that requires the four harness peers to share one version. This is not tidiness: the plugin hand-constructs internal adapter structures (`ResolvedPiAiProviderProfile`, `PiAiAdapterOptions`), and only a matching development dependency makes `tsc` check those literals against the host's real declarations. Once the version lags, the compiler cannot see fields the host added — that is how 0.3's `maxRequestImages`, `imageOffloadCountQuantum` and `requestImageBudgetCount` were missed: with them absent, `Math.floor(maxRequestImageBytes / undefined / 4)` yields `NaN`, so the image budget check silently stops working. Nothing throws and nothing crashes; the behaviour is simply wrong. With the upgrade in place, the same omission is `TS2741 Property ... is missing`.

**pi-ai**: the host must also provide `@earendil-works/pi-ai` `^0.87.1 || ^1.0.0`. DSH resolves this peer to the host's pi-ai at runtime, including linked source installs, and the range covers both the 0.87.1 line and the 1.x builds hosts ship (1.0.2, 1.1.0, 1.9.0, 1.11.0). The plugin keeps pi-ai `1.11.0` as a development dependency to match the current host line: its policy table is derived from the pi-ai model catalog, so pinning an older build silently downgrades protocols the host gained (1.9.0 added `google-generative-ai`).

**Host API migration**: the plugin reaches two APIs that moved between host lines and probes for each by capability rather than by version number:

| Capability | Older hosts | Newer hosts |
| --- | --- | --- |
| API-key well-formedness | `dsh-llm` `assertUsableApiKey(raw, pkg, ref)` (up to 0.2.2-rc.1) | `dsh-credentials` `normalizeApiKey(raw)` (0.2.3-alpha.1 onward) |
| Client model catalog | `remote.session.modelCatalog()` (up to 0.2.3-alpha.3) | `remote.models.catalog()` (0.2.3-alpha.4 onward) |

No published host has both or neither, so the two branches cover the whole line.

Install from npm (recommended) into the Web profile with the installed `dsh` CLI:

```sh
dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live
```

This installs the npm `latest` tag. To pin this release, append `@0.5.2`. When running DSH from source, use `pnpm dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live` from the DSH repository root. The [usage guide](docs/usage.md#install-from-npm) covers npm installation and the source-checkout and tarball alternatives for development.

Installing the package and enabling it from the Web client's plugin page:

![Installing and enabling the plugin from the Web client's plugin page](docs/img/install-plugin.gif)

Restart the Web profile. Open **Settings → Models**, click **Edit** in the plugin-owned **OpenCode Go (Live)** card, enter your API key, and apply it. Choose a model under `opencode-go-live` in the model picker. DSH stores the key through its credentials service under the default reference `OPENCODE_GO_LIVE_API_KEY`, which is deliberately distinct from the `OPENCODE_GO_API_KEY` that the Models page derives for the built-in `opencode-go` route, so the two routes never share one credential record. The bundle stores a catalog snapshot at `cache/opencode-go-live.json` under the Harness home — `~/.dsh/cache/opencode-go-live.json` by default, or under `$DSH_HOME` when that variable is set. Installation does not change the default model.

The card's **Show usage overlay** switch controls a bottom-right usage control (default on when unconfigured). It has three forms:

| Form | Reached by | Content |
| --- | --- | --- |
| **Collapsed** (default) | — | small ring pill; the arc length is the 5-hour used share, text such as `Go-38%` |
| **Brief** | hovering | `Go` + bar + percent, plus expand, pin, refresh, and close buttons |
| **Full** | clicking Expand | the OpenCode Go subscription usage percent and reset time for the rolling 5-hour, weekly, and monthly windows |

The full form ignores the pointer leaving — only Collapse returns it to the brief form, and a further pointer leave returns it to collapsed.

- **Tooltips**: resting the pointer on an icon button for about 0.2s shows a plugin-drawn tip describing it.
- **Dragging and pinning**: all three forms are draggable while unpinned; the pin button toggles pinning (filled = pinned, hollow = unpinned, off by default).
- **Resizing**: the full form resizes from its bottom-right handle (minimum 200×120, maximum 480×520, capped by the viewport) or with the arrow keys in 16px steps.
- **Close**: its close button turns that switch off in step.

The host queries `https://opencode.ai/zen/go/v1/usage` with the same credential. That endpoint does not appear in OpenCode's public documentation and is an upstream implementation convention. The key resolves only on the host and never reaches the browser. Field reference and troubleshooting live in the [usage guide](docs/usage.md#usage-overlay).

The overlay in the browser. The three forms, in order: **collapsed** (the default — ring plus `Go-2%`, no buttons), **brief** (on hover — `Go` + bar + percent, with expand, pin, refresh, and close buttons), and **full** (after clicking Expand — the three billing windows plus the updated time):

| Collapsed (default) | Brief (hover) | Full (expand) |
| --- | --- | --- |
| ![Collapsed: ring pill reading Go-2%](docs/img/default-ring.png) | ![Brief: Go + bar + percent with four buttons](docs/img/hover-ring.png) | ![Full: three billing windows and the updated time](docs/img/full-card.png) |

The animation below records the **older** two-form "chip ↔ full panel" interaction. Its forms differ from the table above and it is kept only for historical reference:

![The older chip expanding into the full panel](docs/img/usage-view.gif)

The plugin's card in **Settings → Models** — saving the API key in the editor, the dynamic model list after the catalog resolves, and the live models in their own group in the model picker, with the reasoning level beside them:

![Saving the API key in the OpenCode Go (Live) card and choosing a live model in the model picker](docs/img/add-key.gif)

Refreshing the catalog on demand — click **Refresh model list** next to the model count and a transient notice reports the added, updated, and removed model counts:

![Clicking Refresh model list in the OpenCode Go (Live) card](docs/img/refresh.png)

The model list is grouped by vendor and shows each model's monthly allowance for Go, Go Plus and Go Teams; free models show `∞`:

![The model list grouped by vendor with per-model monthly allowances](docs/img/model-list.png)

Two selects on the card: **Model selector quota tier** picks which tier the session model selector shows, and **Model list order** orders the list by name or allowance in either direction.

![The card's quota tier and model list order selects](docs/img/model-setting.png)

The session model menu and the composer's model button both carry the chosen tier's allowance — rendered natively by the host from the official `badge` (after the model name in the menu and option rows, before it on the composer button). Region-limited models show a warning-toned "Region-limited" badge instead.

![The session model menu with each model showing the chosen tier's allowance](docs/img/model-select.png)

![The composer model button showing the model name and its allowance](docs/img/session-model.png)

## Documentation

- [Usage guide](docs/usage.md): installation, key setup, configuration, and troubleshooting.
- [Architecture](docs/opencode-go-live-dynamic-catalog-design.md): component responsibilities, Mermaid data-flow and sequence diagrams, catalog refresh, and request behavior.
- [Usage overlay design](docs/opencode-go-live-balance-overlay-design.md): data-source contract, the host balance route, the display switch, and the test plan.
- [Development and release](docs/development-and-release.md): feature and bug-fix PRs, verification, version tags, and GitHub pre-releases.

The plugin requires the DSH `llm` and `credentials` services; the Web settings page also uses `settings`, and the usage overlay additionally needs the browser carrier `connection` (without it the plugin runs normally and simply registers no balance route). A failed refresh (including a failed catalog or allowance/attribute fetch, or the shared timeout budget running out) retains the whole last successful snapshot, allowances included, instead of updating only half of it. With no catalog, the provider remains visible but has no live models. Calls without a credential return `MISSING_CREDENTIAL`. A visible model does not establish that the upstream API will authorize its requests.

Image inputs (a `read_image` tool result or a pasted screenshot) are resolved through the host's durable attachment service, exactly as on the built-in routes; when no attachment service is mounted, a request carrying an image fails with `UNSUPPORTED_CONTENT` instead of silently dropping it. File attachments never reach any provider as bytes: request assembly projects every file block to deterministic handle text on all routes. Declared input modalities follow the remote catalog's `modalities.input` (text and image), and a model that declares no image input receives text-only image placeholders.

## Verification

**Verified on macOS only.** The plugin's installation, the catalog refresh against the live Models.dev source, the Models settings card, and model calls were all exercised on a single macOS machine; Linux and Windows have not been run.

CI executes the build and the offline test suite on `ubuntu-latest`. That is a build signal, not a runtime verification: the tests use fixed catalog doubles, and no automated run reaches the real OpenCode Go API.

## License

MIT © 2026 SkylerFee — see [LICENSE](LICENSE).

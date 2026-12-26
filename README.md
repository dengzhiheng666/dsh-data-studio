<div align="center">

<a href="docs/assets/readme/hero.en.jpg" title="Open full-resolution image">
  <img src="docs/assets/readme/hero.en.jpg" alt="dsh-data-studio — Your data, in dialogue. Native Data Studio for DeepSeek Harness." width="100%"  />
</a>
# dsh-data-studio

**Your data, in dialogue.** A governed analytics workspace that docks beside your DeepSeek Harness conversations — with SQL, pivots, 20 chart types, dashboards, cited reports, a knowledge base and automations in one place. Your native DSH agent works in the same workspace through 15 plugin-local tools.

<a href="https://www.npmjs.com/package/dsh-data-studio"><img src="https://img.shields.io/npm/v/dsh-data-studio?color=CB3837&amp;logo=npm&amp;logoColor=white" alt="npm version"></a>
<a href="#quality"><img src="https://img.shields.io/badge/tests-159%20passing-16A34A" alt="159 tests passing"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-2563EB" alt="License Apache 2.0"></a>
<a href="#quick-start"><img src="https://img.shields.io/badge/DeepSeek%20Harness-0.3.x-0F766E" alt="DSH 0.3.x"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/stargazers"><img src="https://img.shields.io/github/stars/dengzhiheng666/dsh-data-studio?style=flat&amp;color=0F766E" alt="GitHub stars"></a>
<a href="https://dengzhiheng666.github.io/dsh-data-studio/"><img src="https://img.shields.io/badge/architecture-explorer-0F766E" alt="Interactive architecture explorer"></a>

<p>
  <a href="#demo">Demo</a>&nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a>&nbsp;·&nbsp;
  <a href="#gallery">Screenshots</a>&nbsp;·&nbsp;
  <a href="#workspaces">Workspaces</a>&nbsp;·&nbsp;
  <a href="#agent">Agent workflow</a>&nbsp;·&nbsp;
  <a href="#security">Security</a>&nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>&nbsp;·&nbsp;
  <a href="CHANGELOG.md">Changelog</a>&nbsp;·&nbsp;
  <a href="README.zh-CN.md">简体中文</a>
</p>

<sub><b>v0.1.4</b> · Guided tour + documentation release · 8 workspaces · 15 native agent tools · Built-in bilingual demo · Tested on DSH 0.3.0-rc.5 (Windows Desktop)</sub>

</div>

---

<a id="overview"></a>
## Why dsh-data-studio?

> Most analytics tools ask you to leave the conversation. dsh-data-studio puts the workspace next to it — same DSH model, same permissions, same session.

| Pillar | What it means for you |
| --- | --- |
| **Native to DSH** | Docks in the right sidebar, expands to fullscreen, and shares one Host workspace with the native chat. No Python sidecar, no second model client, no plugin API key. |
| **One complete loop** | Data → SQL → Pivot → Charts → Dashboard → Analysis → Knowledge → Automation. Exploration stays connected to the story you publish and the routine you automate. |
| **Guardrails in the Host** | Read-only SQL by default, explicit per-source write access, workspace-contained paths, memory-only database passwords, human-approved SQL edits and no hidden model calls. |
| **Evidence you can inspect** | 159 automated tests, a deterministic bilingual insurance demo, real UI captures in this README, and a codebase that runs as a pure Node plugin inside DSH. |

**At a glance:** 8 workspaces · 15 `data_studio_*` agent tools · 20 chart types · 14-step in-app guided tour · workspace files, SQLite/Access and 5 live databases · built-in Chinese and English demo.

---

<a id="demo"></a>
## Demo

<div align="center">

<a href="docs/assets/readme/demo.en.mp4" title="Watch the full dsh-data-studio tour">
  <a href="docs/assets/readme/demo.en.gif" title="Open full-resolution image">
    <img src="docs/assets/readme/demo.en.gif" alt="dsh-data-studio product tour: Dashboard, SQL, Relationships, Pivot, Charts, Analysis, Knowledge, Automation, and the native agent workflow" width="880"  />
  </a>
</a>

<sub>▶ <a href="docs/assets/readme/demo.en.mp4"><b>Watch the full tour (MP4, ~55 s)</b></a> · Real UI captures from the built-in insurance demo workspace.</sub>

</div>

### Try it in 30 seconds

1. Open **Data Studio** from a conversation header action or the right-sidebar guide card, then choose **Demo**. Browsing the demo needs no API key; AI features use your existing DSH model and permissions.
2. Start on **Dashboard**, or follow the guided tour if it opens. Walk the tabs left to right and open **Data → Relationships** to explore four linked SQLite databases, 12 tables and 19 links.
3. Choose **Exit Demo** to return to your real workspace. Demo edits live only in Host memory and never overwrite real files.

The included demo ships in Chinese and English: 4 SQLite databases, 12 tables, 8 saved queries, 3 pivots, 6 charts, a 12-widget dashboard, a 6-section report with 3 live charts and 5 citations, 8 knowledge documents per language and a 6-step monthly runbook.

### Prefer a guided hand? Take the built-in tour.

A **14-step interactive tour** walks through all eight workspaces using the demo — switching views, spotlighting the relevant surface and restoring your previous workspace when you finish. It starts automatically in an empty workspace (after any other DSH dialog has cleared) and can be replayed anytime from **Tour** in the header. Use **Next / Back**, the progress dots or `←` / `→`; press `Esc` to close. Tick **Don’t auto-start this tour again** to stop automatic launches. Your real data is never modified during the tour.

<p align="center">
  <a href="docs/assets/readme/tour.en.jpg" title="Open full-resolution image">
    <img src="docs/assets/readme/tour.en.jpg" alt="The 14-step guided tour spotlighting the dashboard workspace, with step navigation, progress dots and an auto-start opt-out" width="100%"  />
  </a>
</p>

---

<a id="quick-start"></a>
## Quick start

**Requirements:** DeepSeek Harness `^0.3.0-rc.5`. Verified on DSH **0.3.0-rc.5** with Windows Desktop.

### Install from npm

In **DSH → Plugins → Add plugin**, search for `dsh-data-studio`; or use the CLI:

```powershell
dsh plugin add dsh-data-studio
```

If your DSH build asks you to confirm or reload after installing a plugin, follow its prompt. Then:

1. Open any conversation and choose **Data Studio** in the header (or the right-sidebar guide card). The right-sidebar tab is remembered; the header action reopens it if you close it.
2. Choose **Demo** for a zero-setup tour, or **Add source** to connect your own data.
3. Use the right-sidebar fullscreen control for a wider BI surface, and return to the side-by-side view whenever you want to ask the agent about what you see.

The plugin opens once for the session already on screen and is scoped to that session's workspace. Existing **Kung Fu Whale** Data Studio workspaces open directly from `.kungfu-studio/studio.json`; unknown fields are preserved.

### Run from source

Developed and tested with **Node.js 24**.

```powershell
git clone https://github.com/dengzhiheng666/dsh-data-studio.git
cd dsh-data-studio
npm ci
npm run check
```

`npm run check` rebuilds `client.js` (an esbuild bundle loaded by DSH's client module loader) and runs the test suite. Load the checkout as a local plugin in your DSH profile to try local changes.

---

<a id="gallery"></a>
## See it in action

Real captures from the bilingual insurance demo. Every screen below is part of the same workspace. **Click any image to open it at full resolution.**

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/dashboard.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/dashboard.en.jpg" alt="Data Studio dashboard with KPI cards, target attainment waterfall, monthly trend and premium-mix donut" width="100%"  />
      </a>
      <br/><sub><b>Dashboard</b> — KPI cards, waterfall, trend and mix, driven by live queries.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/sql.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/sql.en.jpg" alt="SQL editor with syntax highlighting, saved queries, read-only status and query result table" width="100%"  />
      </a>
      <br/><sub><b>SQL</b> — schema-aware completion, read-only status, saved queries and result tools.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/relations.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/relations.en.jpg" alt="Interactive relationship graph across four demo SQLite databases with 12 tables and 19 links" width="100%"  />
      </a>
      <br/><sub><b>Relationships</b> — 4 databases, 12 tables and 19 links in an explorable map.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/pivot.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/pivot.en.jpg" alt="Pivot table with fields board, heatmap colouring, row totals and column totals" width="100%"  />
      </a>
      <br/><sub><b>Pivot</b> — drag-and-drop fields, heatmap, totals and number formats.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/charts.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/charts.en.jpg" alt="Donut chart for premium mix by product, with chart picker and a type-aware settings inspector" width="100%"  />
      </a>
      <br/><sub><b>Charts</b> — 20 chart types and a type-aware inspector; export SVG or PNG.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/analysis.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/analysis.en.jpg" alt="Analysis report with three live charts, editable sections and a report outline" width="100%"  />
      </a>
      <br/><sub><b>Analysis</b> — live report charts, editable sections and numbered citations.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/knowledge.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/knowledge.en.jpg" alt="Knowledge workspace with a document viewer, chunk citations and a document list" width="100%"  />
      </a>
      <br/><sub><b>Knowledge</b> — workspace-scoped documents, ranked excerpts and citation snapshots.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/automation.en.jpg" title="Open full-resolution image">
        <img src="docs/assets/readme/automation.en.jpg" alt="Automation runbook showing a monthly schedule and deterministic refresh, export and logging steps" width="100%"  />
      </a>
      <br/><sub><b>Automation</b> — manual or scheduled refresh/export/log runbooks with history.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <a href="docs/assets/readme/data.en.jpg" title="Open full-resolution image">
    <img src="docs/assets/readme/data.en.jpg" alt="Data browser with a table of insurance sales rows, column metadata and source explorer" width="100%"  />
  </a>
  <br/><sub><b>Data browser (Data → Browse)</b> — filter, search, sort and page through a table; save a filtered view as a read-only snapshot or turn it into SQL.</sub>
</p>

---

<a id="workspaces"></a>
## Eight workspaces, one flow

| Workspace | What it does | Power features |
| --- | --- | --- |
| **Data** | Browse, filter and understand every source. | Excel-style per-column filters, search, server-side paging and sorting, column metadata, explorer actions, CSV export. Save a filtered table as a personal read-only SQLite snapshot with a ready reader query. **Relationships** maps declared, inferred, shared-key and junction links with cardinality, confidence, search, drag, zoom and inspectors. |
| **SQL** | Write, run and review queries with confidence. | CodeMirror 6 editor with context-aware completion, dialect and permission diagnostics, selection or statement execution (`Ctrl/⌘+Enter`), saved queries and history. Filter, sort and export results; turn results into a new saved query or a read-only snapshot. **AI insights** and inline SQL, result, cell and element references connect the editor to DSH chat. |
| **Pivot** | Slice data without formulas. | Drag fields into Rows, Columns, Values and Filters (up to 4 row and 3 column fields). `sum`, `avg`, `count`, `min`, `max`, `countDistinct`; independent row/column/grand totals; sticky headers; heatmap palettes, intensity and legend; number formats, sorting and CSV export. |
| **Charts** | Turn query or pivot results into a visual. | 20 chart types, linked-pivot or direct-query data. A type-aware inspector shows only applicable controls: titles, number formats, labels, legend, axes/grid, category sort, Top N + Other bucket, stacking, reference lines, trendline + R² and per-chart settings. Export SVG or PNG. |
| **Dashboard** | Compose KPIs, charts, pivots and notes. | Responsive grid (12 columns by default), KPI, chart, pivot and Markdown widgets. Layout mode with move/resize controls, auto-arrange, per-widget settings and live data loading. |
| **Analysis** | Draft structured, evidence-backed reports. | Report charts at the top, outline, goals and templates, per-section briefs, Markdown edit/preview, Markdown and HTML export. Numbered citations link to saved source notes with excerpt, heading, query and chunk id. |
| **Knowledge** | Keep the context behind your analysis. | Workspace-scoped SQLite index. Add pasted text, upload TXT, Markdown, HTML, PDF or DOCX, or fetch a static public web page. Local ranked lexical retrieval (CJK bigrams + Latin tokens), chunk viewer, tags and traceable search results. |
| **Automation** | Run the routine while DSH is open. | Manual, interval, daily, weekly or monthly runbooks. Deterministic steps refresh queries, pivots or charts; export query CSV, analysis Markdown or dashboard JSON; write a notification log. Enable/disable and inspect run history. |

### Data sources

- **Workspace files:** CSV, TSV, TXT (delimiter or fixed-width layouts), JSON, JSONL, XLSX/XLSM (first sheet), Parquet and SQLite.
- **Local databases:** SQLite files and Access `.mdb` / `.accdb` files (materialised through a local read-only cache for Access).
- **Live databases:** PostgreSQL, MySQL/MariaDB, SQL Server, Oracle and Trino through their Node drivers.
- **Existing KFW workspaces:** reads and writes `.kungfu-studio/studio.json` in place and keeps fields it does not know about.

---

<a id="agent"></a>
## Works with your agent

dsh-data-studio is built for two-way work, not a one-way “Ask AI” button.

- **Page → chat.** Highlight SQL, reference a result snapshot, right-click a cell or reference any page element. The plugin inserts a native DSH composer quote; **nothing is sent automatically**.
- **Chat → workspace.** The agent calls 15 plugin-local `data_studio_*` tools against the same Host workspace. Page writes are revision-synced, so the UI refreshes live when the agent creates or edits an asset.
- **Human review for SQL.** Edit proposals are stored as pending and rendered as red/green blocks inside the SQL editor. Accept or reject each changed line or structural block; accepted lines are written back, rejected lines restored. The agent never gets a direct data-write tool.
- **Same model, permissions and session log.** AI buttons send a normal message through DSH. There are no hidden model calls, no plugin-stored model key and no separate tool registry outside the `data_studio_*` namespace.

| From the UI | Inline marker | Agent tool | Context it unlocks |
| --- | --- | --- | --- |
| SQL selection | `sqlref_…` | `data_studio_sql_reference` | Selected SQL and line range, full current query and original snapshot, schema, recent runs and pending proposals. |
| Query result | `resref_…` | `data_studio_result_reference` | Snapshot metadata, column statistics, bounded row pages, executed SQL, history, schema and proposals. |
| Data cell | `cellref_…` | `data_studio_cell_reference` | Full row, key/identity strategy, write readiness, source schema, related queries and guidance. |
| Any element | `elref_…` | `data_studio_element_reference` | Captured element context, freshest matching asset, active workspace context, compact asset inventory and guidance. |

<details>
<summary><b>All 15 plugin-local tools</b></summary>

- **Workspace & data:** `data_studio_status`, `data_studio_sources`, `data_studio_query`, `data_studio_assets`, `data_studio_open`
- **Knowledge:** `data_studio_knowledge_list`, `data_studio_knowledge_search`, `data_studio_knowledge_get`, `data_studio_knowledge_add`, `data_studio_knowledge_delete`
- **References & review:** `data_studio_sql_reference`, `data_studio_sql_propose_edit`, `data_studio_result_reference`, `data_studio_cell_reference`, `data_studio_element_reference`

All tools are registered in the plugin's own lifecycle and are removed when the plugin is disabled or unloaded. `data_studio_*_reference` tools only read context; `data_studio_sql_propose_edit` only creates a pending proposal.

</details>

---

<a id="security"></a>
## Security & privacy by design

Guardrails are enforced in the Host, not left to prompt wording.

| Boundary | What is enforced |
| --- | --- |
| **Read-only by default** | A SQL guard works on tokenised SQL (comments and strings aware), rejects multiple statements and writing/admin PRAGMAs, and blocks locking reads. SQLite reads use read-only connections and authorizers; PostgreSQL and MySQL read-only sessions are set read-only in read-only mode. Writes need a source explicitly saved as **Can modify data**; only SQLite and live databases qualify. The editor then allows one guarded `INSERT` / `UPDATE` / `DELETE` / `REPLACE` per request; DDL, ATTACH/DETACH, transactions, admin PRAGMAs and stored-procedure/admin keywords stay blocked. Flat files, Parquet and Access remain read-only snapshots. |
| **Workspace & secrets** | Local sources must resolve inside the conversation workspace; symlink escapes are refused. Uploads go under `.kungfu-studio/uploads/` and generated exports under `.kungfu-studio/exports/`. Database passwords stay in Host memory only — never in `studio.json`, RPC results, tool results or logs; re-enter after a Host restart. The plugin stores no model API key. |
| **AI & review boundary** | All AI drafting runs as normal DSH chat under your existing model, tools and permission policy. There are no hidden model calls. Agents cannot execute writes directly. SQL edits stay pending until you accept changed units in the editor. |
| **Isolation & persistence** | Demo state and demo knowledge live in per-session memory and are rejected by the real save path. Each real workspace has its own `.kungfu-studio/knowledge.sqlite`. Workspace saves are serialised, atomic, backed up and revision-checked; corrupt state is preserved. Knowledge files must resolve inside the workspace. |
| **RPC & web ingestion** | Only DSH's owner-only connection RPC is used; no separate localhost HTTP API is exposed. Web knowledge import is Host-only, allows public `http(s)` pages, checks DNS and every redirect against loopback/private/link-local/reserved ranges, enforces limits (15 s timeout, 3 redirects, 5 MB response) and never executes page scripts. PDF, DOCX and HTML parsers load only when needed. |

The plugin adds no telemetry. This is a security posture, not a compliance certification; validate it against your own data-governance requirements. See [Known limits](#limits) for what has and has not been live-tested.

---

<a id="architecture"></a>
## Architecture

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/" title="Open the interactive architecture explorer">
    <img src="docs/assets/readme/architecture.en.png" alt="Architecture: DSH chat and agent call 15 plugin-local tools; the React UI and Host StudioService share one workspace; the Host performs workspace-scoped I/O against files, databases, knowledge and the existing DSH session." width="100%"  />
  </a>
</p>

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/"><b>▶ Open the interactive architecture explorer →</b></a><br/>
  <sub>Click any block in the live page to inspect its role, flow and guardrails. The image above is the static preview.</sub>
</p>

A **pure Node engine inside the DSH Host**. The React UI and the 15 agent tools meet at the same `StudioService`. There is no Python sidecar, no second model client and no separate local HTTP server: owner-only RPC rides DSH's connection, while `ctx.tools` / `ctx.effect` own the plugin's tool lifecycle. The UI bundle is built from `src/client/` to `client.js` and loaded as a DSH client module.

<details>
<summary><b>Project map</b></summary>

```text
dsh-data-studio/
├── index.js                   # Host entry: owner-only RPC + agent tool registration
├── src/
│   ├── client/                # React UI, eight workspaces, CodeMirror SQL, i18n, styles
│   ├── host/                  # StudioService, tools, source router, knowledge, automation, snapshots
│   └── shared/                # SQL guard/diff/completion, charts, analytics, layout, schedules
├── vendor/                    # KWF SVG chart engine
├── assets/demo/               # Bilingual insurance demo databases, knowledge and state
├── scripts/build-client.mjs   # esbuild bundle -> client.js
├── test/                      # 159 Node tests
├── docs/                      # README media, DETAIL.md, legacy feature reference
└── .github/workflows/ci.yml   # Node 24: npm ci + npm run check
```

</details>

For the deep technical notes in Chinese — including verification records and implementation details — see [`docs/DETAIL.md`](docs/DETAIL.md). For the complete feature reference from the first release, see [`docs/REFERENCE.en.md`](docs/REFERENCE.en.md).

---

<a id="quality"></a>
## Quality you can verify

[![CI](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml)

```powershell
npm ci
npm run check   # rebuild client.js + run the suite (159 tests)
```

The suite exercises the SQL guard and write-intent boundary, secret handling, workspace isolation, snapshot creation, importers, connector error paths, knowledge retrieval and citations, SQL diff/review, chart options, filtering/formatting, completion, layout helpers, and guided-tour geometry, step coverage and storage fallbacks. CI uses Node 24 and runs `npm ci` plus `npm run check`.

For the 0.1.x line, the test suite passes **159 / 159**. External database servers were not available for live integration tests; see the next section.

---

<a id="limits"></a>
## Known limits

- **External databases were not live-tested in the 0.1.x line.** PostgreSQL, MySQL/MariaDB, SQL Server, Oracle and Trino drivers are covered by fake-driver and closed-port tests. Validate authentication, schema dialects and timeout/cancel behaviour against your own instances before relying on them. Writable mode for external databases also depends on driver behaviour and the account's own write privileges.
- **Not every source is writable.** CSV, TSV, TXT, JSON, XLSX, Parquet and Access are read-only imported snapshots, not written back. Access supports local `.mdb` / `.accdb` files only; ODBC linked tables, encrypted files and Access forms/queries/VBA are out of scope.
- **Host-thread materialisation.** SQLite/Access/Parquet materialisation and synchronous `node:sqlite` calls run on the Host thread. Large imports can pause the Host; moving this work to a Worker is a planned hardening step.
- **Automations run while the DSH Host is alive.** A workspace must have been loaded in the current Host process for its scheduler to see it. A missed due run is caught up once at the next check; AI-creation steps are intentionally not run silently by automations.
- **Dashboard layout uses controls, not freeform pointer dragging.** Layout mode provides move, resize, duplicate and delete controls plus auto-arrange and per-widget settings. Cross-filtering, a DAX-like semantic layer and gateway scheduling are not implemented; this is not a drop-in Power BI or Tableau replacement.
- **Report exports include text, not chart snapshots.** Report charts are live and interactive in Data Studio, while Markdown/HTML export covers report text and citations. Some built-in labels from the chart engine remain English.
- **Knowledge retrieval is agentic lexical retrieval, not embeddings.** Search uses local BM25-style scoring with CJK bigrams and Latin tokens, plus multi-step agent tool calls. Keyword mismatch can miss relevant material. Scanned PDFs need OCR before ingestion; legacy `.doc`, encrypted PDFs and JavaScript-rendered or authenticated pages are not supported. Citation notes are snapshots for traceability — verify current official source documents when it matters.

---

<a id="faq"></a>
## FAQ

<details>
<summary><b>Do I need another DeepSeek API key or model account?</b></summary>

No. Data Studio uses your existing DSH session, model and permission policy for AI features. The plugin stores no model API key. Browsing the built-in demo needs no AI call at all.
</details>

<details>
<summary><b>Can the agent change my data?</b></summary>

The agent has no direct data-write tool. It can read context, query data, draft or update assets according to your instructions, and propose SQL edits. A proposed SQL edit stays pending until you accept changed lines or blocks in the SQL editor. Row-changing DML is available only when you explicitly switch a SQLite or live database source to **Can modify data**.
</details>

<details>
<summary><b>Where are my files stored?</b></summary>

Real workspaces keep `studio.json`, uploads, knowledge.sqlite and generated exports under `.kungfu-studio/` inside the active conversation workspace. Demo data lives in Host memory only and is never written to real workspace files. Personal read-only snapshots created from filtered tables go under `.kungfu-studio/personal-data/` in real workspaces.
</details>

<details>
<summary><b>Does it overwrite my existing Kung Fu Whale Data Studio workspace?</b></summary>

No. It opens the same `.kungfu-studio/studio.json` in place and preserves unknown fields. The plugin is a derivative work of Kung Fu Whale 0.7.0; its license and NOTICE are included.
</details>

<details>
<summary><b>Why can't I enable writes on a CSV or Parquet file?</b></summary>

Flat files, Parquet and Access are materialised analysis snapshots and remain read-only. To persist changes, use a SQLite database or a live database source, explicitly set it to **Can modify data**, and use the guarded SQL editor. External database accounts must also have the required write privileges.
</details>

---

<a id="contributing"></a>
## Contributing & license

1. Fork the repository and create a topic branch (`feat/…`, `fix/…`, `docs/…`).
2. Keep secrets, personal data and real customer data out of issues, logs and screenshots.
3. Run `npm run check` and add tests for behaviour changes.
4. Open a pull request with the motivation, user-visible change and verification you ran.

Licensed under the **Apache License 2.0**. dsh-data-studio is a derivative work of **Kung Fu Whale 0.7.0** (Apache-2.0, © 2026 Zhiheng Deng); see [LICENSE](LICENSE) and [NOTICE](NOTICE). DeepSeek Harness and its marks belong to their respective owners.

<p align="center"><sub>Built for DeepSeek Harness · Local-first · <a href="CHANGELOG.md">Changelog</a> · <a href="README.zh-CN.md">简体中文</a></sub></p>

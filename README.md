<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.en.jpg" title="Open full-resolution image">
  <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.en.jpg" alt="dsh-data-studio — Your data, in dialogue. Native Data Studio for DeepSeek Harness." width="100%"  />
</a>

# dsh-data-studio

**Your data, in dialogue.** A governed analytics workspace that docks beside your DeepSeek Harness conversations — with SQL, pivots, 20 chart types, a drag-and-resize dashboard, four visual report themes, a knowledge base and automations in one place. Your native DSH agent works in the same workspace through 15 plugin-local tools.

<a href="https://www.npmjs.com/package/dsh-data-studio"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/npm.svg" alt="npm version"></a>
<a href="#quality"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/tests.svg" alt="210 tests passing"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/license.svg" alt="License Apache 2.0"></a>
<a href="#quick-start"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/dsh.svg" alt="DSH 0.4.x"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/stargazers"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/stars.svg" alt="GitHub stars"></a>
<a href="https://dengzhiheng666.github.io/dsh-data-studio/"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/architecture.svg" alt="Interactive architecture explorer"></a>

<p>
  <a href="#demo">Demo</a>&nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a>&nbsp;·&nbsp;
  <a href="#refinements">What’s new</a>&nbsp;·&nbsp;
  <a href="#gallery">Screenshots</a>&nbsp;·&nbsp;
  <a href="#workspaces">Workspaces</a>&nbsp;·&nbsp;
  <a href="#agent">Agent workflow</a>&nbsp;·&nbsp;
  <a href="#security">Security</a>&nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>&nbsp;·&nbsp;
  <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md">Changelog</a>&nbsp;·&nbsp;
  <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README-zh-CN.md">简体中文</a>
</p>

<sub><b>v0.3.1</b> · Interaction &amp; report delivery release · 8 workspaces · 15 native agent tools · 4 report themes · 5 export formats · Built-in bilingual demo · Verified on DSH 0.4.0-rc.1 (Windows)</sub>

</div>

---

<a id="overview"></a>
## Why dsh-data-studio?

> Most analytics tools ask you to leave the conversation. dsh-data-studio puts the workspace next to it — same DSH model, same permissions, same session.

| Pillar | What it means for you |
| --- | --- |
| **Native to DSH** | Docks in the right sidebar, expands to fullscreen, and shares one Host workspace with the native chat. No Python sidecar, no second model client, no plugin API key. |
| **One complete loop** | Data → SQL → Pivot → Charts → Dashboard → Analysis → Knowledge → Automation. Shape a dashboard by hand, then hand the analysis off as HTML, PDF, Word, Markdown or JSON. |
| **Guardrails in the Host** | Read-only SQL by default, explicit per-source write access, workspace-contained paths, memory-only database passwords, human-approved SQL edits and no hidden model calls. |
| **Evidence you can inspect** | 210 automated tests, a deterministic bilingual insurance demo, real UI captures in this README, and a refreshed product tour built from those captures. |

**At a glance:** 8 workspaces · 15 `data_studio_*` agent tools · 20 chart types · 4 report backgrounds · 5 report export formats · drag-and-resize dashboards with linked demo filters · 14-step in-app guided tour · workspace files, SQLite/Access and 5 live databases.

---

<a id="demo"></a>
## Demo

<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.en.gif" title="Open full-resolution image">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.en.gif" alt="dsh-data-studio product tour: drag-and-resize dashboard, linked filters, focused waterfall, right-click references to the native agent, four report themes and five export formats" width="720"  />
  </a>

<sub>▶ <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.en.mp4"><b>Watch the full tour (MP4, 1440×810, 51.6 s)</b></a> · GIF is a 720×405 / 8fps preview · Real UI captures from the built-in insurance demo workspace.</sub>

</div>

### Try it in 30 seconds

1. Open **Data Studio** from a conversation header action or the right-sidebar guide card, then choose **Demo**. Browsing the demo needs no API key; AI features use your existing DSH model and permissions.
2. Start on **Dashboard**: click the **Product line / Region / Channel** filters to switch segments and watch KPIs, charts and pivots update together. Switch to **Layout** to drag widgets or pull an edge or corner to resize. **Optimize with DSH** hands the layout to the native agent.
3. Open **Charts → Target gap bridge**: the waterfall now focuses on the changes by default, with the Y axis starting near 1,300. Set a manual start or end, or reset to automatic, in the inspector.
4. Open **Analysis**: it lands in a finished Preview with a chosen visual theme. Switch among four backgrounds, open **Export** for HTML, PDF, Word, Markdown or JSON, or click **Generate & design with DSH** to let the agent complete sections and choose a theme.
5. Right-click any widget, chart, table cell, query, result or report section → **Quote for DSH Agent**, then continue in the native chat. Choose **Exit Demo** to return to your real workspace; demo edits live only in Host memory and never overwrite real files.

The included demo ships in Chinese and English: 4 SQLite databases, 12 tables, 8 saved queries, 3 pivots, 6 charts, a 12-widget dashboard with product-line, region and channel filters arranged in a compact, gap-free 12-column / 21-row baseline, a complete 6-section report with 3 live charts and 23 citations, 8 knowledge documents per language and a 6-step monthly runbook. The report opens in Ivory Executive and supports four visual backgrounds and five export formats.

### Prefer a guided hand? Take the built-in tour.

A **14-step interactive tour** walks through all eight workspaces using the demo — switching views, spotlighting the relevant surface and restoring your previous workspace when you finish. It starts automatically in an empty workspace (after any other DSH dialog has cleared) and can be replayed anytime from **Tour** in the header. Use **Next / Back**, the progress dots or `←` / `→`; press `Esc` to close. Tick **Don’t auto-start this tour again** to stop automatic launches. Your real data is never modified during the tour.


---

<a id="quick-start"></a>
## Quick start

**Requirements:** DeepSeek Harness `^0.4.0-rc.1`. Verified on DSH **0.4.0-rc.1** on Windows.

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

<a id="refinements"></a>
## What this refinement adds

| Area | What you get now |
| --- | --- |
| **Dark-theme contrast** | Primary buttons use DSH’s `button-primary-fill` and `label-primary-foreground` tokens, so dark mode no longer paints white text on a white button. The brand mark uses a fixed teal lockup; hover, disabled and focus states stay legible. |
| **Direct dashboard editing** | Layout mode lets you drag any widget to move it and pull any of eight edge/corner handles to resize it, with a live grid drop preview and collision-aware push-down. Auto arrange tightens gaps when you want a compact canvas. In layout mode, Tab focuses a widget, arrow keys move it and Shift+arrow keys resize it. |
| **Optimize with DSH** | The dashboard toolbar’s **Optimize with DSH** sends the current canvas, grid size and preservation rules to the native agent, which reorganises hierarchy, alignment and spacing and writes the result back. |
| **Linked demo filters** | The demo dashboard gains Product line, Region and Channel filters. Click to switch segments; KPIs, charts and pivots update together, and selections are saved with the dashboard. |
| **Right-click first** | Generic Ask AI buttons are gone from Data, SQL, Pivot, Charts, Dashboard and Automation. A global hint bar and context menus point to right-click quoting for widgets, charts, cells, queries, results, SQL and report sections. Only **Optimize with DSH** (dashboard) and **Generate & design with DSH** (analysis) remain as dedicated one-click agent workflows. Primary create/run buttons perform their labelled action on the first click instead of opening a hidden menu. |
| **Waterfall Y-axis zoom** | The automatic start uses `min(lowest running total − padding, max total − 1.5 × largest single change)`, so the demo bridge focuses near 1,300–1,380 instead of 0–1,500. You can set a manual start/end or return to automatic; out-of-range bars clip safely, and reversed bounds show an inline warning before falling back to automatic. |
| **Report delivery** | Analysis opens in Preview with four visual themes: Ivory Executive, Deep Navy, Mist Blueprint and Midnight Brief. Export to HTML, PDF (direct download), Word (.docx), Markdown or JSON. HTML, PDF and Word keep the current theme, exhibits and citations; Markdown keeps the prose, citations and exhibit list, and JSON packages the structured report. **Generate & design with DSH** asks the agent to complete sections, choose a theme and improve structure. |

---

<a id="gallery"></a>
## See it in action

Real captures from the bilingual insurance demo. Every screen below is part of the same workspace. **Click any image to open it at full resolution.**

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.en.jpg" alt="Data Studio dashboard with product, region and channel filters, KPI cards and a zoomed target-gap waterfall" width="100%"  />
      </a>
      <br/><sub><b>Dashboard</b> — linked product, region and channel filters update KPIs and exhibits together.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/layout.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/layout.en.jpg" alt="Dashboard layout mode with eight resize handles on a selected widget, drag hint and the Optimize with DSH action" width="100%"  />
      </a>
      <br/><sub><b>Layout mode</b> — drag to move, pull an edge to resize, or let DSH rework the layout.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.en.jpg" alt="SQL editor with syntax highlighting, saved queries, read-only status and query result table" width="100%"  />
      </a>
      <br/><sub><b>SQL</b> — schema-aware completion, read-only status, result tools and right-click references.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/relations.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/relations.en.jpg" alt="Interactive relationship graph across four demo SQLite databases with 12 tables and 19 links" width="100%"  />
      </a>
      <br/><sub><b>Relationships</b> — 4 databases, 12 tables and 19 links in an explorable map.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.en.jpg" alt="Pivot table with fields board, heatmap colouring, row totals and column totals" width="100%"  />
      </a>
      <br/><sub><b>Pivot</b> — drag-and-drop fields, heatmap, totals and number formats.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.en.jpg" alt="Target-gap waterfall with an automatically focused Y axis around 1,300–1,380, comparable change bars and the chart inspector" width="100%"  />
      </a>
      <br/><sub><b>Charts</b> — 20 chart types; the waterfall focuses on changes and offers manual Y start/end.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.en.jpg" alt="Analysis report in default Preview: Ivory Executive paper, cover, live exhibit cards, sections and source citations" width="100%"  />
      </a>
      <br/><sub><b>Analysis</b> — opens in finished Preview with live exhibits, citations and four backgrounds.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/themes.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/themes.en.jpg" alt="Real captures of the four report visual themes: Ivory Executive, Deep Navy, Mist Blueprint and Midnight Brief" width="100%"  />
      </a>
      <br/><sub><b>Four report backgrounds</b> — Ivory Executive, Deep Navy, Mist Blueprint and Midnight Brief. The preview and the HTML, PDF and Word exports share the theme, and the choice is saved with the analysis.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.en.jpg" alt="Knowledge workspace with a document viewer, chunk citations and a document list" width="100%"  />
      </a>
      <br/><sub><b>Knowledge</b> — workspace-scoped documents, ranked excerpts and citation snapshots.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/automation.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/automation.en.jpg" alt="Automation runbook showing a monthly schedule and deterministic refresh, export and logging steps" width="100%"  />
      </a>
      <br/><sub><b>Automation</b> — manual or scheduled refresh/export/log runbooks with history.</sub>
    </td>
  </tr>
</table>


<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/data.en.jpg" title="Open full-resolution image">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/data.en.jpg" alt="Data browser with a table of insurance sales rows, column metadata and source explorer" width="100%"  />
  </a>
  <br/><sub><b>Data browser (Data → Browse)</b> — filter, search, sort and page through a table; save a filtered view as a read-only snapshot or turn it into SQL.</sub>
</p>

---

<a id="workspaces"></a>
## Eight workspaces, one flow

| Workspace | What it does | Power features |
| --- | --- | --- |
| **Data** | Browse, filter and understand every source. | Excel-style per-column filters, search, server-side paging and sorting, column metadata, explorer actions, CSV export. Save a filtered table as a personal read-only SQLite snapshot with a ready reader query. **Relationships** maps declared, inferred, shared-key and junction links with cardinality, confidence, search, drag, zoom and inspectors. Right-click a source, table or column to quote it for DSH Agent. |
| **SQL** | Write, run and review queries with confidence. | CodeMirror 6 editor with context-aware completion, dialect and permission diagnostics, selection or statement execution (`Ctrl/⌘+Enter`), saved queries and history. Filter, sort and export results; turn results into a new saved query or a read-only snapshot. Press `Ctrl+Shift+I` on selected SQL to insert an inline reference, or right-click the result area/cell to hand the full result (SQL + schema) or cell evidence to DSH Agent. |
| **Pivot** | Slice data without formulas. | Drag fields into Rows, Columns, Values and Filters (up to 4 row and 3 column fields). `sum`, `avg`, `count`, `min`, `max`, `countDistinct`; independent row/column/grand totals; sticky headers; heatmap palettes, intensity and legend; number formats, sorting and CSV export. |
| **Charts** | Turn query or pivot results into a visual. | 20 chart types, linked-pivot or direct-query data. A type-aware inspector shows only applicable controls: titles, number formats, labels, legend, axes/grid, category sort, Top N + Other bucket, stacking, reference lines, trendline + R² and per-chart settings. Export SVG or PNG. **Waterfall** charts automatically focus on the bridge (demo: about 1,300–1,380) and expose manual Y start/end plus Auto range. |
| **Dashboard** | Compose KPIs, charts, pivots and notes. | Responsive 12-column grid. **Layout mode** supports pointer-dragging any widget, eight edge/corner resize handles, grid drop preview and collision-aware placement, alongside direction/size buttons, per-widget settings and auto-arrange. **Optimize with DSH** reworks the layout through the native agent. The demo dashboard adds Product line, Region and Channel filters that update KPIs, charts and pivots together; filter definitions and selections persist on the dashboard asset. |
| **Analysis** | Write structured, evidence-backed reports and deliver them. | **Opens in Preview by default** with a cover, live exhibits, sections and citations on one report background. Four visual themes — Ivory Executive, Deep Navy, Mist Blueprint and Midnight Brief — switch in one click. The export menu offers HTML, PDF (generated locally and downloaded directly), Word (.docx), Markdown and JSON; HTML/PDF/Word keep the theme, exhibits and citations. **Generate & design with DSH** asks the native agent to complete sections, choose a theme and improve structure. Switch to **Edit** to change Markdown, briefs and knowledge citations by hand. |
| **Knowledge** | Keep the context behind your analysis. | Workspace-scoped SQLite index. Add pasted text, upload TXT, Markdown, HTML, PDF or DOCX, or fetch a static public web page. Local ranked lexical retrieval (CJK bigrams + Latin tokens), chunk viewer, tags and traceable search results. |
| **Automation** | Run the routine while DSH is open. | Manual, interval, daily, weekly or monthly runbooks. Deterministic steps refresh queries, pivots or charts; export query CSV, analysis Markdown or dashboard JSON; write a notification log. Enable/disable and inspect run history. When you want agent help with a runbook, quote the automation or related element via right-click. |

### Data sources

- **Workspace files:** CSV, TSV, TXT (delimiter or fixed-width layouts), JSON, JSONL, XLSX/XLSM (first sheet), Parquet and SQLite.
- **Local databases:** SQLite files and Access `.mdb` / `.accdb` files (materialised through a local read-only cache for Access).
- **Live databases:** PostgreSQL, MySQL/MariaDB, SQL Server, Oracle and Trino through their Node drivers.
- **Existing KFW workspaces:** reads and writes `.kungfu-studio/studio.json` in place and keeps fields it does not know about.

---

<a id="agent"></a>
## Works with your agent

dsh-data-studio is built for two-way work without a wall of “Ask AI” buttons. **Right-click quoting** is the main entry point: bring exact context first, then ask in the native conversation.

- **Page → chat.** Highlight SQL, right-click a result area to quote the full result, right-click a cell or any annotated element. The plugin inserts a native DSH composer quote; **nothing is sent automatically**. Report sections, dashboard widgets, charts and citations receive a tailored editable instruction for their element type.
- **Chat → workspace.** The agent calls 15 plugin-local `data_studio_*` tools against the same Host workspace. Page writes are revision-synced, so the UI refreshes live when the agent creates or edits an asset.
- **Two one-click agent workflows.** **Optimize with DSH** (dashboard) and **Generate & design with DSH** (analysis) send focused requests through the native chat under your existing model, permissions and approval policy. The dashboard prompt preserves every widget, data binding and filter; the report prompt grounds new content in real query evidence, picks one of four report themes and keeps citations honest.
- **Human review for SQL.** Edit proposals are stored as pending and rendered as red/green blocks inside the SQL editor. Accept or reject each changed line or structural block; accepted lines are written back, rejected lines restored. The agent never gets a direct data-write tool.

| From the UI | Inline marker | Agent tool | Context it unlocks |
| --- | --- | --- | --- |
| SQL selection | `sqlref_…` | `data_studio_sql_reference` | Selected SQL and line range, full current query and original snapshot, schema, recent runs and pending proposals. |
| Query result | `resref_…` | `data_studio_result_reference` | Snapshot metadata, column statistics, bounded row pages, executed SQL, history, schema and proposals. |
| Data cell | `cellref_…` | `data_studio_cell_reference` | Full row, key/identity strategy, write readiness, source schema, related queries and guidance. |
| Any element | `elref_…` | `data_studio_element_reference` | Captured element context, freshest matching asset, active workspace context, compact asset inventory and guidance. |

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.en.jpg" title="Open full-resolution image">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.en.jpg" alt="Right-click menu on a report cover offering Quote for DSH Agent (reference only, not sent) and Hand off to DSH Agent (reference plus editable instructions)" width="820"  />
  </a>
  <br/><sub><b>Right-click references</b> — right-click report sections, dashboard widgets, charts, table cells, query results or SQL selections to carry exact context into the native chat. A quote is inserted into the composer and never sent automatically.</sub>
</p>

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
| **AI & review boundary** | Both dedicated agent actions and right-click quoting run as normal DSH chat under your existing model, tools and permission policy. There are no hidden model calls. Agents cannot execute writes directly. SQL edits stay pending until you accept changed units in the editor. |
| **Isolation & persistence** | Demo state and demo knowledge live in per-session memory and are rejected by the real save path. Each real workspace has its own `.kungfu-studio/knowledge.sqlite`. Workspace saves are serialised, atomic, backed up and revision-checked; corrupt state is preserved. Knowledge files must resolve inside the workspace. |
| **RPC, web ingestion & exports** | Only DSH's owner-only connection RPC is used; no separate localhost HTTP API is exposed. Web knowledge import is Host-only, allows public `http(s)` pages, checks DNS and every redirect against loopback/private/link-local/reserved ranges, enforces limits (15 s timeout, 3 redirects, 5 MB response) and never executes page scripts. PDF, Word, HTML, Markdown and JSON reports are generated entirely in the browser/local client and are not uploaded anywhere; PDF uses local rendering and jsPDF, Word uses the `docx` builder and no print dialog is opened. |

The plugin adds no telemetry. This is a security posture, not a compliance certification; validate it against your own data-governance requirements. See [Known limits](#limits) for what has and has not been live-tested.

---

<a id="architecture"></a>
## Architecture

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/" title="Open the interactive architecture explorer">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/architecture.en.png" alt="Architecture: DSH chat and agent call 15 plugin-local tools; the React UI and Host StudioService share one workspace; the Host performs workspace-scoped I/O against files, databases, knowledge and the existing DSH session." width="100%"  />
  </a>
</p>

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/"><b>▶ Open the interactive architecture explorer →</b></a><br/>
  <sub>Click any block in the live page to inspect its role, flow and guardrails. The image above is the static preview.</sub>
</p>

A **pure Node engine inside the DSH Host**. The React UI and the 15 agent tools meet at the same `StudioService`. There is no Python sidecar, no second model client and no separate local HTTP server: owner-only RPC rides DSH's connection, while `ctx.tools` / `ctx.effect` own the plugin's tool lifecycle. The UI bundle is built from `src/client/` to `client.js` and loaded as a DSH client module. Report delivery is a client-side capability: PDF is rendered by the browser and written page-by-page with jsPDF; Word is built from the same report model with embedded chart images.

<details>
<summary><b>Project map</b></summary>

```text
dsh-data-studio/
├── index.js                     # Host entry: owner-only RPC + agent tool registration
├── src/
│   ├── client/                  # React UI, eight workspaces, CodeMirror SQL, i18n, styles
│   │   ├── report/              # Report paper, self-contained report CSS, DOCX builder
│   │   ├── dashboard.css        # Dashboard drag, resize and linked-filter styles
│   │   └── report-export.js     # HTML / PDF / Word / Markdown / JSON orchestration
│   ├── host/                    # StudioService, tools, source router, knowledge, automation, snapshots
│   └── shared/                  # SQL guard/diff/completion, charts, analytics, layout, report model, schedules
├── vendor/                      # KWF SVG chart engine
├── assets/demo/                 # Bilingual insurance demo databases, knowledge, filters and state
├── scripts/build-client.mjs     # esbuild bundle -> client.js
├── scripts/sync-badges.mjs      # refresh checked-in SVG badges
├── scripts/check-readme.mjs     # README image/badge audit + GFM render check
├── test/                        # 210 Node tests
├── docs/                        # README media, local badges, DETAIL.md, legacy feature reference
└── .github/workflows/ci.yml     # Node 24: npm ci + npm run check + README audit
```

</details>

For the deep technical notes in Chinese — including verification records and implementation details — see [`docs/DETAIL.md`](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/DETAIL.md). For the archived v0.1.0 feature reference (historical context only; some workflows have since been superseded), see [`docs/REFERENCE.en.md`](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/REFERENCE.en.md).

---

<a id="quality"></a>
## Quality you can verify

[![CI](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml)

```powershell
npm ci
npm run check        # rebuild client.js + run the suite (210 tests)
npm run readme:check # audit every README image/badge + GitHub GFM render
```

The suite exercises the SQL guard and write-intent boundary, secret handling, workspace isolation, snapshot creation, importers, connector error paths, knowledge retrieval and citations, SQL diff/review, chart options and waterfall Y-axis, dashboard filters and layout helpers, demo filter baselines, report themes and exports, i18n/entry-point cleanup, completion and formatting, and guided-tour geometry, step coverage and storage fallbacks. CI uses Node 24 and runs `npm ci` plus `npm run check`; a second `readme` job runs `npm run readme:check` on every push and pull request.

README badges are checked-in SVGs under `docs/assets/badges/`, referenced through absolute `raw.githubusercontent.com` URLs so they render on both GitHub and npmjs.com (refresh with `npm run badges`; `npm run badges:check` detects drift; a scheduled `README badges` workflow refreshes them daily). `.githooks/pre-push` can run the same README audit locally before you push (`git config core.hooksPath .githooks`).

For the 0.3.x line, the test suite passes **210 / 210**. External database servers were not available for live integration tests; see the next section.

---

<a id="limits"></a>
## Known limits

- **External databases were not live-tested in the 0.3.x line.** PostgreSQL, MySQL/MariaDB, SQL Server, Oracle and Trino drivers are covered by fake-driver and closed-port tests. Validate authentication, schema dialects and timeout/cancel behaviour against your own instances before relying on them. Writable mode for external databases also depends on driver behaviour and the account's own write privileges.
- **Not every source is writable.** CSV, TSV, TXT, JSON, XLSX, Parquet and Access are read-only imported snapshots, not written back. Access supports local `.mdb` / `.accdb` files only; ODBC linked tables, encrypted files and Access forms/queries/VBA are out of scope.
- **Host-thread materialisation.** SQLite/Access/Parquet materialisation and synchronous `node:sqlite` calls run on the Host thread. Large imports can pause the Host; moving this work to a Worker is a planned hardening step.
- **Automations run while the DSH Host is alive.** A workspace must have been loaded in the current Host process for its scheduler to see it. A missed due run is caught up once at the next check; AI-creation steps are intentionally not run silently by automations.
- **Dashboard direct manipulation lives in Layout mode.** Pointer dragging and edge/corner resizing are deliberately disabled in Preview so charts and tables stay interactive. Moves use anchor-preserving push-down instead of snapping back to the top; use Auto arrange to compact the canvas. Demo filters are client-side over cached query rows (dashboard queries are capped at 2,000 rows). Custom dashboards must declare their `filters` and return those dimensions from the underlying queries. This is not a DAX-like semantic layer and not a drop-in Power BI or Tableau replacement.
- **Report themes and exports are client-side.** Four visual themes are native HTML/CSS. PDF is rasterised in the browser and paginated at DOM block boundaries, so text is not selectable, files can be larger, and local system fonts apply. Word is built with `docx`; exhibits are embedded as PNG images and complex layouts or background rendering depend on the Word/WPS version and installed fonts. HTML, PDF and Word include the current theme, exhibits and citations; Markdown keeps prose, citations and an exhibit list; JSON is a structured data package. The DOCX package structure, embedded chart PNGs, citation markup and page footer are covered by tests, but a page-by-page visual review in Word or WPS was not performed for this release. Nothing is uploaded and no print dialog opens.
- **Knowledge retrieval is agentic lexical retrieval, not embeddings.** Search uses local BM25-style scoring with CJK bigrams and Latin tokens, plus multi-step agent tool calls. Keyword mismatch can miss relevant material. Scanned PDFs need OCR before ingestion; legacy `.doc`, encrypted PDFs and JavaScript-rendered or authenticated pages are not supported. Citation notes are snapshots for traceability — verify current official source documents when it matters.

---

<a id="faq"></a>
## FAQ

<details>
<summary><b>Do I need another DeepSeek API key or model account?</b></summary>

No. The two dedicated agent workflows and right-click quoting use your existing DSH session, model and permission policy. The plugin stores no model API key. Browsing the demo, switching filters and exporting reports need no AI call at all.
</details>

<details>
<summary><b>Why can’t I find the “Ask AI” buttons anymore?</b></summary>

The generic buttons were removed. Right-click a widget, chart, table cell, query result, SQL selection or report section and choose **Quote for DSH Agent** to continue in the native chat with exact context; the menu also offers **Hand to DSH Agent** with an editable instruction. Only **Optimize with DSH** on a dashboard and **Generate & design with DSH** in Analysis are dedicated one-click agent workflows.
</details>

<details>
<summary><b>Can the agent change my data?</b></summary>

The agent has no direct data-write tool. It can read context, query data, draft or update assets according to your instructions, and propose SQL edits. A proposed SQL edit stays pending until you accept changed lines or blocks in the SQL editor. Row-changing DML is available only when you explicitly switch a SQLite or live database source to **Can modify data**.
</details>

<details>
<summary><b>Where are my files stored? Do report exports write back to the workspace?</b></summary>

Real workspaces keep `studio.json`, uploads, knowledge.sqlite and generated exports under `.kungfu-studio/` inside the active conversation workspace. Personal read-only snapshots created from filtered tables go under `.kungfu-studio/personal-data/` in real workspaces. Demo data lives in Host memory only. HTML, PDF, Word, Markdown and JSON reports are downloaded directly by the browser and do not write into the workspace.
</details>

<details>
<summary><b>Does it overwrite my existing Kung Fu Whale Data Studio workspace?</b></summary>

No. It opens the same `.kungfu-studio/studio.json` in place and preserves unknown fields; new filter definitions, widget layouts and report themes are compatible fields. The plugin is a derivative work of Kung Fu Whale 0.7.0; its license and NOTICE are included.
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

Licensed under the **Apache License 2.0**. dsh-data-studio is a derivative work of **Kung Fu Whale 0.7.0** (Apache-2.0, © 2026 Zhiheng Deng); see [LICENSE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE) and [NOTICE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/NOTICE). DeepSeek Harness and its marks belong to their respective owners.

<p align="center"><sub>Built for DeepSeek Harness · Local-first · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md">Changelog</a> · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README-zh-CN.md">简体中文</a></sub></p>

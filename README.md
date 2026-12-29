<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.en.jpg" title="Open full-resolution image">
  <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.en.jpg" alt="dsh-data-studio — a native Data Studio for DeepSeek Harness" width="100%"  />
</a>

# dsh-data-studio

### One SQL editor. All your data. Answers beside your AI.

**A native Data Studio for DeepSeek Harness.** Connect **Oracle, DuckDB, PostgreSQL, MySQL/MariaDB, SQL Server, Trino, SQLite, Access, Parquet and CSV/Excel/JSON files**. Write SQL with schema-aware autocomplete and read-only-by-default guardrails, review AI edits inside the editor, then turn results into pivot tables, 20 chart types, dashboards, exportable reports and a citation-backed knowledge base — without leaving the conversation.

<a href="https://www.npmjs.com/package/dsh-data-studio"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/npm.svg" alt="npm version"></a>
<a href="#quality"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/tests.svg" alt="218 tests passing"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/license.svg" alt="License Apache 2.0"></a>
<a href="#quality"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/dsh.svg" alt="DSH 0.4.x"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/stargazers"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/stars.svg" alt="GitHub stars"></a>
<a href="https://dengzhiheng666.github.io/dsh-data-studio/"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/architecture.svg" alt="Interactive architecture explorer"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml"><img src="https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>

<p>
  <a href="#sql">SQL editor</a>&nbsp;·&nbsp;
  <a href="#connections">Connections</a>&nbsp;·&nbsp;
  <a href="#try-it">Quick start</a>&nbsp;·&nbsp;
  <a href="#analytics">Analytics</a>&nbsp;·&nbsp;
  <a href="#agent">Agent workflow</a>&nbsp;·&nbsp;
  <a href="#security">Security</a>&nbsp;·&nbsp;
  <a href="#quality">Development</a>&nbsp;·&nbsp;
  <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README.zh-CN.md">简体中文</a>
</p>

<sub><b>8 workspaces</b> · <b>15 agent tools</b> · <b>20 chart types</b> · <b>10 source types</b> · runs inside the DSH Host — no Python sidecar, no second API key</sub>

</div>

---

<a id="sql"></a>
## The SQL editor is the front door

- **Schema-aware completion** for tables, columns, aliases and JOINs, plus dialect highlighting for Oracle SQL, DuckDB/PostgreSQL, T-SQL, MySQL, Trino and SQLite.
- **Run selection or statement** with `Ctrl/⌘+Enter`, with saved queries, history, SQL lint, live read-only/writable status, and results you can filter, sort, page and export as CSV.
- **AI proposes; you decide.** Agent SQL edits appear as red/green blocks inside CodeMirror. Accept or reject each changed line or block — the saved query stays untouched until you approve.
- **Exact context in one gesture.** Select SQL and press `Ctrl+Shift+I`, or right-click a result, cell or widget to insert a reference into the DSH composer. Nothing is sent automatically.

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.en.jpg" title="Open full-resolution image">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.en.jpg" alt="SQL editor with schema-aware autocomplete, read-only status, saved queries and a filterable result grid" width="100%"  />
  </a>
  <br/><sub><b>SQL workspace</b> — completion, dialect and permission diagnostics, results and right-click references in one editor.</sub>
</p>

<a id="connections"></a>
## Every database you actually use

Pick a source type, test the connection, save it. Local files stay inside the conversation workspace; remote passwords live only in Host memory.

| Source | What you get |
| --- | --- |
| **Oracle** | Service name or full connect string (DSN), default port 1521, table/view/column introspection with PK, unique and FK metadata. Read-only by default; explicit guarded write mode. |
| **DuckDB** | Local `.duckdb` / `.ddb` files opened with the native Node driver. Read-only by default, explicit guarded write mode, and external file/network access disabled on the instance. |
| **PostgreSQL · MySQL/MariaDB · SQL Server · Trino** | Host/port, database or catalog/schema, TLS/SSL, SQL Server encryption and trust options, Trino HTTP(S) and Basic auth, bounded results and timeouts. |
| **SQLite · Access** | SQLite files with read-only default and optional write mode; Access `.mdb` / `.accdb` through a local read-only cache. |
| **CSV · TSV · TXT · JSON/JSONL · XLSX · Parquet** | Workspace files or uploads (≤ 25 MB each), with delimiter/fixed-width detection, Excel/Parquet import and read-only analysis snapshots. |

Test results show the detected dialect, server version, table count and schema preview before you save. Larger local files can be placed directly in the workspace and picked from the source dialog.

<a id="try-it"></a>
## Try it in 30 seconds

**Requires DeepSeek Harness `^0.4.0-rc.1`** (verified on 0.4.0-rc.1 on Windows; Node.js 24 for development).

```powershell
# install into DSH
dsh plugin add dsh-data-studio

# or run from source
git clone https://github.com/dengzhiheng666/dsh-data-studio.git
cd dsh-data-studio
npm ci
npm run check
```

Install from **DSH → Plugins → Add plugin** if you prefer the UI. Then open **Data Studio** from any conversation header (or the right-sidebar guide card) and choose **Demo** for a zero-setup insurance workspace, or **Add source** to connect your own data. The built-in **14-step tour** walks through all eight workspaces; the demo ships in English and Chinese.

<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.en.mp4" title="Watch the full product tour">
  <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.en.gif" alt="Product tour: SQL editor, linked dashboard filters, waterfall chart, report themes and export menu" width="720"  />
</a>

<sub>▶ <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.en.mp4">Watch the full tour (MP4, 51.6 s)</a> · real UI captures from the bilingual demo.</sub>

</div>

<a id="analytics"></a>
## Beyond SQL: analytics that ship

| Workspace | What it does |
| --- | --- |
| **Data** | Browse, filter, search, sort and page every source; map relationships across tables; save a filtered view as a read-only SQLite snapshot or turn it into SQL. |
| **Pivot** | Drag fields into Rows, Columns, Values and Filters; six aggregations, row/column/grand totals, heatmaps, sorting and CSV export. |
| **Charts** | 20 chart types from a query or pivot, with a type-aware inspector, PNG/SVG export, and waterfall charts that auto-focus on the changes. |
| **Dashboard** | Responsive 12-column grid; Layout mode supports drag, eight-handle resize, keyboard moves and auto-arrange. **Optimize with DSH** reworks the layout with your agent. |
| **Analysis** | Preview-first reports with four visual themes, live exhibits, citations and export to HTML, PDF, Word (.docx), Markdown or JSON. **Generate & design with DSH** fills gaps from real query evidence. |
| **Knowledge** | Workspace-scoped documents with cited lexical retrieval (TXT, Markdown, HTML, PDF, DOCX or public web pages). |
| **Automation** | Manual or scheduled runbooks that refresh queries, pivots or charts, export CSV/Markdown/JSON and log notifications while DSH runs. |

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.en.jpg" alt="Dashboard with linked product, region and channel filters, KPI cards and a target-gap waterfall" width="100%"  />
      </a>
      <br/><sub><b>Dashboard</b> — linked filters update KPIs, charts and pivots together.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.en.jpg" alt="Target-gap waterfall with an automatically focused Y axis and the chart inspector" width="100%"  />
      </a>
      <br/><sub><b>Charts</b> — 20 types, with a focused waterfall and per-type controls.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.en.jpg" alt="Pivot table with a drag-and-drop field board, heatmap colouring, row totals and column totals" width="100%"  />
      </a>
      <br/><sub><b>Pivot tables</b> — drag fields into rows, columns, values and filters; heatmaps, totals and CSV export.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.en.jpg" alt="Knowledge workspace with a document viewer, chunk citations and a document list" width="100%"  />
      </a>
      <br/><sub><b>Knowledge base</b> — workspace-scoped documents, ranked excerpts and citation snapshots.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.en.jpg" alt="Analysis report preview with a cover, live exhibits, citations and an executive theme" width="100%"  />
      </a>
      <br/><sub><b>Analysis</b> — preview-first reports with live exhibits and citations.</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/themes.en.jpg" title="Open full-resolution image">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/themes.en.jpg" alt="The four report themes: Ivory Executive, Deep Navy, Mist Blueprint and Midnight Brief" width="100%"  />
      </a>
      <br/><sub><b>Four report themes</b> — shared by preview and HTML/PDF/Word exports.</sub>
    </td>
  </tr>
</table>

<a id="agent"></a>
## Work beside your agent

**Right-click quoting replaces a wall of “Ask AI” buttons.** Bring exact context first, then ask in the native DSH conversation.

- **Page → chat.** SQL selections, results, cells, widgets, charts and report sections insert a native DSH composer quote. Nothing is sent automatically; tailored instructions are prefilled where useful.
- **Chat → workspace.** The agent calls 15 plugin-local `data_studio_*` tools against the same Host workspace. UI state is revision-synced, so agent edits appear live.
- **Two dedicated one-click workflows.** **Optimize with DSH** on a dashboard and **Generate & design with DSH** in Analysis run through your existing DSH model, permissions and approval policy — no plugin API key.
- **Safe write boundary.** Reference tools only read context; SQL suggestions stay pending until reviewed; the agent gets no direct data-write tool.

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.en.jpg" title="Open full-resolution image">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.en.jpg" alt="Right-click menu offering Quote for DSH Agent, which inserts a reference without sending, and Hand off with editable instructions" width="820"  />
  </a>
  <br/><sub><b>Right-click references</b> — carry SQL, results, cells, charts or report sections into chat with exact context.</sub>
</p>

<a id="security"></a>
## Security, privacy and limits

Guardrails are enforced in the Host, not left to prompt wording.

- **Read-only by default.** A token-aware SQL guard accepts one read statement, rejects multiple statements, locking reads and admin PRAGMAs, and only SQLite/DuckDB/network-database sources can be explicitly switched to **Can modify data**. Writable mode allows one guarded `INSERT` / `UPDATE` / `DELETE` / `REPLACE` at a time; DDL, ATTACH/DETACH, transactions and admin calls stay blocked. SQLite and DuckDB also enforce read-only at the engine level.
- **DuckDB is locked down.** Instances are created with configuration locking and external file/network access disabled; helpers such as `read_csv`, `read_parquet`, `glob` and `query()` are rejected by the SQL guard as well.
- **Local files and secrets.** Local sources must resolve inside the workspace and symlink escapes are refused. Passwords stay in Host memory only, never in `studio.json`, RPC results or logs. No telemetry, no hidden model calls, no separate localhost HTTP API.
- **Review and isolation.** Demo state is memory-only; real workspace saves are serialised, atomic, backed up and revision-checked. Knowledge files stay in the workspace, and fetched web pages are restricted to public HTTP(S) with DNS/redirect checks.
- **Known limits.** Oracle, PostgreSQL, MySQL/MariaDB, SQL Server and Trino are covered by driver/fake-server and closed-port tests, not a live server in CI — validate authentication, SQL dialects and timeouts against your instances. Flat files, Parquet and Access are read-only snapshots; DuckDB local files and SQLite are live-tested. Uploads are capped at 25 MB. Automations run while DSH is alive. Reports are rendered/exported client-side (PDF text is rasterised), and knowledge retrieval is lexical, not embeddings. See the [technical notes](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/DETAIL.md) for the full boundary list.

<a id="quality"></a>
## Quality, development and license

```powershell
npm ci
npm run check        # rebuild client.js + run the suite
npm run readme:check # validate README images, badges and links
```

**Current suite: 218 automated tests, 218 / 218 passing** (`218 tests passing`). It covers the SQL guard and write boundary, real-file DuckDB (read-only, guarded writes, schema/constraints, helper lockdown), SQLite, importers, connector error paths including Oracle, knowledge retrieval, SQL diff/review, chart options, dashboard layout, report themes/exports and guided-tour behaviour. CI uses Node 24 and runs `npm ci` + `npm run check`; a second job runs the README audit.

- [Interactive architecture explorer](https://dengzhiheng666.github.io/dsh-data-studio/) · [Technical notes](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/DETAIL.md) · [Changelog](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md)
- **Contributing:** fork, create a topic branch, keep secrets and real customer data out of issues/logs/screenshots, add tests for behaviour changes, and run `npm run check`.
- **License:** Apache 2.0. dsh-data-studio is a derivative work of **Kung Fu Whale 0.7.0** (Apache-2.0, © 2026 Zhiheng Deng); see [LICENSE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE) and [NOTICE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/NOTICE). Upstream reference: [Kung Fu Whale on Gitee](https://gitee.com/zhihengdeng/kungfu-whale). DeepSeek Harness and its marks belong to their respective owners.

<p align="center"><sub>Built for DeepSeek Harness · Local-first · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md">Changelog</a> · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README.zh-CN.md">简体中文</a></sub></p>

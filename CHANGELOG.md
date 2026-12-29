# Changelog

All notable changes to Data Studio are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses
[Semantic Versioning](https://semver.org/).

## [0.4.1] - 2026-12-29

### Changed

- **README and storefront visuals.** Both READMEs now include pivot-table and
  knowledge-base screenshots alongside charts, and the opening description
  names pivot tables, 20 chart types and the citation-backed knowledge base.
  `screenshots.json` now features dashboard, pivot table, charts, knowledge,
  analysis and export captures; the package description carries the same
  product framing.
- **Standardized README naming.** The Chinese README is now
  `README.zh-CN.md` (matching the repository's other bilingual plugins), with
  README links, package metadata, docs, and README audit scripts updated.

## [0.4.0] - 2026-12-29

### Added

- **Local DuckDB sources.** Connect `.duckdb` / `.ddb` files through the native
  `@duckdb/node-api` driver from the source dialog, workspace scan, upload
  picker and `data_studio_sources` tool. Reads open the database READ_ONLY;
  an explicitly writable source may run one guarded data-changing statement.
  Schema introspection covers tables, views, schemas, PK/unique/FK metadata,
  and the SQL editor adds DuckDB highlighting/completion. Instances lock their
  configuration and disable external file/network access; file and arbitrary-SQL
  helpers such as `read_csv`, `read_parquet`, `glob` and `query()` are also
  rejected by the SQL guard.
- **README refresh.** Both READMEs are now concise, lead with the SQL editor
  and the 10 supported source types (including Oracle and DuckDB), and keep the
  demo, connection matrix, agent workflow, security boundaries and limits.
  README audit checks still validate every image, badge and media link.

### Changed

- The package description and keywords now put the SQL editor and database
  connections first.
- Added DuckDB dependency/package checks and real-file DuckDB tests (218 tests).

## [0.3.1] - 2026-12-27

### Added

- **Resilient README badges and automated README audit.** The six header badges are now checked-in SVGs under `docs/assets/badges/` referenced locally by both READMEs, so they render even when a third-party badge service is unreachable. `scripts/sync-badges.mjs` (`npm run badges`) refreshes them — npm version and GitHub stars are fetched when it runs — and `--check` (`npm run badges:check`) detects stale or invalid files; a scheduled `README badges` workflow refreshes them daily.
- **README audit and rendering regression checks.** `scripts/check-readme.mjs` (`npm run readme:check`) validates every local image and media link, checks that every badge is a valid local SVG and that no third-party badge URL is used, allowlists and fetches external images, and re-renders both READMEs through GitHub's GFM Markdown API to catch literal headings or missing badge images. Eight offline regression tests run in the normal suite (210 total).
- **npm-installable README metadata.** The Chinese README uses the locale-suffixed `README.zh-CN.md` name so npm picks the English `README.md`, and every README image, badge, full-resolution media link and documentation link uses an absolute `raw.githubusercontent.com` / `github.com/.../blob/main` URL. The audit rejects relative asset paths and API links so the README renders on both GitHub and npmjs.com; `v0.3.1` is the first npm release with the corrected README.

### Fixed

- **README rendering regressions.** Fixed the literal `# dsh-data-studio` heading (now a real H1), and moved the badge bar off `img.shields.io` / `badgen.net` references to local SVG files so a blocked or slow badge host can no longer break the README header.
- **npm README display.** `dsh-data-studio@0.3.0` shipped the frozen Chinese README with shields.io badges and repo-relative image paths that npmjs.com cannot resolve. The corrected README is published in `0.3.1`.

## [0.3.0] - 2026-12-27

This release refines the daily interaction surface and turns analyses into
deliverable reports. The bundled demo, README captures and product tour were
refreshed for the new experience.

### Added

- **Dashboard direct manipulation.** Layout mode now lets you drag any KPI,
  chart, pivot or note to a new grid position and resize it from eight edge and
  corner handles, with a live grid placeholder and anchor-preserving collision
  handling. In layout mode widgets are focusable: Tab selects a widget, arrow
  keys move it and Shift+arrow keys resize it. The existing move/resize buttons,
  per-widget settings and Auto arrange remain available from the selection bar.
- **Optimize with DSH.** A dedicated dashboard action hands the current canvas,
  grid dimensions and preservation rules to the native DSH agent, which can
  rework hierarchy, alignment and spacing and write the result back.
- **Linked demo filters.** The demo dashboard ships Product line, Region and
  Channel filters stored in `dashboard.filters` / `dashboard.filterState`.
  KPI cards, charts and pivots filter together over cached rows. Demo queries
  were refined to expose the filter dimensions; dashboard query fetching now
  uses the Host cap of 2,000 rows so the 1,440-row demo detail is complete.
- **Right-click first agent workflow.** A dismissible global hint explains how
  to right-click widgets, charts, cells, queries, results and report sections
  to quote them for DSH Agent. Context-aware editable instructions are provided
  for report sections, dashboard widgets, charts, cells and citations, and the
  SQL result area has a right-click menu for quoting the full query result
  (SQL, schema and rows).
- **Waterfall Y-axis zoom.** The chart engine now computes an automatic focused
  range using `min(lowest running total − padding, max total − 1.5 × largest
  single change)` plus `niceTicks`, clipping bars cleanly when a manual range
  excludes them. Charts expose `waterfallYMin` / `waterfallYMax` plus an Auto
  range control in the inspector. The demo waterfall now starts around 1,300
  instead of 0, making its change bars comparable.
- **Report backgrounds.** Analysis opens in a polished Preview with four
  visual themes: Ivory Executive, Deep Navy, Mist Blueprint and Midnight Brief.
  The chosen `analysis.reportTheme` is shared by the preview and the HTML/PDF/Word
  exports (JSON records the theme id); existing
  outline templates (executive review, sales performance, data quality) remain
  separate.
- **Report export menu.** Export HTML, PDF (generated locally and downloaded
  directly), Word `.docx`, Markdown or JSON from one menu. HTML/PDF/Word keep
  the active theme, attached charts and citations; Word embeds charts as PNG
  and formats headings, lists, tables, blockquotes, code and superscript
  citations. PDF renders the report DOM in the browser and paginates at DOM
  block boundaries; no print dialog is opened and nothing is uploaded.
- **Generate & design with DSH.** A dedicated analysis action asks the native
  agent to read the report, query real evidence, fill empty sections, preserve
  real citations and choose one of the four report themes.

### Changed

- Removed generic Ask AI, AI draft, AI outline and AI build buttons from Data,
  SQL, Pivot, Charts, Dashboard, Analysis and Automation. The SQL AI insights
  pane and its quick prompts were removed; only dashboard **Optimize with DSH**
  and analysis **Generate & design with DSH** remain as one-click agent flows.
- Dashboard `filterState` is persisted on the dashboard asset. The demo summary
  note is explicitly marked as full-scope so it is not mistaken for a filtered
  total.
- Promoted the accepted demo refinements into the shipped baseline in both
  languages: the 12-widget dashboard now persists its compact 12-column,
  21-row, fully packed hierarchy and canvas settings, and the six-section
  analysis now opens in Ivory Executive with complete evidence-based narrative,
  corrected findings and 23 resolved knowledge citations (the original five
  citation snapshots are preserved).
- Updated the guided tour and both READMEs, rebuilt the bilingual demo videos
  from the new real captures and refreshed the UI screenshots for v0.3.0.
- Bumped the plugin version to `0.3.0`; direct export dependencies are now
  declared: `docx`, `html2pdf.js`, `jspdf` and `marked`.

### Fixed

- **Direct primary actions.** `New dashboard`, `New analysis`, `Add widget`,
  `Run now`, `Add data source` and similar primary controls now perform their
  labelled action on the first click. They no longer open an unlabelled menu that
  also exposed generic agent hand-off; agent help lives in the right-click
  reference menu and the two dedicated workflow buttons.
- **Keyboard layout editing.** Widgets can be selected with Tab in layout mode;
  arrow keys move them and Shift+arrow keys resize them, with focus styling and
  bilingual labels.
- **Narrow English chrome.** Sidebar layouts compact the tab strip, hide the
  redundant demo status pill (the demo banner already states it), wrap the tab
  strip below 1060 CSS px and group right-aligned toolbar actions so buttons keep
  their labels and the export menu stays inside the pane. Tabs show a thin
  scrollbar only when still overflowing.
- **Readable light reports.** Muted labels in the Ivory, Navy and Mist report
  themes were darkened to at least 4.5:1 contrast on paper and panel surfaces.
- **Analysis workflow edge cases.** The report-generation prompt now resolves an
  unbound dataset query from the workspace instead of sending the literal word
  `none`; reversed waterfall Y bounds show an inline warning and fall back to the
  automatic range; export menu placement is clamped to the plugin pane.
- **Localised UI affordances.** Modal close, toast dismiss and spinner labels
  follow the active language, and cell/menu wording consistently says “Quote …
  for DSH Agent”.
- **Dark-mode button contrast.** Primary buttons mapped their text to
  hard-coded white while DSH's dark theme maps the brand-primary background to
  near-white. They now use DSH's `button-primary-fill` and
  `label-primary-foreground` tokens (with explicit hover tokens), and the
  top-left brand mark uses a fixed teal gradient instead of the generic brand
  alias.
- Dashboard charts, pivots and KPIs no longer truncate demo data at 1,000 rows
  while loading (raised to the Host limit of 2,000).
- Saved SQL result references remain reachable after removing the AI insights
  pane: right-click the result area or stats bar to quote the full result.

### Quality

- 202 automated tests pass, including new coverage for waterfall geometry and
  clipping, dashboard filters and anchor-preserving layout, demo filter
  baselines in both languages, report themes/exports, light-theme label contrast,
  and entry-point cleanup.

## [0.2.0] - 2026-12-27

### Changed

- Added DeepSeek Harness 0.4 support. `engines.dsh` is now `^0.4.0-rc.1`
  (previously `^0.3.0-rc.5`).
- Verified the Host service and agent tools, the right-sidebar Data Studio tab,
  demo loading and the guided-tour entry on DSH 0.4.0-rc.1.
- Updated README compatibility badges, requirements, the interactive
  architecture page and architecture diagram labels for DSH 0.4.

### Notes

- Reviewed the installed DSH 0.4 upgrade guides. The plugin does not use the
  changed agent-factory, service-key, event-option, timer, workspace-file RPC or
  LLM type-map surfaces; `workspaceRegistry.sessionIds` remains available and
  the runtime data paths were exercised successfully. No runtime source changes
  were required.

## [0.1.4] - 2026-12-26

### Added

- Interactive architecture explorer published with GitHub Pages: click any
  conversation entry, UI workspace, Host module, context source or guardrail to
  inspect its role and implementation link. The page includes bilingual copy,
  light/dark themes, keyboard-accessible controls and pausable flow animation.

### Fixed

- Removed the ambiguous semver caret and tool-namespace wildcard from the
  architecture diagrams: the labels now read `DSH 0.3.x` and `15 native tools`
  (or their Chinese equivalents), while the exact range remains in Requirements.
- Simplified the README DSH compatibility badge to `0.3.x`; the technical
  requirement still states `^0.3.0-rc.5`.

### Changed

- The architecture image and its caption now open the interactive explorer.
  Static previews remain available for README hosts and offline viewing.

## [0.1.3] - 2026-12-26

### Changed

- Rebuilt both architecture diagrams with larger type on a tighter 1600px
  canvas and simplified copy, so the diagrams stay readable at README width.
- Every README image is now linked to its full-resolution source for one-click
  zoom; the screenshot gallery says so explicitly.

## [0.1.2] - 2026-12-26

### Fixed

- Regenerated the English and Simplified Chinese architecture diagrams from a
  clean UTF-8 source. Em dashes, middle dots, arrows and Chinese labels now
  render correctly in the README on GitHub and npm.

## [0.1.1] - 2026-12-26

### Added

- Bilingual 14-step guided tour with a spotlight overlay, keyboard and progress
  navigation, opt-out persistence, manual replay, and automatic demo
  enter/restore. It targets all eight workspaces, the live relationships graph
  and the native agent entry point.
- Storefront metadata for the community catalog: `screenshots.json` (eight
  curated captures) and a 180×180 raster tile icon.

### Changed

- Reworked README in English and Simplified Chinese with artwork, architecture
  diagrams, real UI captures, product tour videos and an accurate feature map.
- Kept the initial long-form feature reference as `docs/REFERENCE.en.md`.

### Fixed

- No-op `flushSave` calls no longer issue redundant document writes, avoiding
  revision conflicts while read-only views load or query history is recorded.
- Guided-tour view changes wait for in-flight query history and persist after
  the Host revision is in sync, so tour steps cannot be undone by late results.
- Closing the tour while a step is still preparing can no longer apply a stale
  view change after the previous workspace has been restored.

## [0.1.0] - 2026-12-26

First public release. Tested with DeepSeek Harness 0.3.0-rc.5.

### Highlights

- Native Data Studio surface in the DSH right sidebar with Data, SQL, Pivot,
  Chart, Dashboard, Analysis, Knowledge and Automation workspaces.
- Governed local and external data sources, including CSV, TSV, TXT, JSON,
  JSONL, Excel, Parquet, SQLite, Access, PostgreSQL, MySQL/MariaDB, SQL Server,
  Oracle and Trino. Read-only SQL is the default; guarded SQL DML is available
  only on sources explicitly switched to Can modify data.
- SQL editor with context-aware autocomplete, syntax/access checks, saved-query
  history, red/green per-line review of agent proposals and client-side result
  filtering, search and sorting.
- Filtered Data and SQL result tables can be saved as personal read-only SQLite
  snapshots with an auto-created reader query for pivots and charts.
- Pivot tables with a drag-and-drop field board, totals, heatmap palettes and
  CSV export.
- Type-aware chart inspector for 20 chart types: titles, number formats,
  decimals, labels, legend position, axes and grid, sorting, Top N, references,
  trendlines and chart-specific controls. Uses a Tableau 10-based default
  palette and refined BI alternatives.
- Dashboards, structured analysis reports with live charts and local knowledge
  citations, and deterministic runbooks.
- Native DSH chat integration: inline SQL/result/cell/element references,
  editable automation prompts, pending SQL proposals and 15 plugin-local
  `data_studio_*` agent tools.
- Complete Chinese and English insurance demo data and UI.

### Security and privacy

- Owner-only Host RPC.
- Credentials stay in Host memory and are never persisted in workspace files.
- Workspace path containment for local data and generated files.
- No separate model client, API key or hidden model calls.
- No telemetry from the plugin itself.

See [README.md](README.md) for limitations and usage details.

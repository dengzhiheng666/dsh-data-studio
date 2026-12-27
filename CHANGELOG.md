# Changelog

All notable changes to Data Studio are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses
[Semantic Versioning](https://semver.org/).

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

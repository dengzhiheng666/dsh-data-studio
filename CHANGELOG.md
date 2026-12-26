# Changelog

All notable changes to Data Studio are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses
[Semantic Versioning](https://semver.org/).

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

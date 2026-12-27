/**
 * Self-contained report styles. The same string is injected into the live
 * Data Studio view and embedded into standalone HTML exports, so the preview,
 * PDF capture and downloaded HTML share one visual definition.
 *
 * Paper styles deliberately use flexbox and concrete theme variables (no CSS
 * Grid / color-mix inside the paper) for predictable html2canvas rendering.
 */
export const REPORT_CSS = `
/* ---------- preview / export shell ---------- */
.kds-rp-export-sandbox { position: fixed; left: -20000px; top: 0; width: 900px; z-index: -10; pointer-events: none; opacity: 1; }
.kds-rp-export-sandbox .kds-report-paper { margin: 0 !important; }
.kds-analysis-document.kds-analysis-preview.kds-rp-preview-wrap { max-width: none; width: 100%; margin: 0; padding: 20px 22px 48px; }

/* ---------- report paper ---------- */
.kds-report-paper {
  box-sizing: border-box;
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
  overflow: hidden;
  color: var(--rp-ink);
  background-color: var(--rp-page);
  background-image: var(--rp-page-pattern);
  background-size: var(--rp-page-pattern-size);
  border-radius: var(--rp-radius);
  box-shadow: var(--rp-shadow);
  font-family: var(--rp-body-font);
  font-size: 14px;
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.kds-report-paper * { box-sizing: border-box; }
.kds-report-paper .kds-icon { display: inline-block; flex: none; vertical-align: middle; }
.kds-report-paper [id] { scroll-margin-top: 24px; }

/* ---------- cover ---------- */
.kds-rp-cover {
  position: relative;
  overflow: hidden;
  padding: 36px 46px 32px;
  color: var(--rp-cover-ink);
  background-image: var(--rp-cover-pattern), var(--rp-cover-bg);
  background-size: cover;
  border-radius: var(--rp-cover-radius) var(--rp-cover-radius) 0 0;
}
.kds-rp-cover::after {
  content: "";
  position: absolute;
  right: -96px;
  bottom: -150px;
  width: 360px;
  height: 360px;
  border: 1px solid rgba(255,255,255,.20);
  border-radius: 50%;
  box-shadow: 0 0 0 36px rgba(255,255,255,.035), 0 0 0 78px rgba(255,255,255,.025);
  pointer-events: none;
}
.kds-rp-cover-top { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 54px; }
.kds-rp-kicker { display: inline-flex; align-items: center; gap: 9px; color: var(--rp-kicker); font-family: var(--rp-body-font); font-size: 10.5px; font-weight: 700; letter-spacing: .18em; line-height: 1.4; text-transform: uppercase; }
.kds-rp-kicker::before { content: ""; width: 26px; height: 1px; background: currentColor; opacity: .85; }
.kds-rp-cover-mark { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 42px; height: 42px; border: 1px solid currentColor; border-radius: 50%; color: var(--rp-kicker); font-family: var(--rp-heading-font); font-size: 13px; font-weight: 700; letter-spacing: .08em; line-height: 1; }
.kds-rp-cover-main { position: relative; z-index: 1; max-width: 680px; }
.kds-rp-cover h1 { max-width: 660px; margin: 0; color: var(--rp-cover-ink); font-family: var(--rp-heading-font); font-size: clamp(30px, 5vw, var(--rp-title-size)); font-weight: var(--rp-heading-weight); line-height: 1.14; letter-spacing: -.025em; overflow-wrap: anywhere; }
.kds-rp-subtitle { max-width: 650px; margin: 14px 0 0; color: var(--rp-cover-muted); font-size: 14.5px; line-height: 1.65; }
.kds-rp-cover-rule { width: 58px; height: 3px; margin-top: 22px; border-radius: 999px; background: var(--rp-kicker); opacity: .95; }
.kds-rp-goal { max-width: 690px; margin-top: 22px; padding-left: 15px; border-left: 2px solid var(--rp-kicker); }
.kds-rp-goal > span { display: block; margin-bottom: 2px; color: var(--rp-kicker); font-size: 9px; font-weight: 700; letter-spacing: .15em; line-height: 1.5; text-transform: uppercase; }
.kds-rp-goal p { margin: 0; color: var(--rp-cover-ink); font-size: 13px; line-height: 1.7; opacity: .94; }
.kds-rp-cover-meta { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 7px 18px; margin-top: 34px; padding-top: 15px; border-top: 1px solid rgba(255,255,255,.20); color: var(--rp-cover-muted); font-size: 10.5px; line-height: 1.5; }
.kds-rp-cover-meta > span { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.kds-rp-cover-meta > span + span::before { content: ""; width: 1px; height: 11px; margin-right: 10px; background: currentColor; opacity: .3; }

/* ---------- body ---------- */
.kds-rp-body { padding: 32px 46px 36px; }
.kds-rp-block-head { display: flex; align-items: center; flex-wrap: wrap; gap: 7px 11px; margin-bottom: 15px; }
.kds-rp-eyebrow { flex: none; color: var(--rp-muted); font-size: 9.5px; font-weight: 700; letter-spacing: .16em; line-height: 1.5; text-transform: uppercase; }
.kds-rp-block-head h2 { flex: 1 1 auto; margin: 0; color: var(--rp-ink); font-family: var(--rp-heading-font); font-size: 20px; font-weight: var(--rp-heading-weight); line-height: 1.35; letter-spacing: -.012em; }
.kds-rp-count { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 24px; height: 21px; padding: 0 7px; border: 1px solid var(--rp-accent-line); border-radius: 999px; background: var(--rp-accent-soft); color: var(--rp-accent); font-size: 10px; font-weight: 700; line-height: 1; }

/* ---------- visual exhibits ---------- */
.kds-rp-exhibits { margin-bottom: 32px; }
.kds-rp-exhibits-flex { display: flex; flex-wrap: wrap; align-items: stretch; gap: 14px; }
.kds-rp-visual { display: flex; flex: 1 1 calc(50% - 7px); flex-direction: column; min-width: 0; max-width: calc(50% - 7px); overflow: hidden; border: 1px solid var(--rp-visual-border); border-radius: 13px; background: var(--rp-panel); box-shadow: var(--rp-visual-shadow); break-inside: avoid; page-break-inside: avoid; }
.kds-rp-visual.is-wide { flex-basis: 100%; max-width: 100%; }
.kds-rp-visual-head { display: flex; align-items: flex-start; gap: 8px; flex: none; padding: 13px 13px 5px; }
.kds-rp-visual-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 27px; height: 27px; border-radius: 8px; background: var(--rp-accent-soft); color: var(--rp-accent); }
.kds-rp-visual-title { display: flex; flex: 1 1 auto; flex-direction: column; gap: 1px; min-width: 0; }
.kds-rp-visual-title strong { overflow: hidden; color: var(--rp-ink); font-size: 12px; font-weight: 680; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
.kds-rp-visual-title small { overflow: hidden; color: var(--rp-muted); font-size: 9.5px; line-height: 1.5; text-overflow: ellipsis; white-space: nowrap; }
.kds-rp-visual-body { display: flex; flex: 1 1 auto; flex-direction: column; justify-content: center; min-height: 120px; padding: 0 5px 5px; }
.kds-rp-visual-body .kds-chart-wrap { background: transparent; }
.kds-rp-visual-body .kds-chart-host { width: 100%; }
.kds-rp-visual-body .kds-chart-host svg { display: block; max-width: 100%; }
.kds-rp-visual-empty { display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 150px; padding: 16px; color: var(--rp-muted); font-size: 11.5px; line-height: 1.55; text-align: center; }
.kds-rp-visual-loading::before { content: ""; width: 13px; height: 13px; border: 2px solid var(--rp-line); border-top-color: var(--rp-accent); border-radius: 50%; animation: kds-rp-spin .9s linear infinite; }
@keyframes kds-rp-spin { to { transform: rotate(360deg); } }

/* ---------- report sections ---------- */
.kds-rp-sections { display: flex; flex-direction: column; }
.kds-rp-section { padding: 24px 0 26px; border-top: 1px solid var(--rp-line-soft); break-inside: avoid; page-break-inside: avoid; }
.kds-rp-section:first-child { padding-top: 2px; border-top: 0; }
.kds-rp-section-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.kds-rp-section-num { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 38px; height: 38px; padding: 0 9px; border-radius: 11px; background: var(--rp-section-num-bg); color: var(--rp-section-num-ink); font-family: var(--rp-heading-font); font-size: 13px; font-weight: 700; letter-spacing: .04em; line-height: 1; }
.kds-rp-section-kicker { display: block; margin-bottom: 3px; color: var(--rp-muted); font-size: 9px; font-weight: 700; letter-spacing: .16em; line-height: 1.5; text-transform: uppercase; }
.kds-rp-section h2 { margin: 0; color: var(--rp-ink); font-family: var(--rp-heading-font); font-size: 22px; font-weight: var(--rp-heading-weight); line-height: 1.32; letter-spacing: -.016em; overflow-wrap: anywhere; }
.kds-rp-markdown { color: var(--rp-ink-soft); font-size: 13.5px; line-height: 1.82; overflow-wrap: anywhere; }
.kds-rp-markdown > :first-child { margin-top: 0; }
.kds-rp-markdown > :last-child { margin-bottom: 0; }
.kds-rp-markdown p { margin: 0 0 11px; }
.kds-rp-markdown strong { color: var(--rp-ink); font-weight: 680; }
.kds-rp-markdown em { font-style: italic; }
.kds-rp-markdown h1, .kds-rp-markdown h2, .kds-rp-markdown h3, .kds-rp-markdown h4 { margin: 18px 0 7px; color: var(--rp-ink); font-family: var(--rp-heading-font); font-weight: var(--rp-heading-weight); line-height: 1.38; }
.kds-rp-markdown h1 { font-size: 20px; }
.kds-rp-markdown h2 { font-size: 18px; }
.kds-rp-markdown h3 { font-size: 16px; }
.kds-rp-markdown h4 { font-size: 14px; }
.kds-rp-markdown ul, .kds-rp-markdown ol { margin: 8px 0 12px; padding-left: 21px; }
.kds-rp-markdown li { margin: 4px 0; padding-left: 2px; }
.kds-rp-markdown li::marker { color: var(--rp-accent); }
.kds-rp-markdown blockquote { margin: 12px 0; padding: 10px 14px; border-left: 3px solid var(--rp-quote-border); border-radius: 0 8px 8px 0; background: var(--rp-quote-bg); color: var(--rp-ink-soft); }
.kds-rp-markdown blockquote p { margin: 0; }
.kds-rp-markdown code { padding: 1px 5px; border-radius: 4px; background: var(--rp-code-bg); color: var(--rp-accent); font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; font-size: .9em; }
.kds-rp-markdown pre { margin: 11px 0; padding: 12px 14px; overflow: auto; border: 1px solid var(--rp-line-soft); border-radius: 9px; background: var(--rp-code-bg); }
.kds-rp-markdown pre code { padding: 0; background: transparent; color: var(--rp-ink); }
.kds-rp-markdown a { color: var(--rp-accent); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; }
.kds-rp-markdown hr { margin: 18px 0; border: 0; border-top: 1px solid var(--rp-line); }
.kds-rp-markdown table { width: 100%; margin: 12px 0; border-collapse: collapse; font-size: 12px; line-height: 1.55; }
.kds-rp-markdown th { background: var(--rp-table-head); color: var(--rp-ink); font-weight: 700; text-align: left; }
.kds-rp-markdown th, .kds-rp-markdown td { padding: 7px 9px; border: 1px solid var(--rp-line); vertical-align: top; }
.kds-citation-ref { margin: 0 1px; font-size: .68em; font-weight: 700; line-height: 0; vertical-align: super; }
.kds-citation-ref a { color: var(--rp-accent); text-decoration: none; }
.kds-rp-empty { margin: 0; padding: 12px 14px; border: 1px dashed var(--rp-line); border-radius: 8px; color: var(--rp-muted); font-size: 12px; font-style: italic; line-height: 1.6; }
.kds-rp-empty-block { padding: 26px 20px; border: 1px dashed var(--rp-line); border-radius: 12px; color: var(--rp-muted); font-size: 12.5px; text-align: center; }

/* ---------- citations appendix ---------- */
.kds-rp-citations { margin-top: 30px; padding: 19px 21px 16px; border: 1px solid var(--rp-line); border-radius: 14px; background: var(--rp-panel); box-shadow: var(--rp-visual-shadow); break-inside: avoid; page-break-inside: avoid; }
.kds-rp-citations-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 2px; padding-bottom: 10px; border-bottom: 1px solid var(--rp-line-soft); }
.kds-rp-citations-head h2 { margin: 2px 0 3px; color: var(--rp-ink); font-family: var(--rp-heading-font); font-size: 18px; font-weight: var(--rp-heading-weight); line-height: 1.35; }
.kds-rp-citations-head p { margin: 0; color: var(--rp-muted); font-size: 10.5px; line-height: 1.6; }
.kds-rp-citation-list { margin: 0; padding: 0; list-style: none; }
.kds-rp-citation-item { display: flex; align-items: flex-start; gap: 9px; padding: 11px 0; border-bottom: 1px dashed var(--rp-line-soft); scroll-margin-top: 16px; break-inside: avoid; page-break-inside: avoid; }
.kds-rp-citation-item:last-child { padding-bottom: 2px; border-bottom: 0; }
.kds-rp-citation-item:target { border-radius: 8px; background: var(--rp-accent-soft); }
.kds-rp-citation-num { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 30px; height: 22px; margin-top: 1px; padding: 0 6px; border-radius: 6px; background: var(--rp-accent-soft); color: var(--rp-accent); font-size: 10.5px; font-weight: 700; line-height: 1; }
.kds-rp-citation-body { flex: 1 1 auto; min-width: 0; }
.kds-rp-citation-title { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 7px; }
.kds-rp-citation-title strong { color: var(--rp-ink); font-size: 12px; font-weight: 680; line-height: 1.5; }
.kds-rp-citation-title > span { color: var(--rp-muted); font-size: 10px; line-height: 1.5; }
.kds-rp-citation-quote { margin: 6px 0; padding: 7px 10px; border-left: 2px solid var(--rp-quote-border); border-radius: 0 6px 6px 0; background: var(--rp-quote-bg); color: var(--rp-ink-soft); font-size: 11.5px; line-height: 1.68; overflow-wrap: anywhere; }
.kds-rp-citation-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; color: var(--rp-muted); font-size: 9.5px; line-height: 1.65; overflow-wrap: anywhere; }
.kds-rp-citation-meta > span:first-child { display: inline-flex; align-items: center; min-height: 18px; padding: 0 6px; border: 1px solid var(--rp-line); border-radius: 999px; font-size: 9px; }
.kds-rp-citation-meta a { color: var(--rp-accent); text-decoration: none; }
.kds-rp-citation-meta code { padding: 0 4px; border-radius: 4px; background: var(--rp-code-bg); font-size: 9px; }
.kds-rp-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 14px; margin-top: 26px; padding-top: 14px; border-top: 1px solid var(--rp-line-soft); color: var(--rp-muted); font-size: 9.5px; letter-spacing: .02em; line-height: 1.6; }
.kds-rp-footer strong { color: var(--rp-ink-soft); font-weight: 650; }

/* ---------- theme flourishes ---------- */
[data-report-theme="ivory"] .kds-rp-cover { border-bottom: 3px solid var(--rp-cover-accent); }
[data-report-theme="ivory"] .kds-rp-cover h1 { font-style: normal; }
[data-report-theme="ivory"] .kds-rp-section h2 { font-style: italic; font-weight: 600; }
[data-report-theme="ivory"] .kds-rp-section-kicker { color: var(--rp-accent-2); }
[data-report-theme="ivory"] .kds-rp-section-num { border: 1px solid var(--rp-accent-line); }
[data-report-theme="ivory"] .kds-rp-exhibits { padding-top: 2px; }

[data-report-theme="navy"] .kds-rp-cover-mark { border-radius: 7px; background: rgba(224,191,126,.13); }
[data-report-theme="navy"] .kds-rp-cover h1 { letter-spacing: -.022em; }
[data-report-theme="navy"] .kds-rp-kicker { letter-spacing: .2em; }
[data-report-theme="navy"] .kds-rp-section-num { border-radius: 5px; background: var(--rp-accent); color: #ffffff; }
[data-report-theme="navy"] .kds-rp-section-kicker { color: var(--rp-accent-2); }
[data-report-theme="navy"] .kds-rp-section { border-top-color: var(--rp-line); }
[data-report-theme="navy"] .kds-rp-section h2 { letter-spacing: -.02em; }
[data-report-theme="navy"] .kds-rp-visual { border-top: 2px solid var(--rp-accent); }
[data-report-theme="navy"] .kds-rp-citations { border-top: 2px solid var(--rp-accent); }

[data-report-theme="mist"] .kds-rp-cover { border: 1px solid rgba(29,95,184,.16); border-bottom: 0; }
[data-report-theme="mist"] .kds-rp-cover::after { border-color: rgba(29,95,184,.18); box-shadow: 0 0 0 36px rgba(255,255,255,.22), 0 0 0 78px rgba(255,255,255,.13); }
[data-report-theme="mist"] .kds-rp-cover-mark { border-radius: 12px; border-color: rgba(29,95,184,.30); background: rgba(255,255,255,.58); box-shadow: 0 4px 20px rgba(29,95,184,.10); }
[data-report-theme="mist"] .kds-rp-cover-rule { width: 72px; height: 4px; background: linear-gradient(90deg, var(--rp-accent), var(--rp-accent-2)); }
[data-report-theme="mist"] .kds-rp-cover-meta { border-top-color: rgba(17,42,68,.16); }
[data-report-theme="mist"] .kds-rp-section-num { border: 1px solid var(--rp-accent-line); border-radius: 50%; }
[data-report-theme="mist"] .kds-rp-visual { border-top: 2px solid var(--rp-accent); }
[data-report-theme="mist"] .kds-rp-exhibits { padding: 14px; border: 1px solid rgba(29,95,184,.12); border-radius: 16px; background: rgba(255,255,255,.42); }
[data-report-theme="mist"] .kds-rp-exhibits .kds-rp-block-head { margin-top: -2px; }
[data-report-theme="mist"] .kds-rp-citations { border-left: 3px solid var(--rp-accent); }

[data-report-theme="midnight"] .kds-rp-cover { border-bottom: 1px solid rgba(125,211,252,.24); }
[data-report-theme="midnight"] .kds-rp-cover h1 { color: #f4fbff; }
[data-report-theme="midnight"] .kds-rp-cover::after { border-color: rgba(125,211,252,.22); box-shadow: 0 0 0 36px rgba(94,234,212,.045), 0 0 0 78px rgba(167,139,250,.035); }
[data-report-theme="midnight"] .kds-rp-cover-mark { border-color: rgba(125,211,252,.48); color: #7dd3fc; box-shadow: 0 0 0 5px rgba(94,234,212,.10), 0 0 26px rgba(94,234,212,.18); }
[data-report-theme="midnight"] .kds-rp-cover-rule { width: 72px; height: 3px; background: linear-gradient(90deg, #5eead4, #a78bfa); box-shadow: 0 0 16px rgba(94,234,212,.50); }
[data-report-theme="midnight"] .kds-rp-section-num { border-radius: 50%; box-shadow: 0 0 0 1px rgba(94,234,212,.24), 0 0 20px -8px rgba(94,234,212,.65); }
[data-report-theme="midnight"] .kds-rp-section-kicker { color: #7dd3fc; }
[data-report-theme="midnight"] .kds-rp-visual { border-color: rgba(125,211,252,.18); }
[data-report-theme="midnight"] .kds-rp-visual-title strong, [data-report-theme="midnight"] .kds-rp-section h2, [data-report-theme="midnight"] .kds-rp-block-head h2 { color: #f4fbff; }
[data-report-theme="midnight"] .kds-rp-citations { border-color: rgba(125,211,252,.20); background: #131c28; }

/* ---------- language refinements ---------- */
.kds-report-paper[lang="zh-CN"] .kds-rp-kicker { letter-spacing: .12em; }
.kds-report-paper[lang="zh-CN"] .kds-rp-cover h1 { letter-spacing: -.01em; line-height: 1.22; }
.kds-report-paper[lang="zh-CN"] .kds-rp-section h2 { letter-spacing: 0; line-height: 1.42; }
.kds-report-paper[lang="zh-CN"] .kds-rp-cover-mark { font-family: var(--rp-body-font); letter-spacing: .02em; }
.kds-report-paper[lang="zh-CN"] .kds-rp-markdown { line-height: 1.9; }

/* ---------- theme picker UI (outside the paper) ---------- */
.kds-rp-theme-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.kds-rp-theme-label { color: var(--kds-text-2); font-size: 11px; line-height: 1.4; }
.kds-rp-theme-options { display: flex; flex-wrap: wrap; gap: 4px; }
.kds-rp-theme-btn { display: inline-flex; align-items: center; gap: 5px; min-height: 26px; padding: 2px 8px 2px 4px; border: 1px solid var(--kds-border); border-radius: 7px; background: var(--kds-bg); color: var(--kds-text-2); font-size: 11px; line-height: 1.2; cursor: pointer; transition: border-color .12s ease, color .12s ease, background-color .12s ease, box-shadow .12s ease; }
.kds-rp-theme-btn:hover { border-color: var(--kds-border-strong); color: var(--kds-text); background: var(--kds-surface-2); }
.kds-rp-theme-btn.is-active { border-color: var(--kds-accent); color: var(--kds-text); background: var(--kds-surface); box-shadow: 0 0 0 2px var(--kds-accent-soft); font-weight: 600; }
.kds-rp-theme-swatch { display: inline-block; flex: none; width: 17px; height: 17px; border-radius: 5px; border: 1px solid rgba(128,128,128,.28); box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); }
.kds-rp-theme-btn:focus-visible { outline: 2px solid var(--kds-accent); outline-offset: 1px; }

/* ---------- responsive preview ---------- */
@media (max-width: 720px) {
  .kds-analysis-document.kds-analysis-preview.kds-rp-preview-wrap { padding: 12px 8px 30px; }
  .kds-rp-cover { padding: 28px 24px 24px; }
  .kds-rp-body { padding: 24px 22px 28px; }
  .kds-rp-cover-top { margin-bottom: 36px; }
  .kds-rp-visual { flex-basis: 100%; max-width: 100%; }
  .kds-rp-section h2 { font-size: 20px; }
}
`;

export default REPORT_CSS;

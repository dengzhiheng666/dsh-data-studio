// Guided product tour: shared, dependency-free step data and copy.
// Selectors point at data-tour attributes owned by the Data Studio components.

export const TOUR_DISABLED_KEY = 'dsh-data-studio:tour-auto-disabled'

export const TOUR_UI = {
  en: {
    kicker: 'QUICK TOUR',
    close: 'Close tour',
    back: 'Back',
    next: 'Next',
    finish: 'Finish',
    skip: 'Skip tour',
    optOut: 'Don’t auto-start this tour again',
    dotsLabel: 'Tour steps',
    stepAria: 'Go to step {n}: {title}',
    progress: '{n} of {total}',
  },
  zh: {
    kicker: '快速导览',
    close: '关闭导览',
    back: '上一步',
    next: '下一步',
    finish: '完成',
    skip: '跳过导览',
    optOut: '下次不再自动显示此导览',
    dotsLabel: '导览步骤',
    stepAria: '前往第 {n} 步：{title}',
    progress: '第 {n} / {total} 步',
  },
}

export const TOUR_STEPS = [
  {
    id: 'welcome',
    icon: 'compass',
    selector: null,
    tab: 'dashboard',
    copy: {
      en: {
        title: 'Welcome to Data Studio',
        body: 'Take a one-minute tour of your analysis workspace beside the chat. It opens the built-in insurance demo for you and leaves your real workspace untouched.',
      },
      zh: {
        title: '欢迎来到数据工作室',
        body: '用一分钟熟悉对话旁边的分析工作区。导览会临时打开内置保险演示，你的真实工作区不会受到修改。',
      },
    },
  },
  {
    id: 'tabs',
    icon: 'dashboard',
    selector: '[data-tour="topbar"]',
    tab: 'dashboard',
    copy: {
      en: {
        title: 'Eight workspaces, one panel',
        body: 'Move from data to SQL, pivots, charts, dashboards, reports, knowledge and automation. The tab strip scrolls in a narrow panel — the tour will take you through every view.',
      },
      zh: {
        title: '八个工作区，一个面板',
        body: '从数据、SQL、透视表、图表、仪表板、分析，到知识库和自动化。窄面板里的标签栏可以横向滚动——导览会带你走遍每个工作区。',
      },
    },
  },
  {
    id: 'demo',
    icon: 'play',
    selector: '[data-tour="actions"]',
    tab: 'dashboard',
    copy: {
      en: {
        title: 'Try freely in Demo mode',
        body: 'Demo changes stay in memory and never overwrite real files. The save indicator and Exit Demo live here; edits in a real workspace save automatically.',
      },
      zh: {
        title: '在演示里放心尝试',
        body: '演示中的修改只保存在内存中，不会覆盖真实文件。保存状态和「退出演示」都在这里；真实工作区中的修改会自动保存。',
      },
    },
  },
  {
    id: 'data',
    icon: 'table',
    selector: '[data-tour="data-browse"]',
    tab: 'data',
    subtab: 'browse',
    copy: {
      en: {
        title: 'Start with the data',
        body: 'Browse sources and tables, filter columns, search, sort and page through rows. Right-click a table or cell for actions and a ready-to-use DSH reference.',
      },
      zh: {
        title: '先从数据开始',
        body: '浏览数据源和数据表，按列筛选、搜索、排序与分页。右键数据表或单元格，可获得操作、查询或可直接使用的 DSH 引用。',
      },
    },
  },
  {
    id: 'relations',
    icon: 'link',
    selector: '[data-tour="relationships"]',
    tab: 'data',
    subtab: 'relations',
    copy: {
      en: {
        title: 'See how the data connects',
        body: 'The relationship graph maps foreign keys, inferred links, shared keys and junction tables. Drag tables, zoom, and click a link to inspect cardinality and confidence. The demo has 4 databases, 12 tables and 19 links.',
      },
      zh: {
        title: '看清数据之间的关联',
        body: '关系图标注外键、推断关联、共享键和联结表。可拖动、缩放，点击连线查看基数与置信度。演示包含 4 个库、12 张表、19 条关联。',
      },
    },
  },
  {
    id: 'sql',
    icon: 'sql',
    selector: '[data-tour="sql-view"]',
    tab: 'sql',
    copy: {
      en: {
        title: 'Ask in SQL, read-only by default',
        body: 'Saved queries sit on the right. The editor understands the schema and checks syntax and permissions as you type. Run a selection or statement with Ctrl/⌘+Enter; filter, export or reference the results.',
      },
      zh: {
        title: '用 SQL 提问，默认只读',
        body: '已保存的查询在右侧。编辑器理解表结构，会实时检查语法和权限；Ctrl/⌘+Enter 运行选区或整条语句，结果可筛选、导出或引用给 Agent。',
      },
    },
  },
  {
    id: 'pivot',
    icon: 'pivot',
    selector: '[data-tour="pivot-view"]',
    tab: 'pivot',
    copy: {
      en: {
        title: 'Slice without formulas',
        body: 'Drag fields into Rows, Columns, Values and Filters. Toggle row and column totals or a heatmap in one click, then export what you see as CSV.',
      },
      zh: {
        title: '不写公式，也能自由切片',
        body: '把字段拖入行、列、值和筛选区；一键开关行列合计或热力图，再将当前结果导出为 CSV。',
      },
    },
  },
  {
    id: 'charts',
    icon: 'chart',
    selector: '[data-tour="chart-view"]',
    tab: 'chart',
    copy: {
      en: {
        title: 'Twenty ways to show the story',
        body: 'Choose from 20 chart types. The inspector shows only the settings that fit the selected chart — labels, legends, axes, Top N, reference lines, trendlines and more. Export as SVG or PNG.',
      },
      zh: {
        title: '20 种图表，把结论画出来',
        body: '在 20 种图表中选择。检查器只显示适合当前图表的设置——标签、图例、坐标轴、Top N、参考线、趋势线等；可导出 SVG 或 PNG。',
      },
    },
  },
  {
    id: 'dashboard',
    icon: 'dashboard',
    selector: '[data-tour="dashboard-view"]',
    tab: 'dashboard',
    copy: {
      en: {
        title: 'One canvas for the whole picture',
        body: 'Switch to Layout to drag any widget to a new position and pull its edges or corners to resize. Auto arrange tightens gaps, while Optimize with DSH asks the native agent to rework the hierarchy and spacing. In the demo, the product, region and channel filters above the canvas update KPIs, charts and pivots together.',
      },
      zh: {
        title: '一块画布，看清全局',
        body: '切到「布局」后，可直接拖拽任意控件调整位置，拖动边缘或圆角缩放；「自动排列」收紧留白，「DSH 优化布局」让原生 Agent 重排层级与间距。演示仪表板顶部的产品线、区域、渠道筛选会联动 KPI、图表与透视表。',
      },
    },
  },
  {
    id: 'analysis',
    icon: 'analysis',
    selector: '[data-tour="analysis-view"]',
    tab: 'analysis',
    copy: {
      en: {
        title: 'Turn numbers into evidence',
        body: 'Reports open in a polished preview with live exhibits and numbered citations. Choose one of four report backgrounds, export HTML, PDF, Word, Markdown or JSON, or click Generate & design with DSH to let the native agent complete content and pick a layout.',
      },
      zh: {
        title: '从数字到有依据的报告',
        body: '报告默认进入带实时图表与编号引用的成品预览。可选择四套报告背景模板，导出 HTML、PDF、Word、Markdown 或 JSON；点「DSH 生成与排版」可让原生 Agent 一键补全内容并选择版式。',
      },
    },
  },
  {
    id: 'knowledge',
    icon: 'knowledge',
    selector: '[data-tour="knowledge-view"]',
    tab: 'knowledge',
    copy: {
      en: {
        title: 'Keep the context behind the numbers',
        body: 'Build a workspace knowledge base from notes, PDF or DOCX files, or public web pages. Local hybrid retrieval finds ranked excerpts that the agent can verify and cite in reports.',
      },
      zh: {
        title: '把分析背后的知识留下来',
        body: '用笔记、PDF / DOCX 文件或公开网页构建工作区知识库。本地混合检索返回排序片段，Agent 可核对并引用到报告。',
      },
    },
  },
  {
    id: 'automation',
    icon: 'automation',
    selector: '[data-tour="automation-view"]',
    tab: 'automation',
    copy: {
      en: {
        title: 'Let the routine run itself',
        body: 'Create deterministic runbooks that refresh queries, pivots and charts, export CSV, Markdown or JSON and log a notice — manually or on a schedule while DSH is open.',
      },
      zh: {
        title: '重复工作，按计划自动完成',
        body: '创建确定性运行手册：刷新查询、透视表和图表，导出 CSV、Markdown 或 JSON，并写入通知日志——可手动或定时执行，DSH 打开期间生效。',
      },
    },
  },
  {
    id: 'agent',
    icon: 'sparkles',
    selector: '[data-tour="agent-hint"], [data-tour="dsh-optimize"]',
    tab: 'dashboard',
    copy: {
      en: {
        title: 'Your agent works in the same workspace',
        body: 'Right-click any widget, chart, table cell, query, result or report section and choose “Quote for DSH Agent” to continue in the native chat with exact context. “Optimize with DSH” on a dashboard and “Generate & design with DSH” in Analysis are the two dedicated one-click agent workflows.',
      },
      zh: {
        title: '与原生 Agent，共用一个工作区',
        body: '右键任意控件、图表、表格单元格、查询、结果或报告章节，选择「引用给 DSH Agent」，即可带着精确上下文在原生对话中继续提问。仪表板的「DSH 优化布局」与分析页的「DSH 生成与排版」是两处专用的一键 Agent 工作流。',
      },
    },
  },
  {
    id: 'finish',
    icon: 'check',
    selector: null,
    tab: 'dashboard',
    copy: {
      en: {
        title: 'You’re ready to explore',
        body: 'That’s the tour. Stay in the demo as long as you like, or exit it to connect your own data. Replay this tour anytime from the Tour button in the header.',
      },
      zh: {
        title: '可以开始探索了',
        body: '这就是本次导览。你可以继续体验演示，或退出演示接入自己的数据；之后随时可点击顶部的「导览」重播。',
      },
    },
  },
]

export function fillTourText(template, vars = {}) {
  let text = String(template ?? '')
  for (const [key, value] of Object.entries(vars)) text = text.split(`{${key}}`).join(String(value))
  return text
}

export function tourAutoDisabled() {
  try { return window.localStorage.getItem(TOUR_DISABLED_KEY) === '1' } catch { return false }
}

export function setTourAutoDisabled(value) {
  try {
    if (value) window.localStorage.setItem(TOUR_DISABLED_KEY, '1')
    else window.localStorage.removeItem(TOUR_DISABLED_KEY)
  } catch { /* private mode or blocked storage: auto-start still works for this page */ }
}

<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.zh.jpg" title="查看原图">
  <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.zh.jpg" alt="dsh-data-studio — 把数据，聊成答案。DeepSeek Harness 原生数据工作室" width="100%"  />
</a>

# dsh-data-studio

**把数据，聊成答案。** 停靠在 DeepSeek Harness 对话旁边的原生分析工作区：SQL、透视表、20 种图表、可拖拽仪表板、四套视觉主题的分析报告、带引用的知识库与自动化。原生 Agent 通过 15 个插件内工具，与你共用同一个工作区。

<a href="https://www.npmjs.com/package/dsh-data-studio"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/npm.svg" alt="npm version"></a>
<a href="#quality"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/tests.svg" alt="210 项测试通过"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/license.svg" alt="Apache 2.0 许可证"></a>
<a href="#quick-start"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/dsh.svg" alt="DSH 0.4.x"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/stargazers"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/stars.svg" alt="GitHub stars"></a>
<a href="https://dengzhiheng666.github.io/dsh-data-studio/"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/architecture.svg" alt="交互式架构探索"></a>

<p>
  <a href="#demo">演示</a>&nbsp;·&nbsp;
  <a href="#quick-start">快速开始</a>&nbsp;·&nbsp;
  <a href="#refinements">本次精修</a>&nbsp;·&nbsp;
  <a href="#gallery">界面一览</a>&nbsp;·&nbsp;
  <a href="#workspaces">工作区</a>&nbsp;·&nbsp;
  <a href="#agent">Agent 协作</a>&nbsp;·&nbsp;
  <a href="#security">安全</a>&nbsp;·&nbsp;
  <a href="#architecture">架构</a>&nbsp;·&nbsp;
  <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md">更新日志</a>&nbsp;·&nbsp;
  <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README.md">English</a>
</p>

<sub><b>v0.3.1</b> · 交互与报告交付精修版 · 8 个工作区 · 15 个原生 Agent 工具 · 4 套报告背景 · 5 种导出 · 已在 DSH 0.4.0-rc.1（Windows）验证</sub>

</div>

---

<a id="overview"></a>
## 为什么是 dsh-data-studio？

> 多数分析工具让你离开对话去查数；dsh-data-studio 把工作台放到对话旁边——沿用同一个 DSH 模型、权限与会话。

| 核心价值 | 对你意味着什么 |
| --- | --- |
| **原生融入 DSH** | 停靠在右侧栏、可切换到原生全屏，与原生对话共用同一个 Host 工作区。无需 Python sidecar、第二套模型客户端，也不需要插件 API Key。 |
| **完整分析闭环** | 数据 → SQL → 透视表 → 图表 → 仪表板 → 分析 → 知识库 → 自动化。现在还能把仪表板拖成你想要的样子，并把分析直接交付为 HTML、PDF、Word、Markdown 或 JSON。 |
| **Host 级护栏** | 默认只读 SQL，按数据源显式开启写入，路径限制在工作区内，数据库密码仅驻内存，Agent 的 SQL 修改须逐项确认，不做隐藏模型调用。 |
| **可验证的证据** | 210 项自动化测试、确定性的中英文保险演示、本 README 中的真实界面截图与重新制作的演示视频，以及作为纯 Node 插件在 DSH 中运行的实现。 |

**一眼看懂：** 8 个工作区 · 15 个 `data_studio_*` Agent 工具 · 20 种图表 · 4 套报告视觉模板 · 5 种报告导出格式 · 仪表板拖拽/缩放与联动筛选 · 14 步内置导览 · 工作区文件、SQLite/Access 与 5 种实时数据库。

---

<a id="demo"></a>
## 演示

<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.zh.gif" title="查看原图">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.zh.gif" alt="dsh-data-studio 产品导览：可拖拽仪表板、联动筛选、聚焦的瀑布图、右键引用与原生 Agent、四套报告主题和五种导出" width="720"  />
  </a>

<sub>▶ <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.zh.mp4"><b>观看完整高清导览（MP4，1440×810，51.6 秒）</b></a> · GIF 为 720×405 / 8fps 预览 · 画面来自内置保险演示工作区的真实界面。</sub>

</div>

### 30 秒上手

1. 在任意会话顶部点击 **数据工作室**，或从右侧栏引导卡打开，再点 **演示**。浏览演示不需要 API Key；AI 功能使用你现有的 DSH 模型与权限。
2. 从 **仪表板** 开始：顶部点 **产品线 / 区域 / 渠道** 可切换细分，KPI、图表与透视表会一起更新；切到 **布局** 可拖拽控件移动、拖动边缘或四角缩放，也可点 **DSH 优化布局** 让原生 Agent 重排。
3. 打开 **图表 → 目标达成缺口桥**：瀑布图默认自动聚焦中间增减，Y 轴起点约为 1,300；也可在右侧检查器手动填写起点/终点或恢复自动。
4. 打开 **分析**：默认进入带视觉主题的成品预览；点击四套背景模板切换风格，点 **导出** 选择 HTML、PDF、Word、Markdown 或 JSON，或点 **DSH 生成与排版** 让 Agent 补全内容并挑选模板。
5. 右键任意控件、图表、表格单元格、查询或报告章节 → **引用给 DSH Agent**，在原生对话中继续提问。点 **退出演示** 回到真实工作区；演示中的修改只保存在 Host 内存，不会覆盖真实文件。

演示工作区提供中英文两套内容：4 个 SQLite 库、12 张表、8 条已保存查询、3 张透视表、6 张图表、12 个控件的仪表板（含产品线、区域、渠道三组联动筛选；固定为 12 列、21 行、无空洞的紧凑层级）、一篇含 3 张实时图表与 23 条引用备注的 6 章节完整报告、每语言 8 篇知识文档，以及 1 个 6 步月度运行手册。分析报告默认使用「象牙商务」主题，可切换 4 套视觉背景，并可导出 5 种格式。

### 想先被带着走一遍？试试内置导览

**14 步交互式导览**会用内置演示带你走遍全部 8 个工作区：自动切换视图、高亮当前区域，并在结束后回到你原来的工作区。空白工作区首次打开时会自动开始（会先避开 DSH 的其他弹窗），之后随时可在顶部点 **导览** 重播。可用 **下一步 / 上一步**、进度圆点或 `←` / `→` 操作，按 `Esc` 关闭；勾选 **下次不再自动显示此导览** 可停止自动启动。导览期间不会修改你的真实数据。


---

<a id="quick-start"></a>
## 快速开始

**环境要求：** DeepSeek Harness `^0.4.0-rc.1`。已在 DSH **0.4.0-rc.1** 的 Windows 版本上验证。

### 从 npm 安装

在 **DSH → 插件 → 添加插件** 中搜索 `dsh-data-studio`；也可以使用命令行：

```powershell
dsh plugin add dsh-data-studio
```

如果你的 DSH 版本在安装插件后要求确认或重新加载，请按界面提示操作。然后：

1. 打开任意对话，点击顶部的 **数据工作室**（或右侧栏引导卡）。右侧栏标签会被记住；如果关闭了它，可用顶部入口重新打开。
2. 点击 **演示** 零配置体验，或选择 **添加数据源** 接入自己的数据。
3. 使用右侧栏自带的 **全屏** 控件获得更宽的 BI 工作视角；需要和 Agent 讨论时，再回到并排布局。

插件会为当前会话打开一次，并绑定该会话的工作区。已有的 **武鲸（Kung Fu Whale）** Data Studio 工作区可直接从 `.kungfu-studio/studio.json` 打开，未知字段会保留。

### 从源码运行

使用 **Node.js 24** 开发与测试。

```powershell
git clone https://github.com/dengzhiheng666/dsh-data-studio.git
cd dsh-data-studio
npm ci
npm run check
```

`npm run check` 会重新用 esbuild 构建由 DSH 客户端模块加载器载入的 `client.js`，并运行测试套件。要在本地调试，可将检出目录作为本地插件载入你的 DSH profile。

---

<a id="refinements"></a>
## 本次精修

| 方向 | 现在的体验 |
| --- | --- |
| **暗色主题对比度** | 主按钮改用 DSH 的 `button-primary-fill / label-primary-foreground` 令牌，暗色下不再是白底白字；品牌标使用固定墨绿渐变，悬停、禁用和焦点状态保持可读。 |
| **仪表板直接操作** | 布局模式下可拖拽任意控件移动位置，拖动 8 个边/角手柄调整尺寸，带网格落点预览和推挤式防重叠；「自动排列」一键收紧留白。键盘可用 Tab 聚焦控件，方向键移动，Shift + 方向键缩放。 |
| **一键 DSH 优化布局** | 仪表板工具栏的 **DSH 优化布局** 会把当前仪表板、网格尺寸与保留约束交给原生 Agent，由它重排层级、对齐和间距后写回。 |
| **演示联动筛选** | 演示仪表板新增产品线、区域、渠道三组筛选；点击即切换细分，KPI、图表和透视表联动更新，选择随仪表板状态保存。 |
| **右键优先的 Agent 入口** | 移除数据、SQL、透视表、图表、仪表板和自动化中的通用「问 AI」按钮；全局提示条与右键菜单引导用户引用控件、图表、单元格、查询结果、SQL 或报告章节。只保留仪表板「DSH 优化布局」与分析「DSH 生成与排版」两处专用一键 Agent 工作流；主要创建 / 运行按钮首次点击即执行原操作，不再弹出隐藏菜单。 |
| **瀑布图动态 Y 轴** | 自动起点默认取 `min(最低运行合计 − 留白, 最大合计 − 1.5 × 最大单步增减)`，同时保证完整包含最低运行合计；演示图聚焦到约 1,300–1,380。可在检查器手动设置起点/终点或恢复自动，超出范围的柱体安全裁剪；起点不小于终点时会显示行内提示并回退到自动范围。 |
| **分析交付** | 分析默认进入成品预览；新增象牙商务、深海咨询、雾蓝数据、午夜简报四套视觉模板；导出菜单提供 HTML、PDF（直接下载）、Word（.docx）、Markdown、JSON；HTML、PDF、Word 保留主题、图表与引用，Markdown 保留正文、引用与图表清单，JSON 为结构化数据包；一键 **DSH 生成与排版** 由 Agent 补全内容、选择模板并优化结构。 |

---

<a id="gallery"></a>
## 界面一览

以下均来自中英文保险演示工作区的真实截图。**点击任意图片可查看原图。**

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.zh.jpg" alt="数据工作室仪表板：联动筛选栏、KPI 卡片与自动聚焦 Y 轴的目标达成缺口瀑布图" width="100%"  />
      </a>
      <br/><sub><b>仪表板</b> — 产品线 / 区域 / 渠道联动筛选，KPI 与图表实时更新。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/layout.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/layout.zh.jpg" alt="仪表板布局模式：选中控件的八向缩放手柄、拖拽提示与 DSH 优化布局按钮" width="100%"  />
      </a>
      <br/><sub><b>布局模式</b> — 拖拽移动、拉边缩放，或交给 DSH 一键优化排版。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.zh.jpg" alt="SQL 编辑器：语法高亮、已保存查询、只读状态与查询结果表" width="100%"  />
      </a>
      <br/><sub><b>SQL</b> — 结构感知补全、只读状态、结果筛选与右键引用。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/relations.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/relations.zh.jpg" alt="跨 4 个 SQLite 演示库的交互式关系图：12 张表与 19 条关联" width="100%"  />
      </a>
      <br/><sub><b>关系图</b> — 4 个库、12 张表与 19 条关联，可交互探索。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.zh.jpg" alt="带字段面板、热力着色、行合计与列合计的透视表" width="100%"  />
      </a>
      <br/><sub><b>透视表</b> — 拖拽字段、热力图、合计与数字格式。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.zh.jpg" alt="目标达成缺口瀑布图：自动聚焦到约 1,300–1,380 的 Y 轴、清晰可比较的中间变化柱与右侧图表检查器" width="100%"  />
      </a>
      <br/><sub><b>图表</b> — 20 种图表；瀑布图自动聚焦变化，也可手动设置 Y 轴起点/终点。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.zh.jpg" alt="分析报告默认预览：象牙商务背景、封面、实时图表证据、可读章节与来源引用" width="100%"  />
      </a>
      <br/><sub><b>分析</b> — 默认成品预览，带实时图表、引用与四套报告背景。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/export.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/export.zh.jpg" alt="报告导出菜单：HTML、PDF、Word、Markdown 与 JSON 五种格式；HTML、PDF、Word 保留当前主题、图表与引用" width="100%"  />
      </a>
      <br/><sub><b>报告导出</b> — HTML、PDF、Word、Markdown、JSON 全部本地生成；PDF 直接下载，不弹打印对话框。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.zh.jpg" alt="知识库工作区：文档查看器、片段引用与文档列表" width="100%"  />
      </a>
      <br/><sub><b>知识库</b> — 按工作区隔离的文档、排序摘录与引用快照。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/automation.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/automation.zh.jpg" alt="自动化运行手册：月度计划，以及刷新、导出与日志等确定性步骤" width="100%"  />
      </a>
      <br/><sub><b>自动化</b> — 手动或定时刷新 / 导出 / 日志运行手册，保留运行历史。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/themes.zh.jpg" title="查看原图">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/themes.zh.jpg" alt="四套报告视觉模板实拍：象牙商务、深海咨询、雾蓝数据、午夜简报" width="100%"  />
  </a>
  <br/><sub><b>四套报告背景</b> — 象牙商务、深海咨询、雾蓝数据、午夜简报；预览与 HTML、PDF、Word 导出共用同一主题，选择随分析保存。</sub>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/data.zh.jpg" title="查看原图">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/data.zh.jpg" alt="数据浏览：保险销售数据表、列元数据与数据源管理器" width="100%"  />
  </a>
  <br/><sub><b>数据浏览（数据 → 浏览）</b> — 对任意表筛选、搜索、排序与分页；可保存筛选后的只读快照，或生成对应 SQL。</sub>
</p>

---

<a id="workspaces"></a>
## 八个工作区，一条分析链路

| 工作区 | 它能做什么 | 进阶能力 |
| --- | --- | --- |
| **数据** | 浏览、筛选并理解每个数据源。 | Excel 风格的按列筛选、搜索、服务端分页与排序、列元数据、资源管理器操作、CSV 导出。筛选后的表可保存为个人只读 SQLite 快照，并自动配好读取 Query。**关系图**呈现声明、推断、共享键与连接表关联，带基数、置信度、搜索、拖拽、缩放与检查器。右键数据源、表或列可引用给 DSH Agent。 |
| **SQL** | 更有把握地编写、运行与审阅查询。 | CodeMirror 6 编辑器、上下文感知补全、方言与权限诊断、执行选区或整条语句（`Ctrl/⌘+Enter`）、保存查询与历史。结果可筛选、排序、导出，并可生成新的已保存查询或只读快照。选中 SQL 后按 `Ctrl+Shift+I` 插入行内引用；右键结果区域或单元格，把完整查询结果（含 SQL 与 schema）或单元格证据交给 DSH Agent。 |
| **透视表** | 不写公式也能自由切片。 | 拖拽字段到行、列、值与筛选区（最多 4 个行字段、3 个列字段）；`sum`、`avg`、`count`、`min`、`max`、`countDistinct`；独立开关行 / 列 / 总计；粘性表头；热力色调色板、强度与图例；数字格式、排序与 CSV 导出。 |
| **图表** | 把查询或透视结果变成一张图。 | 20 种图表，可由关联透视表或独立查询驱动。类型感知检查器只显示当前图表真正适用的设置：标题、数字格式、标签、图例、坐标轴 / 网格、分类排序、Top N +「其他」、堆积、参考线、趋势线与 R²，以及图表专属选项；支持 SVG / PNG 导出。**瀑布图**自动聚焦中间变化（演示数据约 1,300–1,380），也可手动设置 Y 轴起点/终点并随时恢复自动。 |
| **仪表板** | 组合 KPI、图表、透视表与备注。 | 响应式网格（默认 12 列）。**布局模式**下可拖拽任意控件移动位置，拖动边缘或四角缩放，带网格落点预览和防重叠排布；保留方向/尺寸按钮、逐控件设置与自动排列。**DSH 优化布局**一键交给原生 Agent 重排。演示仪表板带产品线、区域、渠道联动筛选，KPI、图表与透视表同步更新；筛选定义和选择保存在仪表板资产中。 |
| **分析** | 写出结构化、有依据的报告，并直接交付。 | **默认进入成品预览**：封面、实时图表证据、章节与来源引用共用一套报告背景。四套视觉模板（象牙商务、深海咨询、雾蓝数据、午夜简报）可一键切换。导出菜单提供 HTML、PDF（浏览器本地直接生成并下载）、Word（.docx）、Markdown 与 JSON；HTML/PDF/Word 保留主题、图表与引用。**DSH 生成与排版**一键让原生 Agent 补全章节、选择模板并优化结构；切到 **编辑** 仍可手动改 Markdown、要点与知识引用。 |
| **知识库** | 保存分析背后的上下文。 | 按工作区隔离的 SQLite 索引。可粘贴文本，上传 TXT、Markdown、HTML、PDF、DOCX，或抓取公开静态网页。本地混合词法排序（中文 bigram + 英文 token）、片段查看器、标签与可追溯的检索结果。 |
| **自动化** | 在 DSH 打开期间自动处理重复工作。 | 手动、间隔、每天、每周或每月运行手册。确定性步骤可刷新查询、透视表或图表；导出查询 CSV、分析 Markdown 或仪表板 JSON；写入通知日志。支持启用 / 停用与运行历史。需要 Agent 协助设计时，右键引用当前自动化或相关元素再发起对话。 |

### 数据源

- **工作区文件：** CSV、TSV、TXT（自动探测或指定分隔符 / 固定宽度）、JSON、JSONL、XLSX / XLSM（第一张表）、Parquet 与 SQLite。
- **本地数据库：** SQLite 文件与 Access `.mdb` / `.accdb` 文件（Access 通过本地只读缓存物化后查询）。
- **实时数据库：** PostgreSQL、MySQL/MariaDB、SQL Server、Oracle 与 Trino，使用各自的 Node 驱动。
- **已有 KFW 工作区：** 直接读写 `.kungfu-studio/studio.json`，并保留插件不认识的字段。

---

<a id="agent"></a>
## 与原生 Agent 协作

dsh-data-studio 不再用一排「问 AI」按钮打断界面，而是让**右键引用**成为主要入口：先带上精确上下文，再在原生对话里提问。

- **页面 → 对话。** 选中 SQL、在结果区域右键引用整份结果、右键单元格或任意带上下文的目标元素。插件通过 DSH 原生输入框插入引用，**不会自动发送**；你可以在引用后继续输入自己的问题。引用报告章节、仪表板控件、图表或引用备注时，会预填针对该类型对象的可编辑指令。
- **对话 → 工作区。** Agent 调用 15 个插件内 `data_studio_*` 工具操作同一个 Host 工作区。页面通过 revision 实时刷新，Agent 创建或修改的资产会立即出现。
- **两处一键 Agent 工作流。** **DSH 优化布局**（仪表板）和 **DSH 生成与排版**（分析）会直接向当前对话发送带有完整约束的请求：前者保留全部控件、数据绑定与筛选后重排布局；后者基于真实数据补全章节、选择报告背景并维护真实引用。原生对话仍按你的模型、权限与审批策略执行。
- **SQL 修改有人工审核。** 修改建议以 pending 保存，并在 SQL 编辑器内呈现为红 / 绿块。你可以逐行或逐块接受、拒绝；只有接受的行才写回，拒绝的行恢复原文。Agent 没有直接写数据的工具。

| 页面引用 | 行内标记 | Agent 工具 | 它补齐的上下文 |
| --- | --- | --- | --- |
| SQL 选区 | `sqlref_…` | `data_studio_sql_reference` | 选中 SQL 与行号范围、当前整条查询与原始快照、schema、近期运行与待审建议。 |
| 查询结果 | `resref_…` | `data_studio_result_reference` | 快照元数据、列统计、有界分页行、已执行 SQL、历史、schema 与待审建议。 |
| 数据单元格 | `cellref_…` | `data_studio_cell_reference` | 完整行、行身份 / 键策略、写入就绪状态、数据源 schema、相关查询与操作指引。 |
| 任意页面元素 | `elref_…` | `data_studio_element_reference` | 元素上下文、最新匹配资产、当前工作区上下文、精简资产清单与操作指引。报告章节、仪表板控件、图表和引用备注都会附带针对性的编辑指令。 |

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.zh.jpg" title="查看原图">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.zh.jpg" alt="在分析报告封面右键：引用给 DSH Agent（只插入引用，不发送）或交给 DSH Agent 处理（引用 + 可编辑指令）" width="820"  />
  </a>
  <br/><sub><b>右键引用</b> — 右键报告章节、仪表板控件、图表、表格单元格、查询结果或 SQL 选区，把精确上下文带入原生对话。引用只插入输入框，不会自动发送。</sub>
</p>

<details>
<summary><b>全部 15 个插件内工具</b></summary>

- **工作区与数据：** `data_studio_status`、`data_studio_sources`、`data_studio_query`、`data_studio_assets`、`data_studio_open`
- **知识库：** `data_studio_knowledge_list`、`data_studio_knowledge_search`、`data_studio_knowledge_get`、`data_studio_knowledge_add`、`data_studio_knowledge_delete`
- **引用与审阅：** `data_studio_sql_reference`、`data_studio_sql_propose_edit`、`data_studio_result_reference`、`data_studio_cell_reference`、`data_studio_element_reference`

所有工具都注册在插件自己的生命周期内，禁用或卸载插件时一并移除。`data_studio_*_reference` 工具只读取上下文；`data_studio_sql_propose_edit` 只创建待审建议。

</details>

---

<a id="security"></a>
## 安全与隐私

护栏在 Host 中强制执行，而不是只写在提示词里。

| 边界 | 实际约束 |
| --- | --- |
| **默认只读** | SQL 守卫在词法层识别字符串与注释，拒绝多语句、写入 / 管理类 PRAGMA 与加锁读。SQLite 读使用只读连接与 authorizer；PostgreSQL / MySQL 在只读模式下使用只读会话。写入必须由数据源明确保存为 **可修改数据**，仅 SQLite 与实时数据库可选。SQL 编辑器每次请求只允许一条受守卫的 `INSERT` / `UPDATE` / `DELETE` / `REPLACE`；DDL、ATTACH / DETACH、事务、管理 PRAGMA 与存储过程 / 管理关键字继续拦截。文本文件、Parquet 与 Access 始终是只读快照。 |
| **工作区与凭据** | 本地数据源必须解析到当前对话工作区内，拒绝越界符号链接。上传写入 `.kungfu-studio/uploads/`，自动生成的导出写入 `.kungfu-studio/exports/`。数据库密码只驻 Host 内存，绝不出现在 `studio.json`、RPC 返回值、工具结果或日志中；Host 重启后需重新输入。插件不保存模型 API Key。 |
| **AI 与审核边界** | 两处专用 Agent 工作流和右键引用都走普通 DSH 对话，沿用现有模型、工具与权限策略；没有隐藏模型调用。Agent 不能直接执行写入；SQL 修改只有在接受对应修改单元后才会写回。 |
| **隔离与持久化** | 演示状态与演示知识库只存在按会话隔离的内存中，真实保存路径会拒绝演示数据。每个真实工作区有独立的 `.kungfu-studio/knowledge.sqlite`。保存按工作区串行、原子替换、保留备份并检测 revision 冲突；损坏状态会被保留。知识文件必须位于工作区内。 |
| **RPC、网页摄取与导出** | 只使用 DSH 的 owner-only 连接 RPC，不暴露额外的 localhost HTTP API。网页知识添加只在 Host 侧执行，只允许公开 `http(s)`；DNS 与每次重定向都会检查回环、私网、链路本地与保留地址，限制 15 秒超时、3 次重定向与 5 MB 响应，且不执行页面脚本。PDF、Word、HTML、Markdown 与 JSON 导出全部在浏览器本地生成，不向第三方上传报告内容；PDF 使用浏览器渲染与 jsPDF，Word 使用本地 `docx` 构建，不打开打印对话框。 |

插件不添加遥测。以上是安全设计，不是合规认证；请按自己的数据治理要求评估。已验证与未验证的范围见[已知边界](#limits)。

---

<a id="architecture"></a>
## 架构

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/" title="打开交互式架构探索">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/architecture.zh.png" alt="架构图：DSH 对话与 Agent 调用 15 个插件内工具；React UI 与 Host StudioService 共用同一个工作区；Host 对工作区文件、数据库、知识库与现有 DSH 会话执行受控 I/O。" width="100%"  />
  </a>
</p>

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/"><b>▶ 打开交互式架构探索 →</b></a><br/>
  <sub>在交互页面中点击任意模块，查看它的职责、数据流与护栏。上方为静态预览图。</sub>
</p>

运行在 **DSH Host 内的纯 Node 引擎**。React UI 与 15 个 Agent 工具在同一个 `StudioService` 相遇。没有 Python sidecar、第二套模型客户端，也没有额外的本地 HTTP 服务：owner-only RPC 复用 DSH 的连接，`ctx.tools` / `ctx.effect` 管理工具生命周期。UI 由 `src/client/` 经 esbuild 构建为 `client.js`，再由 DSH 客户端模块加载器载入。报告导出是纯客户端能力：PDF 通过浏览器渲染 + 分页切片生成，Word 由同一报告模型与内嵌图表图片构建。

<details>
<summary><b>项目结构</b></summary>

```text
dsh-data-studio/
├── index.js                     # Host 入口：owner-only RPC 与 Agent 工具注册
├── src/
│   ├── client/                  # React UI、八个工作区、CodeMirror SQL、i18n、样式
│   │   ├── report/              # 报告纸张组件、自带样式与 Word 构建器
│   │   ├── dashboard.css        # 仪表板拖拽、缩放与联动筛选样式
│   │   └── report-export.js     # HTML / PDF / Word / Markdown / JSON 导出
│   ├── host/                    # StudioService、工具、数据源路由、知识库、自动化、快照
│   └── shared/                  # SQL 守卫/diff/补全、图表、分析、布局、报告模型、调度
├── vendor/                      # KWF SVG 图表引擎
├── assets/demo/                 # 中英文保险演示数据库、知识、筛选配置与状态
├── scripts/build-client.mjs     # esbuild 打包 -> client.js
├── scripts/sync-badges.mjs      # 刷新仓库内的 SVG 徽章
├── scripts/check-readme.mjs     # README 图片/徽章巡检与 GFM 渲染检查
├── test/                        # 210 项 Node 测试
├── docs/                        # README 媒体、本地徽章、DETAIL.md、首版功能参考
└── .github/workflows/ci.yml     # Node 24：npm ci + npm run check + README 巡检
```

</details>

更完整的中文技术说明（含验证记录与实现细节）见 [`docs/DETAIL.md`](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/DETAIL.md)。首版（v0.1.0）的归档功能说明保留在 [`docs/REFERENCE.en.md`](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/REFERENCE.en.md)（仅作历史参考；部分工作流已在后续版本更新，以本 README 为准）。

---

<a id="quality"></a>
## 可验证的质量

[![CI](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml)

```powershell
npm ci
npm run check        # 重新构建 client.js 并运行全部测试（210 项）
npm run readme:check # 巡检 README 全部图片/徽章并做 GitHub GFM 渲染检查
```

测试覆盖 SQL 守卫与写入意图边界、密钥处理、工作区隔离、快照生成、导入器、连接器错误路径、知识检索与引用、SQL diff / 审阅、图表选项与瀑布图 Y 轴、筛选 / 格式化、补全、仪表板布局与拖拽、演示联动筛选、报告主题 / 导出、i18n 与入口精简，以及导览的定位计算、步骤覆盖与存储降级。CI 使用 Node 24，执行 `npm ci` 与 `npm run check`；另有 `readme` 任务在每次 push 与 pull request 时运行 `npm run readme:check`。

README 徽章是仓库内的 SVG（`docs/assets/badges/`），通过绝对 `raw.githubusercontent.com` 地址引用，因此在 GitHub 与 npmjs.com 都能正常显示（用 `npm run badges` 刷新，`npm run badges:check` 检测过期，定时运行的 `README badges` 工作流每天自动更新）。可启用 `.githooks/pre-push` 在推送前本地运行同一套巡检（`git config core.hooksPath .githooks`）。

当前 **0.3.x** 系列 **210 / 210** 项测试通过。外部数据库服务器的实时集成测试仍不在此套件内，详见下一节。

---

<a id="limits"></a>
## 已知边界

- **外部数据库尚未做实时集成测试。** PostgreSQL、MySQL/MariaDB、SQL Server、Oracle、Trino 驱动已通过 fake-driver 与关闭端口测试；在依赖它们之前，请用自己的实例验证认证、方言、超时与取消行为。外部数据库的可写模式也取决于驱动行为与账号自身写权限。
- **并非所有数据源都可写。** CSV、TSV、TXT、JSON、XLSX、Parquet 与 Access 是导入型只读快照，不会写回原文件。Access 仅支持本地 `.mdb` / `.accdb`，不包含 ODBC 链接表、加密文件或 Access 查询 / 窗体 / VBA。
- **Host 线程物化。** SQLite / Access / Parquet 物化与同步 `node:sqlite` 调用运行在 Host 线程；非常大的导入会暂时阻塞 Host。把这条路径移到 Worker 是后续的性能加固项。
- **自动化在 DSH Host 存活期间运行。** 工作区需在当前 Host 进程内至少加载过一次，调度器才会看到它。到期但错过的运行会在下一次检查时补跑一次；自动化不会静默执行 AI 创建类步骤。
- **仪表板排版采用网格布局模式。** 自由拖拽与边缘 / 圆角缩放只在「布局」模式下启用，避免预览时误触；移动采用锚定推挤（不会自动吸回顶部），需要收紧留白时使用「自动排列」。演示筛选在已缓存查询结果上做客户端联动（仪表板查询上限 2,000 行）；自定义仪表板需在 `filters` 中声明字段，且底层查询需返回这些维度。它不是跨数据源的语义层或 DAX 引擎，也不是 Power BI / Tableau 的直接替代品。
- **报告主题与导出为本地客户端实现。** 四套视觉模板通过原生 HTML/CSS 渲染；PDF 由浏览器光栅化后按 DOM 块边界分页，文字不可选择、文件可能较大，并使用本地系统字体；Word 文档通过 `docx` 构建，图表以 PNG 内嵌，复杂排版与主题背景的呈现受 Word 版本和本机字体影响。HTML、PDF 与 Word 会包含当前主题、图表与引用；Markdown 保留正文、引用和图表清单；JSON 是结构化数据包。本版本已通过测试校验 DOCX 包结构、内嵌图表 PNG、引用标记与页脚，但未在 Word / WPS 中逐页视觉验收。导出不会上传报告内容，也不会打开打印对话框。
- **知识检索是 Agentic 词法检索，不是向量检索。** 搜索使用本地 BM25 风格评分（中文 bigram + 英文 token），并由 Agent 通过工具调用规划多轮查询；关键词不匹配时可能漏召回。扫描版 PDF 无文本层时不会自动 OCR；不支持旧 `.doc`、加密 PDF、需登录或依赖 JavaScript 渲染的网页。引用备注是检索时快照，不替代对最新正式制度或监管文件的核对。

---

<a id="faq"></a>
## 常见问题

<details>
<summary><b>需要再申请一个 DeepSeek API Key 或模型账号吗？</b></summary>

不需要。两处专用 Agent 工作流和右键引用都沿用你现有的 DSH 会话、模型与权限策略，插件不保存模型 API Key。浏览内置演示、切换筛选或导出报告都不需要调用 AI。
</details>

<details>
<summary><b>为什么找不到「问 AI」按钮了？</b></summary>

界面不再堆叠通用 AI 按钮。现在直接**右键**控件、图表、表格单元格、查询结果、SQL 选区或报告章节，选择「引用给 DSH Agent」即可带着精确上下文在原生对话中继续提问；右键菜单里也有「交给 DSH Agent 处理」并预填可编辑指令。只有仪表板的「DSH 优化布局」和分析的「DSH 生成与排版」是两处专用的一键 Agent 工作流。
</details>

<details>
<summary><b>Agent 能直接修改我的数据吗？</b></summary>

Agent 没有直接写数据的工具。它可以读取上下文、查询、按你的指示创建或修改分析资产，并提出 SQL 修改建议；建议会保持待审，直到你在 SQL 编辑器内接受修改行或修改块。DML 只有在把 SQLite 或实时数据库数据源明确切换为「可修改数据」后才可用。
</details>

<details>
<summary><b>文件保存在哪里？报告导出会写回工作区吗？</b></summary>

真实工作区把 `studio.json`、上传、`knowledge.sqlite` 与自动生成的导出放在当前对话工作区的 `.kungfu-studio/` 下；筛选后的个人快照位于 `.kungfu-studio/personal-data/`。演示数据只存在于 Host 内存，不会写入真实工作区。HTML、PDF、Word、Markdown 与 JSON 报告由浏览器直接下载，不写入工作区。
</details>

<details>
<summary><b>会覆盖我已有的武鲸 Data Studio 工作区吗？</b></summary>

不会。插件直接打开同一份 `.kungfu-studio/studio.json`，并保留未知字段；新增的筛选配置、组件布局与报告主题也是兼容字段。它是武鲸 0.7.0 的衍生作品，原 LICENSE 与 NOTICE 随插件附带。
</details>

<details>
<summary><b>为什么 CSV 或 Parquet 不能开启写入？</b></summary>

文本文件、Parquet 与 Access 是物化后的分析快照，始终只读。要持久化修改，请使用 SQLite 数据库或实时数据源，明确切换为「可修改数据」，再通过受守卫的 SQL 编辑器操作；外部数据库账号还需具备相应写权限。
</details>

---

<a id="contributing"></a>
## 参与贡献与许可

1. Fork 仓库并创建主题分支（`feat/…`、`fix/…`、`docs/…`）。
2. 请勿把密钥、个人信息或真实客户数据放入 issue、日志或截图。
3. 运行 `npm run check`，行为变更请补充测试。
4. 提交 Pull Request，说明动机、用户可见的变化与做过的验证。

以 **Apache License 2.0** 许可发布。dsh-data-studio 衍生自 **武鲸（Kung Fu Whale）0.7.0**（Apache-2.0，© 2026 Zhiheng Deng），详见 [LICENSE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE) 与 [NOTICE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/NOTICE)。DeepSeek Harness 及相关标识归其各自权利人所有。

<p align="center"><sub>为 DeepSeek Harness 而建 · 本地优先 · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md">更新日志</a> · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README.md">English</a></sub></p>

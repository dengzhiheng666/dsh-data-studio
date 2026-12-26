<div align="center">

<a href="docs/assets/readme/hero.zh.jpg" title="查看原图">
  <img src="docs/assets/readme/hero.zh.jpg" alt="dsh-data-studio — 把数据，聊成答案。DeepSeek Harness 原生数据工作室" width="100%"  />
</a>
# dsh-data-studio

**把数据，聊成答案。** 停靠在 DeepSeek Harness 对话旁边的原生分析工作区：SQL、透视表、20 种图表、仪表板、带引用的分析报告、知识库与自动化，都在同一处。原生 Agent 通过 15 个插件工具，与你共用同一个工作区。

<a href="https://www.npmjs.com/package/dsh-data-studio"><img src="https://img.shields.io/npm/v/dsh-data-studio?color=CB3837&amp;logo=npm&amp;logoColor=white" alt="npm version"></a>
<a href="#quality"><img src="https://img.shields.io/badge/tests-159%20passing-16A34A" alt="159 项测试通过"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-2563EB" alt="Apache 2.0 许可证"></a>
<a href="#quick-start"><img src="https://img.shields.io/badge/DeepSeek%20Harness-0.3.x-0F766E" alt="DSH 0.3.x"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/stargazers"><img src="https://img.shields.io/github/stars/dengzhiheng666/dsh-data-studio?style=flat&amp;color=0F766E" alt="GitHub stars"></a>
<a href="https://dengzhiheng666.github.io/dsh-data-studio/"><img src="https://img.shields.io/badge/architecture-explorer-0F766E" alt="交互式架构探索"></a>

<p>
  <a href="#demo">演示</a>&nbsp;·&nbsp;
  <a href="#quick-start">快速开始</a>&nbsp;·&nbsp;
  <a href="#gallery">界面一览</a>&nbsp;·&nbsp;
  <a href="#workspaces">工作区</a>&nbsp;·&nbsp;
  <a href="#agent">Agent 协作</a>&nbsp;·&nbsp;
  <a href="#security">安全</a>&nbsp;·&nbsp;
  <a href="#architecture">架构</a>&nbsp;·&nbsp;
  <a href="CHANGELOG.md">更新日志</a>&nbsp;·&nbsp;
  <a href="README.md">English</a>
</p>

<sub><b>v0.1.4</b> · 内置导览与双语文档更新 · 8 个工作区 · 15 个原生 Agent 工具 · 内置中英文保险演示 · 已在 DSH 0.3.0-rc.5（Windows Desktop）验证</sub>

</div>

---

<a id="overview"></a>
## 为什么是 dsh-data-studio？

> 多数分析工具让你离开对话去查数；dsh-data-studio 把工作台放到对话旁边——沿用同一个 DSH 模型、权限与会话。

| 核心价值 | 对你意味着什么 |
| --- | --- |
| **原生融入 DSH** | 停靠右侧栏、可切换到原生全屏，与原生对话共用同一个 Host 工作区。无需 Python sidecar、第二套模型客户端，也不需要插件 API Key。 |
| **完整分析闭环** | 数据 → SQL → 透视表 → 图表 → 仪表板 → 分析 → 知识库 → 自动化。从探索、汇报到自动化，始终在一条链路上。 |
| **Host 级护栏** | 默认只读 SQL，按数据源显式开启写入，路径限制在工作区内，数据库密码仅驻内存，Agent 的 SQL 修改须逐项确认，不做隐藏模型调用。 |
| **可验证的证据** | 159 项自动化测试、确定性的中英文保险演示、本 README 中的真实界面截图，以及作为纯 Node 插件在 DSH 中运行的实现。 |

**一眼看懂：** 8 个工作区 · 15 个 `data_studio_*` Agent 工具 · 20 种图表 · 14 步内置交互导览 · 工作区文件、SQLite/Access 与 5 种实时数据库 · 内置中英文保险演示。

---

<a id="demo"></a>
## 演示

<div align="center">

<a href="docs/assets/readme/demo.zh.mp4" title="观看 dsh-data-studio 完整产品导览">
  <a href="docs/assets/readme/demo.zh.gif" title="查看原图">
    <img src="docs/assets/readme/demo.zh.gif" alt="dsh-data-studio 产品导览：依次浏览仪表板、SQL、关系图、透视表、图表、分析、知识库、自动化，以及原生 Agent 协作流程" width="880"  />
  </a>
</a>

<sub>▶ <a href="docs/assets/readme/demo.zh.mp4"><b>观看完整高清导览（MP4，约 55 秒）</b></a> · 画面来自内置保险演示工作区的真实界面。</sub>

</div>

### 30 秒上手

1. 在任意会话顶部点击 **数据工作室**，或从右侧栏引导卡打开，再点 **演示**。浏览演示不需要 API Key；AI 功能使用你现有的 DSH 模型与权限。
2. 从 **仪表板** 开始，若导览自动打开就跟着走一遍；再从左到右浏览各工作区，打开 **数据 → 关系图** 查看 4 个相互关联的 SQLite 库、12 张表和 19 条关联。
3. 点击 **退出演示** 回到真实工作区。演示中的修改只保存在 Host 内存，不会覆盖真实文件。

演示工作区提供中英文两套内容：4 个 SQLite 库、12 张表、8 条已保存查询、3 张透视表、6 张图表、12 个控件的仪表板、一篇含 3 张实时图表与 5 条引用备注的 6 章节报告、每语言 8 篇知识文档，以及 1 个 6 步月度运行手册。

### 想先被带着走一遍？试试内置导览

**14 步交互式导览**会用内置演示带你走遍全部 8 个工作区：自动切换视图、高亮当前区域，并在结束后回到你原来的工作区。空白工作区首次打开时会自动开始（会先避开 DSH 的其他弹窗），之后随时可在顶部点 **导览** 重播。可用 **下一步 / 上一步**、进度圆点或 `←` / `→` 操作，按 `Esc` 关闭；勾选 **下次不再自动显示此导览** 可停止自动启动。导览期间不会修改你的真实数据。

<p align="center">
  <a href="docs/assets/readme/tour.zh.jpg" title="查看原图">
    <img src="docs/assets/readme/tour.zh.jpg" alt="14 步交互式导览：高亮仪表板工作区，带步骤导航、进度圆点与不再自动显示选项" width="100%"  />
  </a>
</p>

---

<a id="quick-start"></a>
## 快速开始

**环境要求：** DeepSeek Harness `^0.3.0-rc.5`。已在 DSH **0.3.0-rc.5** 的 Windows Desktop 上验证。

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

<a id="gallery"></a>
## 界面一览

以下均来自中英文保险演示工作区的真实截图。**点击任意图片可查看原图。**

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/dashboard.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/dashboard.zh.jpg" alt="数据工作室仪表板：KPI 卡片、目标达成缺口瀑布图、月度保费趋势与产品保费结构环形图" width="100%"  />
      </a>
      <br/><sub><b>仪表板</b> — KPI、瀑布图、趋势与结构，由实时查询驱动。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/sql.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/sql.zh.jpg" alt="SQL 编辑器：语法高亮、已保存查询、只读状态与查询结果表" width="100%"  />
      </a>
      <br/><sub><b>SQL</b> — 结构感知补全、只读状态、保存查询与结果工具。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/relations.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/relations.zh.jpg" alt="跨 4 个 SQLite 演示库的交互式关系图：12 张表与 19 条关联" width="100%"  />
      </a>
      <br/><sub><b>关系图</b> — 4 个库、12 张表与 19 条关联，可交互探索。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/pivot.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/pivot.zh.jpg" alt="带字段面板、热力着色、行合计与列合计的透视表" width="100%"  />
      </a>
      <br/><sub><b>透视表</b> — 拖拽字段、热力图、合计与数字格式。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/charts.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/charts.zh.jpg" alt="按产品划分的保费结构环形图，带图表选择器与按类型驱动的设置检查器" width="100%"  />
      </a>
      <br/><sub><b>图表</b> — 20 种图表与类型感知检查器；支持 SVG / PNG 导出。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/analysis.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/analysis.zh.jpg" alt="分析报告：顶部 3 张实时图表、可编辑章节与右侧报告大纲" width="100%"  />
      </a>
      <br/><sub><b>分析</b> — 报告实时图表、可编辑章节与编号引用。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/knowledge.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/knowledge.zh.jpg" alt="知识库工作区：文档查看器、片段引用与文档列表" width="100%"  />
      </a>
      <br/><sub><b>知识库</b> — 按工作区隔离的文档、排序摘录与引用快照。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="docs/assets/readme/automation.zh.jpg" title="查看原图">
        <img src="docs/assets/readme/automation.zh.jpg" alt="自动化运行手册：月度计划，以及刷新、导出与日志等确定性步骤" width="100%"  />
      </a>
      <br/><sub><b>自动化</b> — 手动或定时刷新 / 导出 / 日志运行手册，保留运行历史。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <a href="docs/assets/readme/data.zh.jpg" title="查看原图">
    <img src="docs/assets/readme/data.zh.jpg" alt="数据浏览：保险销售数据表、列元数据与数据源管理器" width="100%"  />
  </a>
  <br/><sub><b>数据浏览（数据 → 浏览）</b> — 对任意表筛选、搜索、排序与分页；可保存筛选后的只读快照，或生成对应 SQL。</sub>
</p>

---

<a id="workspaces"></a>
## 八个工作区，一条分析链路

| 工作区 | 它能做什么 | 进阶能力 |
| --- | --- | --- |
| **数据** | 浏览、筛选并理解每个数据源。 | Excel 风格的按列筛选、搜索、服务端分页与排序、列元数据、资源管理器操作、CSV 导出。筛选后的表可保存为个人只读 SQLite 快照，并自动配好读取 Query。**关系图**呈现声明、推断、共享键与连接表关联，带基数、置信度、搜索、拖拽、缩放与检查器。 |
| **SQL** | 更有把握地编写、运行与审阅查询。 | CodeMirror 6 编辑器、上下文感知补全、方言与权限诊断、执行选区或整条语句（`Ctrl/⌘+Enter`）、保存查询与历史。结果可筛选、排序、导出，并可生成新的已保存查询或只读快照。**AI 洞察**与 SQL、结果、单元格和页面元素引用把编辑器接入 DSH 对话。 |
| **透视表** | 不写公式也能自由切片。 | 拖拽字段到行、列、值与筛选区（最多 4 个行字段、3 个列字段）；`sum`、`avg`、`count`、`min`、`max`、`countDistinct`；独立开关行 / 列 / 总计；粘性表头；热力色调色板、强度与图例；数字格式、排序与 CSV 导出。 |
| **图表** | 把查询或透视结果变成一张图。 | 20 种图表，可由关联透视表或独立查询驱动。类型感知检查器只显示当前图表真正适用的设置：标题、数字格式、标签、图例、坐标轴 / 网格、分类排序、Top N +「其他」、堆积、参考线、趋势线与 R²，以及图表专属选项；支持 SVG / PNG 导出。 |
| **仪表板** | 组合 KPI、图表、透视表与备注。 | 响应式网格（默认 12 列），支持 KPI、图表、透视表与 Markdown 控件。布局模式提供移动 / 尺寸控件、自动排列、逐控件设置与实时数据加载。 |
| **分析** | 写出结构化、有依据的报告。 | 顶部报告图表、大纲、目标与模板、每节要点、Markdown 编辑 / 预览、Markdown 与 HTML 导出。编号引用链接到已保存的来源备注，包含命中摘录、章节标题、检索词与片段 ID。 |
| **知识库** | 保存分析背后的上下文。 | 按工作区隔离的 SQLite 索引。可粘贴文本，上传 TXT、Markdown、HTML、PDF、DOCX，或抓取公开静态网页。本地混合词法排序（中文 bigram + 英文 token）、片段查看器、标签与可追溯的检索结果。 |
| **自动化** | 在 DSH 打开期间自动处理重复工作。 | 手动、间隔、每天、每周或每月运行手册。确定性步骤可刷新查询、透视表或图表；导出查询 CSV、分析 Markdown 或仪表板 JSON；写入通知日志。支持启用 / 停用与运行历史。 |

### 数据源

- **工作区文件：** CSV、TSV、TXT（自动探测或指定分隔符 / 固定宽度）、JSON、JSONL、XLSX / XLSM（第一张表）、Parquet 与 SQLite。
- **本地数据库：** SQLite 文件与 Access `.mdb` / `.accdb` 文件（Access 通过本地只读缓存物化后查询）。
- **实时数据库：** PostgreSQL、MySQL/MariaDB、SQL Server、Oracle 与 Trino，使用各自的 Node 驱动。
- **已有 KFW 工作区：** 直接读写 `.kungfu-studio/studio.json`，并保留插件不认识的字段。

---

<a id="agent"></a>
## 与原生 Agent 协作

dsh-data-studio 为双向协作而设计，而不只是一个单向的「问 AI」按钮。

- **页面 → 对话。** 选中 SQL、引用结果快照、右键单元格，或引用任意页面元素。插件通过 DSH 原生输入框插入引用，**不会自动发送**。
- **对话 → 工作区。** Agent 调用 15 个插件内 `data_studio_*` 工具操作同一个 Host 工作区。页面通过 revision 实时刷新，Agent 创建或修改的资产会立即出现。
- **SQL 修改有人工审核。** 修改建议以 pending 保存，并在 SQL 编辑器内呈现为红 / 绿块。你可以逐行或逐块接受、拒绝；只有接受的行才写回，拒绝的行恢复原文。Agent 没有直接写数据的工具。
- **同一个模型、权限与会话日志。** AI 按钮通过 DSH 发送普通消息。没有隐藏模型调用、没有插件保存的模型 Key，也不在 `data_studio_*` 之外注册工具名。

| 页面引用 | 行内标记 | Agent 工具 | 它补齐的上下文 |
| --- | --- | --- | --- |
| SQL 选区 | `sqlref_…` | `data_studio_sql_reference` | 选中 SQL 与行号范围、当前整条查询与原始快照、schema、近期运行与待审建议。 |
| 查询结果 | `resref_…` | `data_studio_result_reference` | 快照元数据、列统计、有界分页行、已执行 SQL、历史、schema 与待审建议。 |
| 数据单元格 | `cellref_…` | `data_studio_cell_reference` | 完整行、行身份 / 键策略、写入就绪状态、数据源 schema、相关查询与操作指引。 |
| 任意页面元素 | `elref_…` | `data_studio_element_reference` | 元素上下文、最新匹配资产、当前工作区上下文、精简资产清单与操作指引。 |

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
| **AI 与审核边界** | 所有 AI 起草都通过普通 DSH 对话，沿用现有模型、工具与权限策略；没有隐藏模型调用。Agent 不能直接执行写入；SQL 修改只有在你接受对应修改单元后才会写回。 |
| **隔离与持久化** | 演示状态与演示知识库只存在按会话隔离的内存中，真实保存路径会拒绝演示数据。每个真实工作区有独立的 `.kungfu-studio/knowledge.sqlite`。保存按工作区串行、原子替换、保留备份并检测 revision 冲突；损坏状态会被留存。知识文件必须位于工作区内。 |
| **RPC 与网页摄取** | 只使用 DSH 的 owner-only 连接 RPC，不暴露额外的 localhost HTTP API。网页知识添加只在 Host 侧执行，只允许公开 `http(s)`；DNS 与每次重定向都会检查回环、私网、链路本地与保留地址，并限制 15 秒超时、3 次重定向与 5 MB 响应；不执行页面脚本。PDF、DOCX、HTML 解析器按需加载。 |

插件不添加遥测。以上是安全设计，不是合规认证；请按自己的数据治理要求评估。已验证与未验证的范围见[已知边界](#limits)。

---

<a id="architecture"></a>
## 架构

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/" title="打开交互式架构探索">
    <img src="docs/assets/readme/architecture.zh.png" alt="架构图：DSH 对话与 Agent 调用 15 个插件内工具；React UI 与 Host StudioService 共用同一个工作区；Host 对工作区文件、数据库、知识库与现有 DSH 会话执行受控 I/O。" width="100%"  />
  </a>
</p>

<p align="center">
  <a href="https://dengzhiheng666.github.io/dsh-data-studio/"><b>▶ 打开交互式架构探索 →</b></a><br/>
  <sub>在交互页面中点击任意模块，查看它的职责、数据流与护栏。上方为静态预览图。</sub>
</p>

运行在 **DSH Host 内的纯 Node 引擎**。React UI 与 15 个 Agent 工具在同一个 `StudioService` 相遇。没有 Python sidecar、第二套模型客户端，也没有额外的本地 HTTP 服务：owner-only RPC 复用 DSH 的连接，`ctx.tools` / `ctx.effect` 管理工具生命周期。UI 由 `src/client/` 经 esbuild 构建为 `client.js`，再由 DSH 客户端模块加载。

<details>
<summary><b>项目结构</b></summary>

```text
dsh-data-studio/
├── index.js                   # Host 入口：owner-only RPC 与 Agent 工具注册
├── src/
│   ├── client/                # React UI、八个工作区、CodeMirror SQL、i18n、样式
│   ├── host/                  # StudioService、工具、数据源路由、知识库、自动化、快照
│   └── shared/                # SQL 守卫 / diff / 补全、图表、分析、布局、调度
├── vendor/                    # KWF SVG 图表引擎
├── assets/demo/               # 中英文保险演示数据库、知识与状态
├── scripts/build-client.mjs   # esbuild 打包 -> client.js
├── test/                      # 159 项 Node 测试
├── docs/                      # README 媒体、DETAIL.md、旧版功能参考
└── .github/workflows/ci.yml   # Node 24：npm ci + npm run check
```

</details>

更完整的中文技术说明（含验证记录与实现细节）见 [`docs/DETAIL.md`](docs/DETAIL.md)。首版的完整功能说明保留在 [`docs/REFERENCE.en.md`](docs/REFERENCE.en.md)。

---

<a id="quality"></a>
## 可验证的质量

[![CI](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml)

```powershell
npm ci
npm run check   # 重新构建 client.js 并运行全部测试（159 项）
```

测试覆盖 SQL 守卫与写入意图边界、密钥处理、工作区隔离、快照生成、导入器、连接器错误路径、知识检索与引用、SQL diff / 审阅、图表选项、筛选 / 格式化、补全与布局辅助函数，以及导览的定位计算、步骤覆盖与存储降级。CI 使用 Node 24，执行 `npm ci` 与 `npm run check`。

当前 0.1.x 系列 **159 / 159** 项测试通过。外部数据库服务器未参与实时集成测试，详见下一节。

---

<a id="limits"></a>
## 已知边界

- **0.1.x 尚未对真实外部数据库做实时集成测试。** PostgreSQL、MySQL/MariaDB、SQL Server、Oracle、Trino 驱动已通过 fake-driver 与关闭端口测试；在依赖它们之前，请用自己的实例验证认证、方言、超时与取消行为。外部数据库的可写模式也取决于驱动行为与账号自身的写权限。
- **并非所有数据源都可写。** CSV、TSV、TXT、JSON、XLSX、Parquet 与 Access 是导入型只读快照，不会写回原文件。Access 仅支持本地 `.mdb` / `.accdb`，不包含 ODBC 链接表、加密文件或 Access 查询 / 窗体 / VBA。
- **Host 线程物化。** SQLite / Access / Parquet 物化与同步 `node:sqlite` 调用运行在 Host 线程；非常大的导入会暂时阻塞 Host。把这条路径移到 Worker 是后续的性能加固项。
- **自动化在 DSH Host 存活期间运行。** 工作区需要在当前 Host 进程内至少加载过一次，调度器才会看到它。到期但错过的运行会在下次检查时补跑一次；自动化不会静默执行 AI 创建类步骤。
- **仪表板使用控件布局，不是自由指针拖拽。** 布局模式提供移动、调整尺寸、复制、删除控件，以及自动排列和逐控件设置。跨图筛选、类 DAX 语义层与网关调度尚未实现，因此它不是 Power BI / Tableau 的直接替代品。
- **报告导出包含正文，不含图表快照。** 报告图表在 Data Studio 中实时、可交互；Markdown / HTML 导出覆盖报告正文与引用备注。图表引擎的部分内置文案仍为英文。
- **知识检索是 Agentic 词法检索，不是向量检索。** 搜索使用本地 BM25 风格评分（中文 bigram + 英文 token），并由 Agent 通过工具调用规划多轮查询；关键词不匹配时可能漏召回。扫描版 PDF 需要先 OCR；不支持旧 `.doc`、加密 PDF、需登录或依赖 JavaScript 渲染的网页。引用备注是可追溯的快照，重要结论仍应核对最新正式来源。

---

<a id="faq"></a>
## 常见问题

<details>
<summary><b>需要再申请一个 DeepSeek API Key 或模型账号吗？</b></summary>

不需要。AI 功能沿用现有 DSH 会话、模型与权限策略，插件不保存模型 API Key。浏览内置演示无需调用 AI。
</details>

<details>
<summary><b>Agent 能直接修改我的数据吗？</b></summary>

Agent 没有直接写数据的工具。它可以按你的指示读取上下文、查询、创建或修改分析资产，并提出 SQL 修改建议。建议会保持待审状态，直到你在 SQL 编辑器中接受修改行或修改块。修改行的 DML 只有在你把 SQLite 或实时数据库数据源明确切换为 **可修改数据** 后才可用。
</details>

<details>
<summary><b>文件保存在哪里？</b></summary>

真实工作区把 `studio.json`、上传、`knowledge.sqlite` 与生成的导出放在当前对话工作区的 `.kungfu-studio/` 下。演示数据仅保存在 Host 内存中，不会写入真实工作区文件。筛选后的表保存为个人只读快照时，真实工作区会在 `.kungfu-studio/personal-data/` 下生成独立 SQLite 文件。
</details>

<details>
<summary><b>会覆盖我已有的武鲸 Data Studio 工作区吗？</b></summary>

不会。插件直接打开同一份 `.kungfu-studio/studio.json`，并保留未知字段。它是武鲸 0.7.0 的衍生作品，原 LICENSE 与 NOTICE 随插件附带。
</details>

<details>
<summary><b>为什么 CSV 或 Parquet 不能开启写入？</b></summary>

文本文件、Parquet 与 Access 是物化后的分析快照，始终只读。要持久化修改，请使用 SQLite 数据库或实时数据库，明确切换为 **可修改数据**，再通过受守卫的 SQL 编辑器操作。外部数据库账号还需要具备相应的写权限。
</details>

---

<a id="contributing"></a>
## 参与贡献与许可

1. Fork 仓库并创建主题分支（`feat/…`、`fix/…`、`docs/…`）。
2. 请勿把密钥、个人信息或真实客户数据放入 issue、日志或截图。
3. 运行 `npm run check`，行为变更请补充测试。
4. 提交 Pull Request，说明动机、用户可见的变化与你做过的验证。

以 **Apache License 2.0** 许可发布。dsh-data-studio 衍生自 **武鲸（Kung Fu Whale）0.7.0**（Apache-2.0，© 2026 Zhiheng Deng），详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。DeepSeek Harness 及相关标识归其各自权利人所有。

<p align="center"><sub>为 DeepSeek Harness 而建 · 本地优先 · <a href="CHANGELOG.md">更新日志</a> · <a href="README.md">English</a></sub></p>

<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.zh.jpg" title="查看原图">
  <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/hero.zh.jpg" alt="dsh-data-studio — DeepSeek Harness 原生数据工作室" width="100%"  />
</a>

# dsh-data-studio

### 一个 SQL 编辑器，连上你的所有数据库。答案，就在对话旁边。

**DeepSeek Harness 的原生数据工作室。** 连接 **Oracle、DuckDB、PostgreSQL、MySQL/MariaDB、SQL Server、Trino、SQLite、Access、Parquet 与 CSV/Excel/JSON 文件**；用带 schema 感知补全的 SQL 编辑器写查询，默认只读、逐项审阅 AI 修改，再把结果做成透视表、20 种图表、仪表板、可导出报告，并用带引用的知识库沉淀依据——全程不离开对话。

<a href="https://www.npmjs.com/package/dsh-data-studio"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/npm.svg" alt="npm 版本"></a>
<a href="#quality"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/tests.svg" alt="218 项测试通过"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/license.svg" alt="Apache 2.0 许可证"></a>
<a href="#quality"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/dsh.svg" alt="DSH 0.4.x"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/stargazers"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/stars.svg" alt="GitHub stars"></a>
<a href="https://dengzhiheng666.github.io/dsh-data-studio/"><img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/badges/architecture.svg" alt="交互式架构探索"></a>
<a href="https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml"><img src="https://github.com/dengzhiheng666/dsh-data-studio/actions/workflows/ci.yml/badge.svg" alt="CI 状态"></a>

<p>
  <a href="#sql">SQL 编辑器</a>&nbsp;·&nbsp;
  <a href="#connections">数据库连接</a>&nbsp;·&nbsp;
  <a href="#try-it">快速开始</a>&nbsp;·&nbsp;
  <a href="#analytics">分析能力</a>&nbsp;·&nbsp;
  <a href="#agent">Agent 协作</a>&nbsp;·&nbsp;
  <a href="#security">安全</a>&nbsp;·&nbsp;
  <a href="#quality">开发与质量</a>&nbsp;·&nbsp;
  <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README.md">English</a>
</p>

<sub><b>8 个工作区</b> · <b>15 个 Agent 工具</b> · <b>20 种图表</b> · <b>10 种数据源</b> · 运行在 DSH Host 内：无需 Python sidecar，也无需第二个 API Key</sub>

</div>

---

<a id="sql"></a>
## 先把 SQL 写好

- **schema 感知补全**：表、列、别名与 JOIN 引用；按方言高亮 Oracle SQL、DuckDB/PostgreSQL、T-SQL、MySQL、Trino 与 SQLite。
- **执行选区或整条语句**：`Ctrl/⌘+Enter`；保存查询、查看历史、实时 SQL lint、只读/可写状态，以及可筛选、排序、分页、导出 CSV 的结果网格。
- **AI 提建议，你拍板。** Agent 的 SQL 修改以红/绿块直接显示在 CodeMirror 编辑器中；逐行或逐块接受、拒绝，未批准前已保存的查询保持不变。
- **一键把精确上下文带进对话。** 选中 SQL 按 `Ctrl+Shift+I`，或右键结果、单元格、图表与控件，把引用插入 DSH 输入框，不会自动发送。

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.zh.jpg" title="查看原图">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/sql.zh.jpg" alt="SQL 编辑器：schema 感知补全、只读状态、已保存查询与可筛选的结果表" width="100%"  />
  </a>
  <br/><sub><b>SQL 工作区</b> — 补全、方言与权限诊断、结果网格和右键引用集中在一个编辑器里。</sub>
</p>

<a id="connections"></a>
## 数据库连接，一个不少

选类型、测试连接、保存即用。本地文件必须位于当前对话工作区内；远程数据库密码只保存在 Host 内存里。

| 数据源 | 你能得到什么 |
| --- | --- |
| **Oracle** | 服务名或完整连接串（DSN），默认端口 1521；表 / 视图 / 列的内省，含主键、唯一键与外键元数据。默认只读，可显式开启受守卫的写模式。 |
| **DuckDB** | 用原生 Node 驱动直连本地 `.duckdb` / `.ddb` 文件；默认只读，可显式开启受守卫的写模式，实例级关闭外部文件与网络访问。 |
| **PostgreSQL · MySQL/MariaDB · SQL Server · Trino** | 主机 / 端口、数据库或 catalog/schema、TLS/SSL，SQL Server 加密与证书选项、Trino HTTP(S) 与 Basic Auth，以及返回行数上限和超时。 |
| **SQLite · Access** | SQLite 文件默认只读、可显式切换写模式；Access `.mdb` / `.accdb` 通过本地只读缓存查询。 |
| **CSV · TSV · TXT · JSON/JSONL · XLSX · Parquet** | 工作区文件或上传文件（单个 ≤ 25 MB）；支持分隔符 / 固定宽度探测、Excel 与 Parquet 导入，作为只读分析快照使用。 |

测试连接会先展示识别出的方言、服务端版本、表数量与 schema 预览，再保存。较大的本地数据库文件可以直接放进工作区，在数据源弹窗中选择。

<a id="try-it"></a>
## 30 秒上手

**需要 DeepSeek Harness `^0.4.0-rc.1`**（已在 Windows 的 0.4.0-rc.1 上验证；开发与测试使用 Node.js 24）。

```powershell
# 安装到 DSH
dsh plugin add dsh-data-studio

# 或从源码运行
git clone https://github.com/dengzhiheng666/dsh-data-studio.git
cd dsh-data-studio
npm ci
npm run check
```

也可以在 **DSH → 插件 → 添加插件** 中搜索安装。然后从任意会话顶部的 **数据工作室**（或右侧栏引导卡）打开，点 **演示** 零配置体验内置保险工作区，或点 **添加数据源** 接入自己的数据。内置 **14 步交互导览** 会带你走遍全部 8 个工作区；演示提供中英文两套内容。

<div align="center">

<a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.zh.mp4" title="观看完整产品导览">
  <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.zh.gif" alt="产品导览：SQL 编辑器、仪表板联动筛选、瀑布图、报告主题与导出菜单" width="720"  />
</a>

<sub>▶ <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/demo.zh.mp4">观看完整导览（MP4，51.6 秒）</a> · 画面来自中英文内置演示的真实界面。</sub>

</div>

<a id="analytics"></a>
## 不止 SQL：从数据到可交付报告

| 工作区 | 它能做什么 |
| --- | --- |
| **数据** | 浏览、筛选、搜索、排序、分页每个数据源；查看跨表关系图；把筛选后的视图保存为只读 SQLite 快照，或生成对应 SQL。 |
| **透视表** | 把字段拖到行 / 列 / 值 / 筛选区；6 种聚合、行 / 列 / 总计、热力图、排序与 CSV 导出。 |
| **图表** | 20 种图表类型，来自查询或透视表；类型感知检查器、PNG/SVG 导出，瀑布图自动聚焦变化区间。 |
| **仪表板** | 响应式 12 列网格；布局模式支持拖拽、八向缩放、键盘移动与自动排列。**DSH 优化布局** 让 Agent 直接重排。 |
| **分析** | 默认进入成品预览，四套视觉主题、实时图表、引用，并可导出 HTML、PDF、Word（.docx）、Markdown 或 JSON。**DSH 生成与排版** 基于真实查询补全内容。 |
| **知识库** | 按工作区隔离的知识文档与带引用的词法检索（TXT、Markdown、HTML、PDF、DOCX 或公开网页）。 |
| **自动化** | 手动或定时运行手册：刷新查询、透视表或图表，导出 CSV/Markdown/JSON，并在 DSH 打开时记录通知日志。 |

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/dashboard.zh.jpg" alt="仪表板：产品线、区域、渠道联动筛选，KPI 卡片与目标达成缺口瀑布图" width="100%"  />
      </a>
      <br/><sub><b>仪表板</b> — 联动筛选让 KPI、图表与透视表同步更新。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/charts.zh.jpg" alt="自动聚焦 Y 轴的目标达成缺口瀑布图与图表检查器" width="100%"  />
      </a>
      <br/><sub><b>图表</b> — 20 种类型，瀑布图自动聚焦并支持按类型调参。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/pivot.zh.jpg" alt="带字段面板、热力着色、行合计与列合计的透视表" width="100%"  />
      </a>
      <br/><sub><b>透视表</b> — 拖拽字段到行 / 列 / 值与筛选区，支持热力图、总计与 CSV 导出。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/knowledge.zh.jpg" alt="知识库工作区：文档查看器、片段引用与文档列表" width="100%"  />
      </a>
      <br/><sub><b>知识库</b> — 按工作区隔离的文档、排序摘录与引用快照。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/analysis.zh.jpg" alt="分析报告成品预览：封面、实时图表、章节与来源引用" width="100%"  />
      </a>
      <br/><sub><b>分析</b> — 默认预览成品，带实时图表与引用。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/export.zh.jpg" title="查看原图">
        <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/export.zh.jpg" alt="报告导出菜单：HTML、PDF、Word、Markdown 与 JSON 五种格式" width="100%"  />
      </a>
      <br/><sub><b>报告导出</b> — HTML、PDF、Word、Markdown、JSON，全部本地生成。</sub>
    </td>
  </tr>
</table>

<a id="agent"></a>
## 与 DSH Agent 并肩工作

**用右键引用取代满屏的「问 AI」按钮。** 先带上精确上下文，再在原生 DSH 对话里提问。

- **页面 → 对话。** SQL 选区、查询结果、单元格、控件、图表与报告章节都能插入原生 DSH 输入框引用；不会自动发送，需要时还会预填针对性的可编辑指令。
- **对话 → 工作区。** Agent 通过 15 个插件内 `data_studio_*` 工具操作同一个 Host 工作区；页面按 revision 实时刷新，Agent 的修改立刻可见。
- **两处专用一键工作流。** 仪表板的 **DSH 优化布局** 与分析的 **DSH 生成与排版**，沿用现有 DSH 模型、权限与审批策略，不需要额外的插件 API Key。
- **写入边界清晰。** 引用工具只读；SQL 建议保持待审直到你批准；Agent 没有直接写数据的工具。

<p align="center">
  <a href="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.zh.jpg" title="查看原图">
    <img src="https://raw.githubusercontent.com/dengzhiheng666/dsh-data-studio/main/docs/assets/readme/agent.zh.jpg" alt="右键菜单：引用给 DSH Agent（只插入引用，不发送）与交给 DSH Agent 处理（引用加可编辑指令）" width="820"  />
  </a>
  <br/><sub><b>右键引用</b> — 把 SQL、结果、单元格、图表或报告章节带着完整上下文送进对话。</sub>
</p>

<a id="security"></a>
## 安全、隐私与边界

护栏在 Host 中强制执行，而不是只写在提示词里。

- **默认只读。** 能识别字符串与注释的 SQL 守卫只接受单条读语句，拒绝多语句、加锁读与管理类 PRAGMA；只有 SQLite、DuckDB 与网络数据库数据源可以显式切换为 **可修改数据**。写模式每次只允许一条受守卫的 `INSERT` / `UPDATE` / `DELETE` / `REPLACE`，DDL、ATTACH/DETACH、事务与管理调用继续拦截；SQLite 与 DuckDB 还在引擎层强制只读。
- **DuckDB 实例级封锁。** 连接以配置锁定、外部文件与网络访问关闭的方式创建；`read_csv`、`read_parquet`、`glob`、`query()` 等辅助函数也会被 SQL 守卫拒绝。
- **本地文件与密钥。** 本地数据源必须落在工作区内，越界符号链接会被拒绝；密码只驻留 Host 内存，不会进入 `studio.json`、RPC 返回或日志。没有遥测、隐藏模型调用或额外的 localhost HTTP API。
- **审阅与隔离。** 演示状态只存在内存；真实工作区保存串行、原子、带备份并检测 revision 冲突。知识文件必须位于工作区内，网页抓取仅限公开 HTTP(S)，并检查 DNS 与每次重定向。
- **已知边界。** Oracle、PostgreSQL、MySQL/MariaDB、SQL Server 与 Trino 通过驱动 / fake-server 与关闭端口测试，CI 中未连接真实服务器——请用自己的实例验证认证、方言与超时。文本、Parquet 与 Access 是只读快照；SQLite 与 DuckDB 本地文件有真实文件测试。上传上限 25 MB；自动化在 DSH 运行时生效；报告在客户端渲染与导出（PDF 文本被光栅化）；知识检索是词法检索而非向量检索。完整边界见[技术说明](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/DETAIL.md)。

<a id="quality"></a>
## 质量、开发与许可

```powershell
npm ci
npm run check        # 重新构建 client.js 并运行测试
npm run readme:check # 检查 README 图片、徽章与链接
```

当前 **218 项自动化测试** 全部通过（**218 / 218**，徽章显示 **218 项测试通过**）。覆盖 SQL 守卫与写入边界、真实 DuckDB 文件（只读、受守卫的写入、schema / 约束、危险函数封锁）、SQLite、导入器、含 Oracle 在内的连接器错误路径、知识检索、SQL diff / 审阅、图表选项、仪表板布局、报告主题 / 导出与导览。CI 使用 Node 24，执行 `npm ci` 与 `npm run check`；另一个任务执行 README 巡检。

- [交互式架构探索](https://dengzhiheng666.github.io/dsh-data-studio/) · [技术说明](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/docs/DETAIL.md) · [更新日志](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md)
- **参与贡献：** Fork 后创建主题分支，不要把密钥和真实客户数据写进 issue / 日志 / 截图，行为变更请补测试并运行 `npm run check`。
- **许可：** Apache 2.0。dsh-data-studio 衍生自 **武鲸（Kung Fu Whale）0.7.0**（Apache-2.0，© 2026 Zhiheng Deng）；详见 [LICENSE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/LICENSE) 与 [NOTICE](https://github.com/dengzhiheng666/dsh-data-studio/blob/main/NOTICE)。上游参考项目：[Gitee 上的武鲸](https://gitee.com/zhihengdeng/kungfu-whale)。DeepSeek Harness 及相关标识归其各自权利人所有。

<p align="center"><sub>为 DeepSeek Harness 而建 · 本地优先 · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/CHANGELOG.md">更新日志</a> · <a href="https://github.com/dengzhiheng666/dsh-data-studio/blob/main/README.md">English</a></sub></p>

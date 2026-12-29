# dsh-data-studio

把 KFW（武鲸）的 Data Studio 做成 DeepSeek Harness 的原生插件：不启动 Python 进程，不需要第二套模型或单独的 API Key，数据引擎、权限边界和聊天协作都运行在 DSH Host 内。

## 从哪里进入

数据工作室现在停靠在 **右侧面板**，对话和原生输入框始终保留在旁边，可一边聊天一边操作数据：

- 在任意对话顶部点击 **数据工作室** 按钮，或从右侧面板引导页的 Data Studio 卡片打开；标签关闭后可用顶部按钮重新打开。首次加载时会为当前会话自动打开一次。
- 页面按会话绑定当前工作区，与聊天工具操作同一份文档；右侧栏原生全屏按钮可用于更宽的 BI 分析视角，退出后回到并排布局。
- 八个工作区的设置/导航面板统一停靠在**右侧并可折叠**：图表设置、透视表字段、SQL 已保存查询、数据源、报告大纲、知识文档、自动化列表、仪表板画布设置。展开时通过标题右侧箭头收起为 38px 的竖向标签轨，点击标签轨再次展开；各页签状态独立记忆（localStorage），切换页签或重载后仍保留。收起后图表/表格画布获得全部宽度。

页面顶部是八个工作区，顺序为：**数据 → SQL → 透视表 → 图表 → 仪表板 → 分析 → 知识库 → 自动化**。把「数据」放在第一位符合首次使用流程——先添加数据源，再写查询；新工作区和演示默认打开「数据」，已有工作区仍保留上次停留的页签。

右上角显示保存状态。**演示**按钮会加载一份内置保险销售演示工作区（中英文两套数据，四个 SQLite 库、8 条查询、3 张透视表、6 张图表、12 个控件的仪表板、带 3 张实时图表的分析、每语言 8 篇演示知识文档和 1 个运行手册）。演示分析报告已写入 5 条带来源的引用备注；内置知识库是独立的内存 SQLite 演示数据库（中文 34 个片段 / 英文 26 个片段），不会写入真实知识库。演示包含 **目标达成缺口瀑布图**：从 2025 年度目标 ¥1,368.6M 出发，按产品线展示 −29.9M（投连险）、−13.6M（重疾险）、−5.6M（健康险）、+0.4M（意外险）、+9.8M（寿险）、+28.1M（年金险）的达成偏差，最后落到实际保费 ¥1,357.9M；该图出现在仪表板顶部和报告图表区，默认自动聚焦到约 1,300–1,380，避免中间变化柱被压扁。演示仪表板新增产品线、区域、渠道三组联动筛选；KPI、图表与透视表随选择同步更新。仪表板控件支持布局模式下拖拽移动与八向边缘/圆角缩放，并可用「DSH 优化布局」交给原生 Agent 重排。分析报告默认进入成品预览，提供四套视觉背景和 HTML、PDF、Word、Markdown、JSON 五种本地导出。演示状态只存在于 Host 内存，不写回真实工作区；退出、刷新页面、Host 重载后会自动离开演示。

## 八个工作区

- **SQL**：CodeMirror 6 **权限感知** SQL 编辑器；DSH 主题语法配色、行号、括号匹配、根据当前数据源自动选择方言；状态栏实时显示方言、语法/访问模式诊断、只读/可写徽标和光标位置，错误位置带波浪线，支持 Tab 缩进与列选择。默认是**只读**；只有保存为「可修改数据」的数据源才允许在编辑器中逐条执行 `INSERT` / `UPDATE` / `DELETE` / `REPLACE`，写成功会显示影响行数（INSERT 显示新行 ID）。DDL、ATTACH、事务控制、管理 PRAGMA 与存储过程调用仍被拦截。Ctrl/⌘+Enter 运行选区或整条语句；保存查询、查看运行历史（最近 30 次）、**与数据页一致的 SQL 结果表**：列头漏斗（列筛选菜单、保留其他条件、可搜索唯一值）、顶部筛选 chips、快速搜索、列排序、显示「筛选后行数 · 筛选自总数」、按筛选结果导出 CSV。结果筛选是**针对已返回结果行的客户端过滤/排序**，不重新请求数据库、不改变原 SQL；保留原查询的返回上限（最多 1000 行）和截断提示。结果表工具条的 **生成对应查询** 会用原始数据源 + 当前列筛选/搜索/排序生成新的已保存 SQL（结果页用 `kds_filtered` 子查询包住原执行 SQL 再套 WHERE/ORDER BY），打开 SQL 页但**不自动运行**；**保存为数据源** 打开应用内命名 Modal，将当前筛选后的全部可见结果行（非仅当前显示的 300 行）物化为只读个人 SQLite 快照并自动创建读取 Query。另有 Visual 页签；通用 AI 入口已移除，右键结果区域可将整份查询结果引用给 DSH Agent。**上下文感知自动补全**：自研 SQL 词法扫描器根据光标所在子句和整条语句中的 FROM/JOIN 表别名，提供与位置匹配的建议——在 SELECT 列表键入 `p` 时顶部列出以 `p` 开头的列（带表名、列类型和 schema 信息，优先于 SQL 关键字）；FROM / JOIN / UPDATE / INTO 后列出当前数据源的全部表（带列数、行数、schema 和前 30 个字段 tooltip）。WHERE、ON、USING、GROUP BY、ORDER BY、HAVING、SET、RETURNING 也会提示列；支持别名限定 `s.`、表名限定、schema 表和逗号分隔的 FROM 表列表，SQL 关键字继续由 CodeMirror 方言补全；解析整条语句使尚未输入 FROM 的 `SELECT p` 也能基于后续表提示列。**Tab 接受当前高亮的补全**，Enter 同样接受，Esc 关闭，Ctrl+Space 显式打开；没有补全菜单时 Tab 仍执行缩进。字符串/注释内和 AS 别名后不弹出；补全读取 `sourceRef` 中最新数据源 schema，无需重建编辑器。**选中 SQL 片段作为 DSH Agent 的行内引用**：在编辑器中选中 SQL 后按 **Ctrl+Shift+I**（或点击状态栏仅在选中时出现的「引用到对话 Ctrl+Shift+I」按钮），通过 DSH 原生 `ctx.conversation.input.for(sessionBinding.ctx).insertQuote(text, summary)` 将选区插入当前会话的聊天输入框，**不会自动发送**；用户继续输入问题并自行发送。引用正文以 `[Data Studio SQL reference: sqlref_…]` 标记开头并带来源、查询名和行号；同时在工作区 `sqlReferences` 中保存 referenceId、queryId、sourceId、选区文本、行范围和当时的完整 querySql 快照。输入框显示原生原子 quote（摘要含来源、查询、行号、字符数，可移除/撤销）。Agent 收到标记后先调用 `data_studio_sql_reference` 加载当前完整 SQL、原始快照、整张数据源 schema（表与列）、近期运行元数据和待审修改；再据此回答或调用 `data_studio_sql_propose_edit` 给出**完整替换 SQL**。建议以 `queryProposals` 保存为 pending，**不会直接改查询**；审核**直接内嵌在 CodeMirror SQL 编辑器内**（不再在编辑器下方另建 diff 面板）：用 StateField 的块级 widget 装饰，把原行标成红色底纹，并在其下紧邻插入绿色的建议行与控件条；等长替换逐行成对并在行内高亮 token 变化，显示旧/新行号；行数不一致的结构性改写作为一个带「整块修改」标签的可审块。每个独立修改都有「拒绝」「接受」按钮，编辑器顶部内嵌摘要/待决定计数（如 +4 −4 4处待决定）以及「全部拒绝」「全部接受」一键按钮，编辑器在审核期间增高并在内部滚动；过期建议在原位提示并显示「放弃过期建议」。全部接受会先校验当前 proposedSql 的只读/权限并整体写回保存查询、清空旧结果与待审建议；全部拒绝只清除剩余待审建议、当前 SQL 保持不变。接受后立即把这行写回 SQL、更新时间并清空旧查询结果（随后用户手动运行），拒绝则把该行恢复为原文并保留其它待审建议；可混合接受/拒绝。**Alt+↑/↓ 选择、Alt+A 接受、Alt+R 拒绝**可在任意位置使用，点击红色原行或建议块可选中，按钮可 Tab 聚焦后 Enter/Space 触发；状态栏显示行内建议快捷键。部分接受若未通过只读 SQL 校验则拒绝应用并提示；若手动改过 SQL 或基准不匹配则过期。空选区会提示先选择 SQL；输入框正在发送或当前会话不可编辑时不会写入，并显示错误提示。**右键结果引用**：成功运行只读查询后，在结果区域（非单元格）右键并选择「引用查询结果给 DSH Agent」，通过同样的原生 composer `insertQuote` 插入以 `[Data Studio query result reference: resref_…]` 开头的引用，**不自动发送**，用户可继续输入自己的问题。引用在 `resultReferences` 中保存结果快照（columns、columnTypes、rows、rowCount、truncated、elapsedMs）以及已执行 SQL、queryId、sourceId、查询名、数据源名与时间（最近 5 条）；Agent 调用 `data_studio_result_reference` 按 offset/limit 分页读取行（默认 50、每次最多 200），并获取列统计、整条当前查询、引用时 SQL 快照、来源 schema、历史与待审修改；该结果引用 id 也可用于 `data_studio_sql_propose_edit` 进入同样的逐行接受/拒绝审核。失败、过期（stale）或数据修改语句的结果不可引用。
- **数据**：数据源列表、按需刷新 schema、表/列浏览器、**Excel 风格的按列筛选**、快速搜索、服务端分页和排序、列元数据、当前页 CSV 导出。每个列标题右侧有漏斗按钮：点击打开该列的筛选浮层，包含 A→Z / Z→A 排序、可搜索的唯一值复选清单（服务端按关键字搜索、只列出其他列筛选条件下的值）、全选、清除 / 应用，以及可展开的高级条件（等于、不等于、包含、不包含、前缀/后缀、大于/小于/区间、为空/非空）。多列筛选条件按 AND 组合；表头高亮当前筛选列，顶部显示活动筛选 chips（含值数量）和「清除全部」。**SSMS Object Explorer 风格的右键菜单**：数据源 → 新建 SQL 查询 / 浏览表 / 刷新结构 / 复制数据源名称 / 复制连接信息；表 → **查询前 1000 行 (TOP 1000)**、查询前 100 行、在新查询中生成 SELECT 脚本、查看字段结构 / 表关系、复制 SELECT 语句 / 完整表名、刷新结构；列 → 查询此列前 1000 行、前 1000 个唯一值、按此列升序/降序查询前 1000 行、统计非空值数量、生成列 SELECT 脚本、复制列名 / 带引号列名。数据浏览菜单的 Top 查询会新建 SQL 已保存查询并自动执行一次，脚本类菜单只打开 SQL 编辑器不执行。生成 SQL 按方言使用 SQL Server `TOP (n)`、Oracle `FETCH FIRST n ROWS ONLY`、其他 `LIMIT n`，标识符按方言引用。菜单 Portal 渲染并自动避免超出视口；支持 ↑ ↓、Enter、Esc 与点击外部关闭。**每个数据单元格**都有独立的右键菜单：**引用此单元格给 DSH（含整行）**、**复制单元格值**、**复制 列 = 值**。单元格引用保存到 `cellReferences`（最近 40 条）：选中列/类型/值、当前页行号、完整行快照、数据源/表/schema/只读状态、行身份策略（优先主键；其次声明的单列唯一键；都没有时明确标为 `all_columns` 不安全，并在 tooltip/引用里提示需要先确认唯一性）和时间。通过 DSH 原生 composer `insertQuote` 插入 `[Data Studio cell reference: cellref_…]`，不自动发送；用户可继续输入问题，例如「根据这个单元格创建 UPDATE 查询」。Agent 调用 `data_studio_cell_reference` 获取完整行、内部 schema、`writeReadiness` 和指引；可保存新查询草稿或提出现有查询修改，但没有任何 Agent 写入执行工具。**筛选结果为个人 SQLite 数据源**：数据页表头的「生成对应查询」按当前数据源、列筛选、快速搜索和排序生成新的已保存 SELECT（不改原表），在 SQL 页打开但不自动运行；「保存为数据源」打开应用内命名 Modal，由 Host 按相同条件重新只读查询并跨所有分页读取全部匹配行，物化成独立的 `snapshot-*.sqlite` 文件（真实工作区 `.kungfu-studio/personal-data/`，演示 `.kungfu-studio/demo/snapshots/`），注册为只读数据源并自动创建 `SELECT * FROM "table"` 读取 Query。新数据源出现在数据页数据源列表，读取 Query 可供透视表/图表选作数据集；源名/查询名自动去重，最多 50,000 行。未加入 SSMS 的 Edit Top 200 可编辑网格，写入仍走带守卫的 SQL DML 路径。添加/重连数据源时可选择**只读 / 可修改数据**；SQLite 与实时数据库连接可选可写，数据文件及导入快照只读；数据源列表给可写来源显示「可写」标记。**TXT 文件**提供解析方式：自动探测（同时探测分隔符与固定宽度）、分隔符或固定宽度；固定宽度可自动探测或手动填写逗号分隔的字符列宽；测试连接结果会显示检测到的格式与列数。**关系图**按数据源分组绘制可交互 ER 图：表节点展示主键、外键和相关字段，连线区分外键、推断、共享键和连接表，并标出基数与推断置信度；支持搜索定位、按关系类型筛选、拖动表卡片、滚轮缩放、平移、适应视图，以及点击节点或连线打开详情面板并跳转浏览关联表。数据源没有缓存表时会自动拉取一次 schema。**所有 tab 的通用元素菜单**：全局 `contextmenu` 委派覆盖所有按钮、标签页、表格单元格，以及带 `data-kds-kind` 的内容元素（图表、仪表盘控件、报告章节/图表/引用、知识文档/片段、自动化步骤、资产列表）；每项至少有「引用此元素给 DSH」和「用 DSH 自动化（预填可编辑指令）」。引用插入原生 composer quote `[Data Studio element reference: elref_…]`（不自动发送）；工具 `data_studio_element_reference` 返回捕获文本、当前资产、activeContext、资产清单与指引。输入框/代码编辑器保留原生右键菜单。主新建/操作按钮（添加数据源、新建查询、新建透视表、新建图表、新建仪表板、添加控件、新建分析、添加/检索知识、新建/运行自动化）点击即打开菜单：手动执行、仅插入元素引用、或插入引用加可编辑的专业指令；发送前用户可修改，不会自动发送。元素引用在 `elementReferences` 保留最近 80 条。
- **透视表**：Excel 风格的**字段拖拽面板**：支持字段搜索，把字段拖到行、列、值、筛选四个区域即可配置；区域里的字段块可拖动排序、跨区移动，拖到另一个字段块上可插入其前/后；筛选条件可直接在字段块里修改操作符和值。保留行/列/Σ 快捷按钮作为点击与非拖拽操作方式。行字段最多 4 个、列字段最多 3 个；多度量；sum / avg / count / min / max / countDistinct。表头按列字段分组，单值度量在元信息中显示一次，不再把列名与度量名重复拼接；多度量时分两行（列组＋度量名）。**行合计 / 列合计**分别由开关控制，按原始过滤数据正确聚合（不是对行平均值再求平均），单度量时行列标题与合计行列滚动时保持可见（粘性）；CSV 导出同步包含可见合计。**热力图**默认海洋蓝，可选青绿、琥珀、紫罗兰、红绿发散、红蓝发散、中性灰，并支持强度滑块、反转、图例；数字格式、排序。
- **图表**：20 种 KFW SVG 图表、关联透视表或直接查询聚合、SVG 和 PNG 导出。**按类型能力驱动的专业图表检查器**：只显示当前类型真正有效的设置，不再统一堆叠无效开关。所有类型支持标题/副标题、数字格式和小数位（含坐标轴/标签/提示），适用类型再显示调色板、数据标签、图例开关及顶部/底部位置、网格线、X/Y 轴标题、分类排序、Top N（可将其余分类归入本地化「其他」并求和）、堆积开关与平滑曲线；笛卡尔图支持平均值线或自定义目标参考线，散点/气泡支持线性趋势线与 R²。**图表专属分析**：瀑布图可设首个值作为起始基线、附加合计柱、单独设置上涨/下降颜色；环形图可调内径和中心总计标签；直方图可指定分箱数；箱线图可隐藏均值标记/异常值；热力图可反转色阶/显示或隐藏单元格数值；雷达图可调填充不透明度；仪表盘可设最小值、最大值、目标值；气泡图可关闭大小图例；桑基图可调流向连线不透明度。**配色重做**：默认 `Tableau Modern` 使用 Tableau 10，和 Power BI Office、Blue-Teal、Warm Executive、Green Finance、Plum、Soft Office、Slate 等 9 套低饱和专业色板；瀑布图上涨/下降/合计使用语义色而不是 DSH 品牌蓝/黑。图表类型选择仍为**紧凑图标瓦片**（5 列，图标 19px，按钮 31px 高，不再显示文字按钮）：当前类型名称显示在「图表类型」标题旁，图标悬停显示本地化名称及说明，按钮带 `aria-label` 和按下状态。现有图表保留数据绑定和显式配置；新默认样式适用于未显式设置的项。**Pivot Chart** 的关联透视表模式提供「透视表字段」对话框，使用与透视表相同的字段拖拽面板，修改会实时更新图表和关联透视表。
- **仪表板**：KPI、图表、透视表、Markdown 笔记四类控件，响应式网格；布局模式下支持上下左右移动、宽度/高度调整、复制和删除；自动排列；每个控件打开设置；数据随保存资产刷新。
- **分析**：章节化报告、目标、数据集、大纲模板（执行摘要、销售业绩、数据质量评估）、章节要点与 Markdown 编辑。**默认进入成品预览**：封面、实时图表证据、章节与引用共用独立报告纸张；提供象牙商务、深海咨询、雾蓝数据、午夜简报四套视觉模板（`analysis.reportTheme`），预览与 HTML/PDF/Word 导出共用，JSON 记录主题 id。导出菜单提供 HTML、PDF（浏览器本地渲染并以 jsPDF 直接下载）、Word（.docx，`docx` + `marked`，含图表 PNG）、Markdown 与 JSON，全部在本地生成、不打开打印对话框。**报告图表**按 attachments 实时加载数据集结果并渲染（普通查询聚合与关联透视表图表）；编辑模式下可加入、移除图表或跳到图表工作区。演示报告带月度趋势、目标达成缺口瀑布图和产品保费结构三张实时图表与 23 条引用，默认使用「象牙商务」主题并覆盖全部六个完整章节。**知识引用**：正文 `[n]` 上标链接到底部「引用备注」，每条包含标题、章节标题、命中摘录、来源类型、来源、检索词和 chunkId；编辑模式中可检索并“引用到本节”，删除引用会自动重编号。**DSH 生成与排版**是分析页唯一的一键 Agent 工作流：要求 Agent 读取分析、用真实查询取证、仅引用实际返回的 chunk、补全/优化章节，并把 sections、citations、reportTheme 一起写回。
- **知识库**：独立的工作区知识库标签页（不是数据源），真实工作区持久化到 `.kungfu-studio/knowledge.sqlite`。右栏列出文档、标签、来源类型和片段数；主区域可搜索、查看检索结果和按章节切分的文档片段。添加知识支持：粘贴 Markdown/TXT、上传 TXT/Markdown/HTML/PDF/DOCX（由插件 Host 本地提取），或抓取公开 http(s) 网页。检索为本地确定性词法混合排序（中文 bigram + 英文单词的 BM25 风格评分，标题/章节/标签加权与短语加分），不需要额外模型或 API Key。**Agentic RAG**：由原生聊天 Agent 通过 function calling 规划多次 search/get、核对原文并写入引用；页面本地的检索按钮和报告节引用按钮提供不依赖模型的确定性路径。演示用独立的内存 SQLite 知识库包含 8 篇保险经营文档（指标口径、健康险赔付、年金险、续保、渠道费用、目标缺口桥、合规、行动手册）和 5 条报告引用。
- **自动化**：手动、间隔、每天、每周、每月触发；步骤支持刷新查询数据、刷新透视表、刷新图表、导出查询 CSV、导出分析 Markdown、导出仪表板 JSON、写入通知日志；有运行历史和 enabled 开关；Host 每 30 秒检查一次到期任务。

## 数据源

- 本地文件：CSV、TSV、TX(S)T、JSON、JSONL、XLSX/XLSM（第一张表）、Parquet。**TXT 自动解析**：先检测 `,` / `;` / Tab / `|` 分隔符是否在样本行中一致出现；没有分隔符时检测所有样本行中恒为空白、形成竖向间隔的固定宽度 gutter；再退到一致的空白分词，最后才作为单列文本。可显式强制分隔符/固定宽度，也可填如 `4, 12, 10` 的字符宽度覆盖推断。解析器只做这几类 TXT 布局探测，不会把 TXT 猜成 JSON/XLSX/Parquet。
- SQLite 和 DuckDB `.duckdb` / `.ddb` 本地文件。DuckDB 使用原生 `@duckdb/node-api` 驱动直连，默认以 READ_ONLY 打开；只有显式设为「可修改数据」的源才允许执行一条受守卫的 DML，DDL/ATTACH 等继续拦截。DuckDB 实例锁定配置并关闭外部文件/网络访问（`enable_external_access=false`），`read_csv`、`read_parquet`、`glob`、`query()` 等绕过型表函数也会被 SQL 守卫拒绝。SQLite 与 DuckDB 可保存为「可修改数据」，DML 直接持久化到原数据库文件。
- 本地 Access `.mdb` / `.accdb`（通过缓存的 SQLite 物化后查询）；Access/Parquet/本地文本/JSON/XLSX 是只读分析快照，不写回源文件。
- PostgreSQL、MySQL/MariaDB、SQL Server、Oracle、Trino：使用官方 Node 驱动（`pg`、`mysql2`、`mssql`、`oracledb`、`trino-client`）。驱动在首次使用时才加载，连接在调用后关闭。
- 旧 KFW 工作区无需转换：直接读取当前工作区下的 `.kungfu-studio/studio.json`，保留未知字段。旧 KFW 仍可打开同一份工作区。
- 数据文件必须位于当前对话的工作区内。可以把文件放入工作区，或在“添加数据源”里上传（最大 25 MB，保存到 `.kungfu-studio/uploads/`）。

## 与原生聊天协作

页面只保留两处专用一键 Agent 工作流：仪表板的「DSH 优化布局」与分析的「DSH 生成与排版」；其余协作通过右键引用或「交给 DSH Agent 处理」菜单发起。它们都通过 Host 的 `sessionController.prompt` 发送一条普通用户消息，不绕过 DSH 的模型、权限和会话日志。模型在聊天中调用以下工具，直接操作同一个 Host 工作区：

- `data_studio_status`：工作区、数据源、资产计数、当前页签/选中资产、页面上下文；
- `data_studio_sources`：list / describe / catalog / scan / add_local；
- `data_studio_query`：执行只读 SQL，返回列、类型、行、截断与耗时；
- `data_studio_assets`：query、pivot、chart、dashboard、analysis、automation、template 的 list / get / create / update / delete；
- `data_studio_open`：切换页签或打开某个已保存资产。
- `data_studio_knowledge_list`：列出当前知识库文档、标签、来源类型和片段数（演示与真实知识库隔离）。
- `data_studio_knowledge_search`：Agentic RAG 的函数调用检索入口；返回排名片段、chunkId/documentId、标题、章节、摘录、全文与分值，供 Agent 逐轮改写查询并引用。
- `data_studio_knowledge_get`：按 chunkId 读取命中片段全文，或按 documentId 读取完整文档，用于引用前核对。
- `data_studio_knowledge_add`：通过工具添加粘贴文本、工作区内文件或公开网页知识。
- `data_studio_knowledge_delete`：按 documentId 删除知识文档；不影响数据源和分析。
- `data_studio_sql_reference`：按用户消息中的 referenceId 加载 inline SQL 引用的完整上下文：选区与行号、当前完整查询、引用时的查询快照、数据源全部表与列摘要、近期查询历史/运行元数据、待审 proposals；返回 guidance 指导 Agent 使用当前整条查询与 schema 回答，并通过 propose 工具提修改。
- `data_studio_sql_propose_edit`：为引用对应的已保存查询验证并保存一条完整替换 SQL 到 `queryProposals`（pending）；设置 SQL 页签和查询为当前，但不修改查询本身。校验方言/读写权限，拒绝空 SQL、与当前相同的 SQL；每条查询保留最新一条建议。用户在 SQL 编辑器内嵌的红/绿行内建议中逐行/逐块选择接受或拒绝；接受的行才立即写回保存查询，全部处理完后清除建议。
- `data_studio_result_reference`：读取 `[Data Studio query result reference: resref_…]` 背后的完整上下文：结果快照元数据与列统计、offset/limit 行页（默认 50、最多 200 行/次）、执行时 SQL、完整当前保存查询与最近历史、数据源全部表/列 schema、待审 SQL 修改和操作指引。可将该结果引用 id 或 queryId 传给 propose 工具生成红绿 diff；并提示分页直至 returnedRows/truncated 边界。
- `data_studio_cell_reference`：读取 `[Data Studio cell reference: cellref_…]` 背后的完整上下文：选中列/值、完整行快照与行对象、行身份策略（主键 / 唯一列 / 全列回退）及安全性、写入就绪状态（`writable` 与 `accessMode`）、数据源全部表/列 schema、相关已保存查询和操作指引。提示 Agent 用主键/唯一键过滤；无键表必须先 `SELECT COUNT(*)` 检查并用全列值（含 NULL 语义）匹配；只读/演示源先告知用户切换到「可修改数据」；创建新查询用 `data_studio_assets`，修改现有查询用 `data_studio_sql_propose_edit`，绝不可声称已修改数据。
- `data_studio_element_reference`：读取 `[Data Studio element reference: elref_…]` 的通用元素上下文：kind/tab/action/title、捕获的 DOM/表格文本、当前匹配资产（query/pivot/chart/dashboard/widget/analysis/automation/source）、`activeContext`、紧凑的工作区资产清单与操作指南。用于回答关于元素的问题，或执行「用 DSH 自动化」按钮菜单预填的任务；工具只读，不执行按钮动作。普通创建/修改可以直接做；删除、覆盖、批量变更、写数据、启用或运行自动化前必须说明影响并等用户确认。

所有知识与 SQL 引用工具均通过插件的 `ctx.tools.register` 注册并绑定在 `ctx.effect` 生命周期内：禁用或卸载 Data Studio 时随插件移除，不修改 DSH 全局对象、不挂钩其他插件，也不注册 `data_studio_*` 之外的名称。知识库和 SQL 引用的 Host RPC 同样走现有 owner-only 通道。报告引用写入 `analysis.citations`，快照字段包括 number、chunkId、documentId、title、sourceType、source、heading、snippet、content、query 和时间；删除知识文档后已写入报告的摘录仍可读。

页面的每次保存都会增加文档 revision；工具写入后页面轮询到变化会自动刷新。用户在页面上有未保存修改时，会看到冲突提示与“重新载入”，不会被静默覆盖。

## 安全与数据边界

- **只读为默认，按源显式授权写**：SQL 词法守卫（字符串/注释识别、PRAGMA 写入黑名单、多语句和锁定读拒绝）+ SQLite 只读连接和 authorizer；DuckDB 读查询以 READ_ONLY 打开实例；PostgreSQL/MySQL 的只读会话只在只读模式强制。数据源保存 `accessMode: readonly|readwrite`，默认 `readonly`；只有 Host 确认来源为 SQLite、DuckDB 或实时外部数据库且客户端 `query.run` 显式带 `write: true`（仅 SQL 编辑器在可写源上发送）时才使用可写校验：一条 DML 语句（`INSERT`/`UPDATE`/`DELETE`/`REPLACE`），查询仍可只读；`DROP`/`ALTER`/`CREATE`/`TRUNCATE`/`GRANT`/`REVOKE`/`ATTACH`/`DETACH`/`VACUUM`/`PRAGMA` 写/事务/存储过程等仍拒绝。SQLite 可写连接另有窄 authorizer，仅放行 SELECT/READ/FUNCTION/RECURSIVE/PRAGMA 读 + INSERT/UPDATE/DELETE。DuckDB 的 `enable_external_access`、扩展加载与配置锁定在实例创建时关闭，读路径与 DDL 拒绝共同兜底。图表/透视表/分析/自动化等内部 `query.run` 不带写意图，因此即使保存过写 SQL 也不会被这些视图意外重放；写成功后清空客户端查询结果缓存。所有读路径限制返回行数。
- **工作区约束**：本地数据源必须解析到当前对话工作区内；拒绝出走的符号链接。上传只写 `.kungfu-studio/uploads/`，自动化导出只写 `.kungfu-studio/exports/`。页面中的 CSV、SVG/PNG、Markdown/HTML，以及分析报告的 HTML、PDF、Word、Markdown、JSON 下载，均由浏览器在本地生成并下载到用户选择的位置，不写入工作区；PDF/Word 导出不发起网络请求。Host 不使用客户端传来的任意写入路径。
- **密码不落盘**：数据库密码只保存在 Host 内存 Map 中；不出现在 RPC 返回值、工具结果、`studio.json`、.kungfu-studio 文件或日志中。Host 重启后需要重新输入密码。插件不需要也不保存模型 API Key。
- **演示隔离**：demo 文档只在内存中，Host 拒绝将它写入真实工作区。
- **知识库边界**：真实知识库按工作区隔离，位于 `.kungfu-studio/knowledge.sqlite`；演示知识库是单独的内存 SQLite 实例，不读写真实知识文件。通过文件路径添加知识时必须位于当前工作区内，拒绝越界路径与符号链接；只在本机 Host 中读取 PDF/DOCX/HTML，不执行网页脚本。网页抓取仅允许公开 http(s)，每次 DNS 解析与重定向都检查 localhost、私网、链路本地与保留地址，限制 15 秒超时、3 次重定向和 5 MB 响应；文本上限 2,000,000 字符，文件上限 50 MB（上传 25 MB）。知识工具不扩展到 DSH 工具注册表之外，并随插件禁用卸载。
- **SQL 修改审核边界**：`data_studio_sql_propose_edit` 只写 `queryProposals`，不写 `queries[].sql`；pending 建议最多每条查询一条，保存 baseSql 与 proposedSql。审核在客户端发生：先校验当前 SQL 仍等于 baseSql，否则只允许放弃过期建议；`computeSqlLineReview` 将 baseSql → proposedSql 拆成独立行级修改（等长替换逐行拆分，结构性多行修改为块）；CodeMirror StateField 根据它生成红/绿块级 widget 与行背景（块装饰必须来自 StateField），不改写底层文档；接受一行会把该行新增文本拼入 baseSql、写回查询（更新时间并清空旧结果缓存），拒绝一行会把该行原文恢复到 proposedSql；其余建议保持对齐并在后续继续审核。`resolveSqlReviewUnit` 纯函数完成拼合；接受后的中间 SQL 必过只读/权限校验（allowWrite 按数据源权限），不合法则不改写；全部决定完时清除建议，只有已接受行进入最终 SQL。建议文本经 Source SQL guard 预校验（按源权限允许只读 SQL 或可写源的单条 DML），防止将明显非法或越权的语句交给编辑器；实际执行仍经过原来的 SQL 权限与 authorizer 检查。`sqlReferences`、`queryProposals`、`resultReferences`、`cellReferences` 与 `elementReferences` 随工作区状态保存（SQL/单元格引用最多保留最近 40 条，通用元素引用 80 条），不包含数据库密码，不引入额外写入通道。通用元素菜单的自动化只预填引用和可编辑指令；用户发送后，普通资产创建/修改可由 `data_studio_assets` 等现有工具完成，但删除、覆盖、批量变更、写数据、启用或运行自动化仍须先向用户说明并等待确认。单元格引用只保存快照和权限提示，不执行写入；Agent 的 cell reference 工具同样只读，实际 UPDATE 仍需用户在可写数据源中批准并运行。
- **原子保存**：`studio.json` 写临时文件、fsync、原子替换，并保留 `.bak`；损坏的文件改名保留为 `.corrupt-*`；按 workspace 串行写入并检测 revision 冲突。
- **Owner-only RPC**：只通过 DSH Connection 的认证 RPC 通道通信，非 owner 返回拒绝；不暴露独立 localhost HTTP 端点。

## 已知限制

- 五种外部数据库驱动和查询/错误路径通过了 fake-driver 与关闭端口测试，但本次构建期间没有可用的真实 PostgreSQL/MySQL/SQL Server/Oracle/Trino 实例，因此**尚未对真实远端数据库完成端到端验证**。请用自己的实例验证认证、schema 方言和超时行为。DuckDB 本地源已用真实 `.duckdb` 文件覆盖只读、可写、schema/约束、危险函数与工作区路由测试。
- 外部数据库的**可修改模式**依赖账号自身写权限与驱动结果处理，本次未在真实远端实例上验证；SQLite 可写路径（持久化、只读源拒绝、写意图必需、DDL 拒绝、authorizer）已通过 3 组自动化测试，并在 DSH 中完成真实 UI 端到端验证。数据文件、Parquet、Access 是导入只读快照，**不写回原文件**。
- Access 只支持本地 `.mdb`/`.accdb` 文件；不支持 ODBC 链接表、DSN、加密 Access、查询/窗体/VBA。Parquet/Access 首次打开会物化到 `.kungfu-studio/cache` 的 SQLite 缓存。
- SQLite 和文件物化是同步 `node:sqlite` 调用，跑在 Host 线程。已有行数/列数/文件大小上限；非常大的导入会暂时阻塞 Host。后续应把这条路径移到 Worker。
- 自动化只在 DSH Host 运行期间生效；工作区需在本 Host 进程中至少加载过一次后调度器才会看到它；到期未运行的步骤在下次检查时补跑一次。AI 创建类步骤不会在后台静默运行，请在原生聊天中发起。
- 仪表板自由拖拽与边缘/圆角缩放在「布局」模式中启用；移动采用锚定推挤，不自动吸回顶部，需要紧凑时使用「自动排列」。演示筛选在缓存结果行上执行（仪表板查询上限 2,000 行）；自定义仪表板需声明 `filters` 且底层查询返回这些维度。尚未实现跨数据源筛选、类似 DAX 的语义层和企业级网关调度，因此不能当作 Power BI / Tableau 的完全替代品。
- 图表引擎的内置辅助文字（部分 tooltip/坐标轴）仍为英文。
- 报告主题与导出是客户端实现：四套主题使用原生 HTML/CSS；PDF 由浏览器渲染后按 DOM 块边界分页（文字不可选、文件可能较大、使用本机字体）；Word 由 `docx` 构建并内嵌图表 PNG，复杂版式与主题背景受 Word/WPS 版本与字体影响。HTML、PDF、Word 保留主题、图表与引用；Markdown 保留正文、引用和图表清单；JSON 为结构化数据包。导出结果不保证与预览逐像素一致，尤其是 Word。本版本通过测试校验 DOCX 包结构、内嵌图表 PNG、引用上标、页脚与主题背景设置，但未在 Word / WPS 中逐页视觉验收。
- 知识检索是 **Agentic 词法检索**（模型经 function calling 做多轮查询规划，本地做 BM25 风格的中英文词法评分），不是向量 embedding 或外部向量数据库；语义相近但关键词不同的内容可能漏召回，可通过改写关键词或补充知识文档改善。扫描版 PDF 无文本层时不会自动 OCR；不支持旧 `.doc`、加密 PDF、需登录或依赖 JavaScript 渲染的网页。引用备注是检索时快照，不替代对最新正式制度或监管文件的核对。

## 来源与许可

衍生自 Kung Fu Whale（`kungfu-whale` 0.7.0，Apache-2.0，© 2026 Zhiheng Deng）。原本的 LICENSE 与 NOTICE 随插件附带。DSH 接入、纯 Node 引擎、安全加固和原生界面为新增部分，整体以 Apache-2.0 发布。

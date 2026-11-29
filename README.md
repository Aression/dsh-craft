# dsh-craft

**Craft — a plan-first agent preset for [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/), tuned for DeepSeek V4.1 (`deepseek-v4.1-flash`).**

> 想清楚再动手、写得让人读得懂、按经典工程思维做事。

Craft 是一个 DSH agent preset bundle（外加 6 个 skill），针对 DeepSeek V4.1 在编码任务中的三个真实体验问题设计：

| 问题 | Craft 的做法 |
|---|---|
| **执行过于积极、缺计划** | persona 先分 build/fix；多文件、接口变更、需求歧义时才触发「先计划、后确认」；规划预算 8 步/5 分钟收敛、12 步/8 分钟强制出计划；plan mode 文本带证伪设计；3 步以上用 todo 列清单逐项推进 |
| **输出对人类不够可读** | persona 后缀是输出契约：先结论、默认 ≤10 行、一句一动作、`path:line`/命令/URL 可定位、最终回复自足、禁 AI 套话、安全信息不压缩 |
| **思考深度不足** | 6 个按需加载的 skill：`docs-first`、`scope-clarify`、`design-first`、`root-cause`、`verify-loop`、`human-readable`。每个 skill 都带**机器可读契约**（gates / steps / done 的 YAML 块），门禁、执行流程、退出证据与停止规则一一对应，见 [`docs/SKILL-SPEC.md`](docs/SKILL-SPEC.md) |

## 为什么这样设计（不是拍脑袋）

- **官方模型卡**：V4.1-Flash 在 DSH Minimal 的编码基准（DeepSWE 72.6 / Terminal-Bench 2.1 90.6）**高于** Standard（70.5 / 85.8）与 PTC（67.6 / 85.8）→ 工具/提示越重不一定越好。但可用性优先：Craft **保留 Standard 的完整工具面**（含 goal、schedule、subagent/workflow、office、plugin-manager），把「少而准」交给 persona 与流程约束，而不是砍功能。
- **官方 1017 发布页**：该版本被 RL 训练成「更少轮次、直接交付、`shorter outputs`」并针对 DSH 优化 → 「过于积极」是训练目标，矫正要靠计划门控与收敛点，不是泛泛的「请谨慎」。
- **社区实测**：纯 `think deeply` 指令会烧完预算且 0% 收敛（routing-suite P10，n=3）；`Think deeply first, then produce` 才 100% 收敛 → Craft 把「思考」绑定到产出与预算。
- **输出侧**：Codex 官方提示词（先结论、≤10 行、`path:line`、不贴整份 diff/日志）、Claude Code output-styles（去掉 preamble/narration/recaps）、Google Technical Writing（一句一意、主动语态）是输出契约的来源。
- **措辞**：命令式「先读文档」会把轨迹打回 let-me（anchored-standard #49），因此技能里用中性陈述式「按需读取」。

完整调研与证据分级见本仓库的 [`docs/RESEARCH.md`](docs/RESEARCH.md)。

## 安装

要求：DSH Desktop/CLI **0.2.2-rc.5+**（`>=0.2.2-rc.5 <0.3.0`），Windows/macOS/Linux。

### 1. 从 GitHub 安装（推荐）

```bash
dsh plugin --profile desktop add github:Aression/dsh-craft
```

或在 DSH 侧栏 **插件 → 添加插件** 里填 `github:Aression/dsh-craft`，启用后重启 DSH。

### 2. 从本地目录安装（开发用）

```powershell
# Windows PowerShell
dsh plugin --profile desktop add file:D:\path\to\dsh-craft
```

或「插件 → 添加插件」选择本目录。

### 3. 安装技能（必需，否则 persona 里引用的 skill 不存在）

```powershell
Copy-Item -Recurse -Force '.\skills\*' "$env:USERPROFILE\.dsh\skills\"
```

（macOS/Linux：`cp -R skills/* ~/.dsh/skills/`；也可放到项目的 `.dsh/skills/`。）

可选：把 DSH 自带的 `dsh-doc` 官方技能也放进用户技能根，方便 craft 会话里查 DSH 文档：

```powershell
# Windows Desktop（路径按你的安装位置调整）
Copy-Item -Recurse "$env:USERPROFILE\AppData\Local\Programs\...\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc" "$env:USERPROFILE\.dsh\skills\"
```

不想手动复制也可以直接跳过：`dsh-doc` 只在需要查 DSH 文档时有用，不影响预设本身。

### 4. 切换预设

**设置 → 通用 → Agent 预设** 选「Craft 开发模式（计划优先）」设为默认，或新任务输入框里单次选择。**已有会话不会自动切换。**

## 验证

- 设置页能看到预设卡片，点「查看配置」可只读核对 persona 与插件行。
- 新会话跑一个真实小任务，看两点：**动手前有没有计划/澄清**、**最终回复是否自足且带验证**。
- 机制快检：`~/.dsh/sessions/` 的 JSONL 里看首轮是否出现 `let me` 式立即行动。
- 结构性校验：`npm install && npm run validate`（CI 也会跑）。

## 自定义

Craft 是普通 bundle patch，改 `cordis.patch.yml` 后重装即可：

- **工具面与官方 Standard 预设对齐**：goal（`command-goal` + `tool-goal`）、schedule、subagent/workflow、office、plugin-manager 都在。想更轻就删对应行（例如删 `delegation` group、`tool-office`、`tool-plugin-manager`、`tool-schedule`），重装生效。
- 想改交互风格：改 persona `prefix`/`suffix`（计划门控、输出契约、开发纪律），或把长段挪进 skill。
- 搜索后端：见下面「内置网络搜索」一节的 `craft-web-search` 配置。

### 与官方 Standard 预设的差异

| 项 | 差异 |
|---|---|
| persona | 换成计划优先 + 人类可读输出契约 + 开发纪律 |
| plan mode `section` | 增加证伪设计、8/12 步收敛预算 |
| todo | 允许并行进行中（同 Standard），但 persona 要求逐项推进 |
| skill | 默认扫描 `~/.dsh/skills` 与项目 `.dsh/skills`；官方 `dsh-doc` 需按安装步骤复制（可选） |
| 搜索 | 新增 `craft-web-search` provider，并把 `web.searchProvider` 固定为 `craft` |
| 未包含 | `tool-plugin-market`（Standard 里本来就 `disabled: true`，省略等价） |

## 目录结构

```
dsh-craft/
├─ package.json              # dsh.bundle.patch + exports["./web-search"]
├─ cordis.patch.yml          # preset `craft` + keyless search provider + web pin
├─ lib/web-search.js         # ctx.web 搜索 provider（Bing RSS / Brave / SearXNG）
├─ locale/{zh,en}.json       # 插件页显示名与描述
├─ docs/SKILL-SPEC.md        # 技能 v2 规范（门禁/步骤/退出标准的机器可读契约）
├─ docs/{DETAIL.md,RESEARCH.md}
├─ scripts/{validate.mjs,test-search.mjs}
└─ skills/                   # 6 个 skill，复制到 ~/.dsh/skills
```

### 技能契约（v2）

每个 `skills/<name>/SKILL.md` 都必须满足 [`docs/SKILL-SPEC.md`](docs/SKILL-SPEC.md)：

- frontmatter 含 `name`（=目录名）、`description`（≤120 字符）、`whenToUse`、`metadata.version: 2`、`metadata.craft: true`；
- 9 个固定章节，其中 `## 机器可读契约` 里唯一一个 ```yaml 块是 gates/steps/done 的唯一真源；
- 门禁 ≥3、步骤 ≥4、退出标准 ≥3，ID 连续（`G1..`/`S1..`/`D1..`），`on_fail` 与 `tool` 取自固定枚举；
- 正文的「门禁 / 执行流程 / 退出标准」三张表必须与 YAML 块**同 ID、同顺序、同数量**；
- 每个 gate 有可观察判定（命令/文件/计数/diff）、每个 step 有模型可自判的通过条件、每个 done 有证据要求；
- `npm run validate` / CI 会检查以上全部，任何一项不满足都会失败。

## 内置网络搜索（替换会 401 的内置后端）

DSH 自带的 `web_search` 默认走 DeepSeek 的服务端搜索（Messages 搜索 / Search API），需要有效的 `DEEPSEEK_API_KEY`。当 key 无效或走第三方 provider（如 opencode-go）时，搜索会直接以 `HTTP 401` 失败——工具本身没问题，是后端鉴权挂了。

Craft 自带一个**无需 API Key** 的搜索 provider：

- provider id：`craft`，实现：`lib/web-search.js`
- 后端：`bing`（Bing RSS，`?format=rss`，**直连即可用**，无需代理；失败时回退解析 Bing 结果 HTML）
- 安装后 bundle patch 会把 profile 的 `web.searchProvider` 固定为 `craft`，`web_search` 工具（schema、`queries` 数组、来源引用、不可信内容包装）仍由 DSH 原生的 `dsh-tool-web` 提供，只换了检索后端。
- 影响范围：**profile 级**（标准模式等所有预设都受益）；想改回来在「设置 → 内置插件 → 网页搜索与获取」里选择其它 provider 即可。

### 配置（bundle patch 的 `craft-web-search` 行）

| 字段 | 默认 | 说明 |
|---|---|---|
| `backends` | `['bing']` | 按顺序尝试，直到某个后端返回结果。可选 `bing` / `brave` / `searx` |
| `proxy` | `''` | 代理 URL（如 `http://127.0.0.1:7897`）；为空时依次读 `HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY` 环境变量，都没有则直连 |
| `timeoutMs` | `15000` | 单次 HTTP 请求超时 |
| `cacheTtlMs` | `300000` | 相同查询的结果缓存；`0` 关闭 |
| `maxSnippetChars` | `800` | 每个来源摘要的字符上限 |
| `bingBaseURL` | `https://cn.bing.com/search` | Bing 搜索端点 |
| `braveApiKeyEnv` | `BRAVE_API_KEY` | 启用 `brave` 后端时从该环境变量读取 key |
| `searxBaseURL` | `''` | 启用 `searx` 后端时填自建 SearXNG 地址（公共实例普遍 429/拒绝 API，不建议） |

### 验证

```powershell
npm run test:search                 # 直连测试 bing 后端
npm run test:search -- --proxy http://127.0.0.1:7897
```

DSH 里验证：新会话（craft 预设）让它「搜索 DeepSeek Harness 预设，列出前 3 条来源」——应返回带标题、URL、摘要的来源列表。

### 已知限制

- Bing CN 索引对英文/小众技术词的覆盖一般；要更高质量可配 `brave`（需 key）或自建 SearXNG。
- 无代理时只能检索可直连的 Bing；`brave`/公共 SearXNG 通常需要代理。
- 结果排序与时效由 Bing 决定；搜索工具不负责抓取页面正文（那是 `web_fetch`）。

## 已知限制

- **未做模型 A/B**：基于官方模型卡、社区实测与官方提示词语料设计；同预设组内成绩 SD≈3 分，单次对比不可判定（见 `docs/RESEARCH.md` 的验证计划）。
- 长 persona 每轮进上下文（约 1k token 量级）；对成本敏感可把「开发纪律」段挪进 skill。
- 计划模式是**软引导**，不能阻止写入；真正的硬门禁需要 JS 插件用 `ctx.tools.guard`。
- `reasoningEffort` 的实际映射取决于 provider（官方为 1–100 整数；DSH 为 none/low/high/max）。

## 回滚

插件页停用/移除该 bundle；删除 `~/.dsh/skills/{docs-first,scope-clarify,design-first,root-cause,verify-loop,human-readable}`。不会改动 profile 其它配置。

## License

MIT © 2026 [Aression](https://github.com/Aression)

# dsh-craft

**Craft — a plan-first agent preset for [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/), tuned for DeepSeek V4.1 (`deepseek-v4.1-flash`).**

> 想清楚再动手、写得让人读得懂、按经典工程思维做事。

Craft 是一个 DSH agent preset bundle（外加 6 个 skill），针对 DeepSeek V4.1 在编码任务中的三个真实体验问题设计：

| 问题 | Craft 的做法 |
|---|---|
| **执行过于积极、缺计划** | persona 先分 build/fix；多文件、接口变更、需求歧义时才触发「先计划、后确认」；规划预算 8 步/5 分钟收敛、12 步/8 分钟强制出计划；plan mode 文本带证伪设计；`todo_write` 一次只允许一个进行中 |
| **输出对人类不够可读** | persona 后缀是输出契约：先结论、默认 ≤10 行、一句一动作、`path:line`/命令/URL 可定位、最终回复自足、禁 AI 套话、安全信息不压缩 |
| **思考深度不足** | 6 个按需加载的 skill：`docs-first`、`scope-clarify`、`design-first`、`root-cause`、`verify-loop`、`human-readable` |

## 为什么这样设计（不是拍脑袋）

- **官方模型卡**：V4.1-Flash 在 DSH Minimal 的编码基准（DeepSWE 72.6 / Terminal-Bench 2.1 90.6）**高于** Standard（70.5 / 85.8）与 PTC（67.6 / 85.8）→ 工具/提示越重不一定越好，Craft 因此用精简工具面。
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

### 4. 切换预设

**设置 → 通用 → Agent 预设** 选「Craft 开发模式（计划优先）」设为默认，或新任务输入框里单次选择。**已有会话不会自动切换。**

## 验证

- 设置页能看到预设卡片，点「查看配置」可只读核对 persona 与插件行。
- 新会话跑一个真实小任务，看两点：**动手前有没有计划/澄清**、**最终回复是否自足且带验证**。
- 机制快检：`~/.dsh/sessions/` 的 JSONL 里看首轮是否出现 `let me` 式立即行动。
- 结构性校验：`npm install && npm run validate`（CI 也会跑）。

## 自定义

Craft 是普通 bundle patch，改 `cordis.patch.yml` 后重装即可：

- 加回 subagent：`- id: tool-subagent` / `name: '@deepseek-ai/dsh-tool-subagent'`
- 加 goal 命令族：`command-goal`、`tool-goal`
- 加办公文档：`tool-office`
- 觉得规则太严：改 persona `suffix`（输出契约/开发纪律），或把长段挪进 skill。

## 目录结构

```
dsh-craft/
├─ package.json              # dsh.bundle.patch
├─ cordis.patch.yml          # preset `craft`：18 个插件行
├─ locale/{zh,en}.json       # 插件页显示名与描述
├─ docs/{DETAIL.md,RESEARCH.md}
├─ scripts/validate.mjs      # 结构校验（CI 用）
└─ skills/                   # 6 个 skill，复制到 ~/.dsh/skills
```

## 已知限制

- **未做模型 A/B**：基于官方模型卡、社区实测与官方提示词语料设计；同预设组内成绩 SD≈3 分，单次对比不可判定（见 `docs/RESEARCH.md` 的验证计划）。
- 长 persona 每轮进上下文（约 1k token 量级）；对成本敏感可把「开发纪律」段挪进 skill。
- 计划模式是**软引导**，不能阻止写入；真正的硬门禁需要 JS 插件用 `ctx.tools.guard`。
- `reasoningEffort` 的实际映射取决于 provider（官方为 1–100 整数；DSH 为 none/low/high/max）。

## 回滚

插件页停用/移除该 bundle；删除 `~/.dsh/skills/{docs-first,scope-clarify,design-first,root-cause,verify-loop,human-readable}`。不会改动 profile 其它配置。

## License

MIT © 2026 [Aression](https://github.com/Aression)

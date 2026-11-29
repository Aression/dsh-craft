# Craft 开发模式（计划优先）

给 DeepSeek Harness + DeepSeek V4.1（`deepseek-v4.1-flash`）用的开发预设。目标是修正三类体验问题：

1. **执行过于积极、缺计划**：persona 里加入「先分类 build/fix → 计划门控 → 规划预算 → 收敛」；`/plan` 的计划模式文本加入证伪设计与时间/步数收敛条款；`todo_write` 只允许一个进行中任务。
2. **输出不够人类可读**：persona 后缀是一份输出契约（先结论、10 行默认上限、一句一动作、`path:line` 引用、自足式交付、禁 AI 套话），规则取自 Codex 官方提示词 / Claude Code 输出风格文档 / Google 技术写作。
3. **开发思考深度**：随包 6 个 skill（docs-first、scope-clarify、design-first、root-cause、verify-loop、human-readable），按需加载，把经典工程思维固化成流程。

## 组成

- 工具面与官方 Standard 预设对齐：文件读写/搜索、shell、后台任务、todo、goal、schedule、提问、技能、网页、deliverable、subagent/workflow、office、plugin-manager。
- 重建了计划模式（`/plan`）与压缩（compaction + tool-result pruner）。
- 自带一个无需 API Key 的 `ctx.web` 搜索 provider（`craft`，Bing RSS 后端），bundle patch 把 `web.searchProvider` 固定到它，用来替代需要有效 DeepSeek key 的内置搜索后端（后者在 key 无效时会 `web_search` 401）。
- 技能通过 preset 的 `skill-filesystem` 从默认根发现：把 `skills/` 下的目录复制到 `~/.dsh/skills/`（或项目 `.dsh/skills/`）即可，标准模式也能用。

## 为什么这么配

- 官方 V4.1-Flash 模型卡：DSH Minimal 的编码基准（DeepSWE 72.6 / TB2.1 90.6）高于 Standard（70.5 / 85.8）与 PTC（67.6 / 85.8）→ 工具面越重不一定越好；Craft 仍保留 Standard 完整工具面，用 persona/流程约束「少而准」。
- 社区实测：首轮 persona/工具面决定整段轨迹；纯「think deeply」不绑收敛会 0% 收敛 → 计划文本同时写预算与收敛条件。
- 命令式「先读文档」会把轨迹打回 let-me；中性陈述 + 任务需要时再读更稳 → 技能里用「按需读取」措辞。

# Craft skill specification (v2)

Every skill under `skills/<name>/SKILL.md` must follow this contract. It exists so a model can execute a skill **mechanically**: triggers are decidable, gates are checkable, steps name their tool and pass condition, and completion is an evidence checklist rather than a feeling.

`scripts/validate.mjs` enforces the structural parts; CI runs it.

## 1. File layout

```
skills/<name>/
├─ SKILL.md            # required
└─ references/*.md     # optional, ≤ 2 files, loaded on demand
```

`<name>` is kebab-case and must equal the frontmatter `name`.

## 2. Frontmatter

```yaml
---
name: docs-first
description: 一句话说明做什么（≤ 120 字符，动词开头，中文）
whenToUse: 什么时候触发（一句话，含可观察条件）
metadata:
  version: 2
  tags: [development, reading]
  craft: true
---
```

`metadata.version` must be `2`. `metadata.craft` must be `true`. `validate.mjs` checks all of this.

## 3. Required sections (this order, these headings)

1. `## 机器可读契约` — one fenced ```yaml block, the single source of truth for gates/steps/done.
2. `## 何时使用` — trigger table: `信号 | 判定 | 动作`.
3. `## 输入与前置` — required inputs and what to do when one is missing.
4. `## 门禁` — gate table mirroring the YAML gates: `ID | 时机 | 判定（可执行） | 证据 | 失败动作`.
5. `## 执行流程` — numbered steps mirroring the YAML steps: tool + command/action + pass condition + artifact.
6. `## 退出标准` — done checklist mirroring YAML done: criterion + required evidence.
7. `## 失败与停止` — stop rules, escalation, and what to report.
8. `## 输出模板` — the exact markdown the model should emit when the skill completes.
9. `## 反例` — one short wrong behavior and why it fails.

## 4. Machine-readable contract block

Exactly one block, immediately after `## 机器可读契约`:

```yaml
skill: docs-first
version: 2
applies_to: [development, review]
gates:
  - id: G1
    when: "在第一次修改前"
    check: "基线事实 ≥3 条且每条带 path:line"
    evidence: "path:line"
    on_fail: STOP_AND_REPORT
steps:
  - id: S1
    action: "读项目级约定"
    tool: read
    pass: "读到最后一行或确认文件不存在"
    artifact: "约定文件列表"
done:
  - id: D1
    criterion: "能说出不改这里会在哪一步失败"
    evidence: "计划/回复中的一句话"
stop_rules:
  - "同一文件读取失败两次 → 停止并报告路径与错误"
outputs:
  - "基线事实（3–5 条，带 path:line）"
```

Rules:

- `gates` ≥ 3, `steps` ≥ 4, `done` ≥ 3. IDs are `G1..`, `S1..`, `D1..`, unique within the block.
- `on_fail` ∈ `STOP_AND_REPORT | ASK_USER | RETRY_ONCE | FALLBACK`.
- `tool` ∈ `read | write | edit | grep | glob | pwsh | bash | todo_write | ask_user_question | web_search | web_fetch | skill | subagent | none`.
- Every gate's `check` must be observable (a command, a file read, a count, a diff) — not "understand", "consider", "be careful".
- Every step's `pass` must be decidable by the model without asking the user.
- Every done item must name its `evidence`.
- The prose tables must agree with the YAML: same IDs, same order, no extra or missing gates.

## 5. Writing rules

- 正文中文；YAML 键与枚举英文。命令块 PowerShell 为主，需要时给 bash 等价。
- 只引用 Craft 预设实际可用的工具（`read/write/edit/grep/glob/pwsh/bash/todo_write/ask_user_question/web_search/web_fetch/skill/subagent`）；工具不可用时写明回退。
- 不编造 DSH API、仓库命令或第三方 CLI；用项目自身的 `package.json` scripts / 语言标准命令。
- 每个判定都要给**反例**：什么情况算没通过。
- 体量：≤ 260 行，≤ 12 KB。超出的细节放 `references/`。
- 不写空话（"认真""仔细""确保质量"）；写成"检查 X，得到 Y，否则 Z"。

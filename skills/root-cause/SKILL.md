---
name: root-cause
description: 修 bug、处理测试失败或异常行为时，先复现、定位根因，再用失败测试锁住并回归。
whenToUse: 出现报错、测试失败、行为与预期不符，或需要判断某次改动是否为诱因时。
metadata:
  version: 2
  tags: [debugging, testing, root-cause]
  craft: true
---

# Root cause：复现 → 定位 → 锁住

目标：先把故障稳定复现，再证明「是 A 在 B 条件下做 C 导致 D」，最后用一条会失败的测试把它锁住。

## 机器可读契约

```yaml
skill: root-cause
version: 2
applies_to: [debugging, testing]
gates:
  - id: G1
    when: "任何定位动作之前"
    check: "同一最小复现命令连跑 2 次，退出码与关键报错文本一致；不一致时差异已记录"
    evidence: "复现命令、两次退出码、关键报错行"
    on_fail: STOP_AND_REPORT
  - id: G2
    when: "读代码之前"
    check: "引用第一处项目内堆栈帧的 path:line 并列出 ≥2 层调用链；只引用最后一行不算通过"
    evidence: "首帧 path:line 与调用链列表"
    on_fail: FALLBACK
  - id: G3
    when: "提出修复方案之前"
    check: "列 2–4 条候选根因，每条含「若成立还能观察到什么」的预测与验证成本，并按成本排序"
    evidence: "假设表（假设/预测/成本/结论）"
    on_fail: ASK_USER
  - id: G4
    when: "设计修复方案之前"
    check: "能用一句话说明「A 在 B 条件下做 C 导致 D」并解释全部已观察现象；修复点在根因处而非报错行"
    evidence: "根因一句话 + 根因位置 path:line"
    on_fail: STOP_AND_REPORT
  - id: G5
    when: "改动源码之前"
    check: "新测试已在未修改的代码上运行并失败，失败输出指向与 G1 同一处错误"
    evidence: "失败测试运行输出（测试名 + 断言位置）"
    on_fail: STOP_AND_REPORT
  - id: G6
    when: "回归验证之前"
    check: "git diff -U0 中无新增吞错 try/catch、sleep/重试、skip/xfail、断言放宽或环境绕过"
    evidence: "git diff -U0 摘要与逐条解释"
    on_fail: STOP_AND_REPORT
steps:
  - id: S1
    action: "固定输入与环境，构造最小复现命令并连跑 2 次"
    tool: pwsh
    pass: "两次退出码与关键报错一致，或差异已记录并解释"
    artifact: "复现命令块（输入、环境、退出码）"
  - id: S2
    action: "读首帧所在函数及其调用方，用 grep 追上游坏数据的产生位置"
    tool: read
    pass: "已读首帧函数体，并沿调用链向上 ≥2 层"
    artifact: "首帧 path:line 与调用链"
  - id: S3
    action: "查最近改动：git diff --stat；git log -p -5 -- <file>"
    tool: pwsh
    pass: "已读输出，列出相关改动文件，或确认最近 5 次提交未触碰该路径"
    artifact: "相关 diff 摘要"
  - id: S4
    action: "写假设表：每条假设给可观察预测与验证成本并排序"
    tool: todo_write
    pass: "2–4 条假设，每条有预测与成本，已从低成本排到高成本"
    artifact: "假设表"
  - id: S5
    action: "按成本验证：先读日志与单测断言，再二分或加最小日志"
    tool: pwsh
    pass: "只剩 1 条假设未被证伪，其余均被观察结果否决并记录"
    artifact: "假设验证记录"
  - id: S6
    action: "先在测试文件写一条复现该 bug 的测试，不改源码"
    tool: edit
    pass: "测试失败，且失败输出中的错误与 G1 是同一处"
    artifact: "测试文件 path:line 与失败输出"
  - id: S7
    action: "在根因处做最小修复，只改必要行"
    tool: edit
    pass: "git diff --stat 只动根因相关文件，且不含 G6 禁止项"
    artifact: "修复 diff"
  - id: S8
    action: "回归：先跑目标测试，再跑相邻模块或项目测试命令"
    tool: pwsh
    pass: "目标测试由失败转通过，相邻套件无新增失败并有通过/失败计数"
    artifact: "回归命令与结果摘要"
done:
  - id: D1
    criterion: "修复前有失败用例，修复后同一用例通过"
    evidence: "修复前后两次运行命令、测试名、通过/失败计数"
  - id: D2
    criterion: "能解释为什么之前没暴露（条件、数据、路径或测试缺口）"
    evidence: "一句话 + 涉及的 path:line 或触发条件"
  - id: D3
    criterion: "根因一句话、根因位置 path:line、验证命令三者齐备且互相一致"
    evidence: "报告中的根因段与验证命令"
  - id: D4
    criterion: "未用吞异常、sleep、放宽断言或跳过测试来绕过问题"
    evidence: "git diff -U0 摘要"
stop_rules:
  - "同一复现命令两次结果不一致且无法稳定 → 停止定位，报告输入、环境与已排除项"
  - "无法复现且无日志/堆栈可查 → 不下结论，只交复现清单与所需信息"
  - "同一假设被证伪 2 次仍无新假设 → 停止并报告已排除路径"
outputs:
  - "根因一句话 + 根因位置 path:line"
  - "失败→通过的测试命令与输出摘要"
  - "改动清单与 diff 摘要"
  - "为什么之前没暴露 + 残留风险"
```

## 何时使用

| 信号 | 判定 | 动作 |
|---|---|---|
| 报错、测试失败、行为不符预期 | 有可执行命令或可触发路径 | 从 S1 开始 |
| 只听到「好像不对」，无报错文本 | 无可观察现象 | 先补一段最小复现脚本，再过 G1 |
| 怀疑某次提交引入 | 能定位到文件或提交范围 | 先做 S3，再回 S1 复现 |
| 生产报错但本地无环境 | 无法复现 | 只走 G1 失败分支：要日志、堆栈、请求 ID，不下结论 |

## 输入与前置

- 必填：失败现象（报错文本或行为描述）、触发入口（命令、接口或页面）、可运行的环境。
- 有则先要：完整堆栈、日志、最近提交范围、用户期望行为。
- 缺环境时：不猜结论，先产出 S1 的复现脚本与所需输入清单，交回提问者。
- 工具：pwsh 为主，配合 read/grep/glob/edit/todo_write。`git` 不可用时 S3 回退为按文件修改时间与备份副本对比，并在报告中写明降级。

## 门禁

| ID | 时机 | 判定（可执行） | 证据 | 失败动作 |
|---|---|---|---|---|
| G1 | 定位之前 | 同一命令跑 2 次，退出码与报错文本一致 | 命令 + 退出码 + 报错行 | STOP_AND_REPORT |
| G2 | 读代码之前 | 首帧 path:line + ≥2 层调用链，不只贴最后一行 | 首帧与调用链 | FALLBACK（无堆栈时改用日志/二分） |
| G3 | 提方案之前 | 2–4 条假设，各有预测与成本并排序 | 假设表 | ASK_USER（问环境/操作步骤） |
| G4 | 设计修复之前 | 一句话根因可解释全部现象，修复点在根因处 | 根因句 + path:line | STOP_AND_REPORT |
| G5 | 改源码之前 | 新测试先失败，报错与复现一致 | 失败输出 | STOP_AND_REPORT |
| G6 | 回归之前 | `git diff -U0` 无吞错、sleep、skip、放宽断言 | diff 摘要 | STOP_AND_REPORT |

## 执行流程

1. `S1` 复现（pwsh）：固定输入与环境跑最小命令 2 次。通过：退出码与报错一致。产出：复现命令块。
2. `S2` 读证据（read/grep）：读首帧函数体，向上追 ≥2 层调用链。通过：能指到坏数据的产生点。产出：首帧 path:line。
3. `S3` 查改动（pwsh）：`git diff --stat`、`git log -p -5 -- <file>`。通过：相关文件已列出或确认未触碰。产出：diff 摘要。
4. `S4` 列假设（todo_write）：2–4 条，各写「如果是它还能观察到什么」。通过：预测可观察、成本已排序。产出：假设表。
5. `S5` 验证（pwsh）：按成本从日志、单测断言、二分到最小日志逐条否决。通过：只剩 1 条未被证伪。产出：验证记录。
6. `S6` 写失败测试（edit）：先加测试不改源码，跑一次。通过：红，错误同 G1。产出：测试 path:line。
7. `S7` 修复（edit）：只改根因处必要行。通过：`git diff --stat` 无越界改动。产出：修复 diff。
8. `S8` 回归（pwsh）：目标测试 + 相邻套件。通过：由红转绿、无新增失败。产出：命令与计数。

## 退出标准

| ID | 判据 | 证据 |
|---|---|---|
| D1 | 修复前有失败用例，修复后通过 | 两次运行命令与通过/失败计数 |
| D2 | 能解释为什么之前没暴露 | 一句话 + 触发条件或 path:line |
| D3 | 根因句、根因位置、验证命令齐备且一致 | 报告根因段 |
| D4 | 没有吞异常、sleep、放宽断言、跳过测试 | `git diff -U0` 摘要 |

## 失败与停止

- 触发任一 `stop_rules` 即停止推进，不把「没复现」写成「已修复」。
- 停止时的报告含四段：已证实事实、已排除假设、缺失信息、下一步建议。
- 证据不足但用户要求继续时，明确标注未验证项，不补推测。

## 输出模板

```markdown
根因：<一句话：A 在 B 条件下做 C，导致 D>
位置：`path/to/file.ext:123`（根因处，不是报错行）
证据：`<复现命令>` 修复前失败 → 修复后通过（<N> passed）
为什么之前没暴露：<条件 / 数据 / 测试缺口>
改动：`<path:line>` — <一句>
验证：`<命令>` → <结果摘要>
残留：<未覆盖场景，或「无」>
```

## 反例

- 看到 `TypeError` 就在那行加 `?.` 或包 `try/catch`，跑通即交付 → 未过 G4（改症状不改根因）与 G6（掩盖错误），D1 也没有失败用例。
- 只贴 `Error: cannot read properties of undefined` 最后一行就断定「空指针」→ 未过 G2，没有首帧与调用链，根因位置无法指认。

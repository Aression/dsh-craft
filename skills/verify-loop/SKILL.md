---
name: verify-loop
description: 交付前跑真实检查、读回 diff、覆盖错误路径，用命令与输出证明「确实好了」，而不是声称好了。
whenToUse: 改动已落盘准备回复「完成」前；或用户问「好了吗 / 测了吗 / 验证一下」时。
metadata:
  version: 2
  tags: [verification, testing, delivery]
  craft: true
---

# Verify loop：用证据交付

本 skill 只产出证据与校验结论，不定义文风；怎么把结论写得人类可读交给 human-readable。产出固定三段：改了什么 → 怎么验证 → 剩余风险。

## 机器可读契约

```yaml
skill: verify-loop
version: 2
applies_to: [delivery, testing, review]
gates:
  - id: G1
    when: "说「已完成 / 好了 / 可以交付」之前"
    check: "每条完成项后面都有一条本次实际执行过的命令（含退出码）或一次 path:line 读回，没有未执行就下的结论"
    evidence: "命令原文 + 退出码，或 path:line"
    on_fail: STOP_AND_REPORT
  - id: G2
    when: "只跑部分检查时"
    check: "回复里写明跳过的检查名、跳过理由、以及为什么该子集覆盖本次改动（依赖关系或 path:line）"
    evidence: "「未运行 / 范围」小节"
    on_fail: RETRY_ONCE
  - id: G3
    when: "跑完检查、写报告之前"
    check: "已读回每个 hunk（git diff 或逐文件 read），能说出它属于哪个改动点；调试代码、临时文件、无关格式化已清掉"
    evidence: "git diff 的 hunk 清单，或 diff 为空时的 git status 输出"
    on_fail: STOP_AND_REPORT
  - id: G4
    when: "交付前"
    check: "至少 1 条错误路径与 1 条边界条件被实际执行，记录了输入、预期、实际输出"
    evidence: "S6 的命令 + 实际输出"
    on_fail: RETRY_ONCE
  - id: G5
    when: "写最终回复时"
    check: "日志只保留失败行与关键行，单段代码块 ≤20 行；完整日志给文件路径或不贴"
    evidence: "回复中代码块的行数"
    on_fail: RETRY_ONCE
  - id: G6
    when: "交付前"
    check: "给出的每条命令都带工作目录与完整参数，从干净 shell 可直接粘贴执行，不依赖本次会话变量"
    evidence: "命令清单（含 cwd）"
    on_fail: STOP_AND_REPORT
steps:
  - id: S1
    action: "发现仓库真实存在的检查命令"
    tool: read
    pass: "列出 ≥1 条命令且能指到定义处 file:line，或明确记下仓库无脚本入口"
    artifact: "命令清单（含 file:line）"
  - id: S2
    action: "先跑与改动最相关的测试，再决定是否扩到全量"
    tool: pwsh
    pass: "拿到退出码与通过/失败计数，失败用例名已记录"
    artifact: "测试命令 + 退出码 + 计数"
  - id: S3
    action: "跑仓库定义的类型检查 / lint / 格式检查，没定义就跳过并写明"
    tool: pwsh
    pass: "退出码 0，或错误条数与涉及文件已全量列出"
    artifact: "类型/lint 命令 + 结果"
  - id: S4
    action: "读回 diff：先看范围，再逐个 hunk 归属到改动点"
    tool: pwsh
    pass: "每个 hunk 能对应一个改动点，且无调试代码、临时文件、误改的锁文件"
    artifact: "hunk 归属清单"
  - id: S5
    action: "用最小真实输入端到端跑一次"
    tool: pwsh
    pass: "观察到预期输出或状态，不是只看编译/类型通过"
    artifact: "真跑命令 + 输出摘要"
  - id: S6
    action: "构造 1 条错误路径与 1 条边界条件并实际执行"
    tool: pwsh
    pass: "拿到预期错误信息或退出码，且不是崩溃或静默成功"
    artifact: "输入、预期、实际输出"
  - id: S7
    action: "按「改了什么 → 怎么验证 → 剩余风险」汇总"
    tool: none
    pass: "三段齐全，每条完成项都能指向 S1–S6 的一条记录"
    artifact: "最终回复"
done:
  - id: D1
    criterion: "每条「已完成」能指到一条命令或一次读回"
    evidence: "命令原文 + 退出码，或 path:line"
  - id: D2
    criterion: "失败项与未跑项如实列出，不混进「已完成」"
    evidence: "回复的「未验证 / 失败」小节"
  - id: D3
    criterion: "用户按给的命令能复现同样结果"
    evidence: "含工作目录与参数的命令清单"
  - id: D4
    criterion: "错误路径与边界各有一次真实执行记录"
    evidence: "S6 的输入、预期、实际输出"
stop_rules:
  - "同一检查命令连续失败两次且输出无新信息 → 停止，报告命令、退出码、首条错误"
  - "git 不可用或无法读回 diff → 不出「已完成」，改逐文件 read 核对并在回复标注方式"
  - "运行环境缺依赖/网络/密钥 → 停止该项并列出缺失，绝不改测试或跳过断言来变绿"
  - "用户要求跳过检查 → 回复顶部写「未验证」与风险，不写「已完成」"
outputs:
  - "改动清单（文件 + 一句话）"
  - "验证记录（命令 + 退出码 / 关键输出摘要）"
  - "未验证项与剩余风险"
```

## 何时使用

| 信号 | 判定 | 动作 |
|---|---|---|
| 改动已落盘、准备回复「完成」 | 是 | S1→S7 全走完，顺序不跳 |
| 用户问「好了吗 / 测了吗」 | 是 | 先跑再答，答案带命令与退出码 |
| 只改注释、文案、README | 部分 | 至少 S4 读回 diff；有 lint/format 就跑 S3 |
| 纯探索、没有落盘改动 | 否 | 不走本 skill |
| 改的东西本身是检查脚本 | 是 | 先跑改后的脚本自身，再跑它覆盖的检查 |
| 改动涉及公开接口或数据迁移 | 是 | 额外做 S6 的旧数据/旧调用方输入 |

## 输入与前置

需要三样：改动清单（哪些文件/符号）、仓库检查入口、可执行的 shell。

| 缺什么 | 处理 |
|---|---|
| 改动清单 | `git status --porcelain` 或 `git diff --name-only`；git 不可用则按本次会话的文件操作列 |
| 检查入口 | 读 `package.json` 的 `scripts`、`Makefile`、`pyproject.toml`、`tox.ini`；都没有就写明「仓库无自动化检查」并只做 S5 |
| pwsh 不可用 | 用 bash 等价命令（各步给等价写法） |
| 依赖/网络/密钥缺失 | 记为风险并停止该项，不伪造通过 |
| 无真实可跑入口（库/纯文档） | 退化为 S4 读回 + S5 最小可执行片段，回复标注「未端到端运行」 |

## 门禁

| ID | 时机 | 判定（可执行） | 证据 | 失败动作 |
|---|---|---|---|---|
| G1 | 说「已完成」前 | 逐条数完成项，每项都有本次执行的命令+退出码或 path:line | 命令与退出码 | STOP_AND_REPORT：没跑就不说完成 |
| G2 | 只跑部分检查时 | 回复里有跳过项、理由、覆盖论证三要素 | 「未运行/范围」小节 | RETRY_ONCE：补写范围与理由 |
| G3 | 写报告前 | `git diff --stat` 非空时逐个 hunk 归属；无 diff 时给出 `git status` | hunk 归属清单 | STOP_AND_REPORT：没读 diff 不交付 |
| G4 | 交付前 | 错误路径执行 ≥1 条、边界执行 ≥1 条，各有输入与输出 | S6 记录 | RETRY_ONCE：补跑一条 |
| G5 | 写最终回复时 | 数代码块行数 ≤20，只含失败行/关键行 | 回复代码块 | RETRY_ONCE：换摘要或给日志路径 |
| G6 | 交付前 | 每条命令含 cwd 与参数，可直接粘贴 | 命令清单 | STOP_AND_REPORT：命令不可复现等于没验证 |

## 执行流程

顺序固定：先发现命令，再按「相关测试 → 类型/lint → 读回 diff → 真跑一次 → 错误路径」推进。跳步要在回复里说明。

1. **S1 · 发现命令**（`tool: read`）读 `package.json` 的 `scripts`、`Makefile`、`pyproject.toml`，找出仓库自己的入口。命令发现顺序：devDependencies 里有 `vitest/jest/mocha` 就用对应 `test` script；`Makefile` 有 `test/check/lint` 目标就用 `make <target>`；Python 项目看 `pyproject.toml` 的 `[tool.pytest]`、`[tool.ruff]` 或 `tox.ini`。pass：≥1 条命令带 file:line 出处，或记下「无脚本入口」。产物：命令清单。
2. **S2 · 相关测试**（`tool: pwsh`）先跑最相关的单文件，再决定是否全量：

   ```powershell
   npm test -- --run src/foo.test.ts 2>&1 | Select-Object -Last 20 ; "exit=$LASTEXITCODE"
   ```

   （bash 等价：`npm test -- --run src/foo.test.ts 2>&1 | tail -20; echo "exit=$?"`）pass：有退出码与通过/失败计数，失败用例名记下。产物：测试记录。
3. **S3 · 类型/lint**（`tool: pwsh`）用仓库定义的类型检查与 lint 命令；未定义则跳过并写明。pass：退出码 0 或错误全量列出。产物：错误清单。
4. **S4 · 读回 diff**（`tool: pwsh`）先看范围再看内容：

   ```powershell
   git diff --stat ; git status --porcelain ; git diff
   ```

   （bash 等价：`git diff --stat; git status --porcelain; git diff`）逐个 hunk 归属到改动点；确认无调试输出、临时文件、格式化噪音、锁文件。git 不可用则用 `read` 逐文件核对。pass：每个 hunk 有归属且无调试代码。产物：hunk 归属清单。
5. **S5 · 真跑一次**（`tool: pwsh`）用最小真实输入跑端到端：CLI 命令、单个用例、`curl`、打开页面截图。pass：看到预期输出或状态，不是只看编译通过。产物：命令 + 输出摘要。
6. **S6 · 错误路径与边界**（`tool: pwsh`）构造不存在路径、非法参数、权限拒绝、空值/空列表、超长输入、重复调用中的各至少一条。pass：拿到预期错误信息或退出码，不是崩溃或静默成功。产物：输入、预期、实际输出。
7. **S7 · 汇总**（`tool: none`）按三段写最终回复，每条完成项回指 S1–S6 的记录。pass：三段齐全且无裸结论。产物：最终回复。

## 退出标准

- [ ] **D1** 每条「已完成」能指到命令或读回：`命令 + 退出码` 或 `path:line`。
- [ ] **D2** 失败项与未跑项如实列出：`「未验证 / 失败」小节`。
- [ ] **D3** 用户按给的命令能复现：`含 cwd 与参数的命令清单`。
- [ ] **D4** 错误路径与边界各有一次真实执行：`S6 的输入、预期、实际输出`。

## 失败与停止

- G1/G3/G6 失败 → 停止交付：回到对应步骤跑完，再写回复。
- G2/G4/G5 失败 → 补一次即可（RETRY_ONCE）：补范围说明、补一条错误路径、或把日志压成摘要。
- 检查命令本身报环境错误（装不上依赖、端口占用、无权限）→ 停止该项，报告命令、错误原文、缺什么；不用改测试或降级断言的方式让它变绿。
- 停止时报告四行：哪条 gate、哪条命令、退出码与首条错误、剩余风险。

## 输出模板

```markdown
## 改了什么
- <file:line> — <一句话>

## 怎么验证
- `<命令>`（cwd `<项目根>`）→ 退出码 0，<通过计数或关键输出>
- 错误路径：`<命令>` → 预期 <X>，实际 <Y>
- 只跑了 <子集>：跳过 <检查>，因为 <理由/覆盖论证>

## 剩余风险
- 未跑：<检查名>，原因 <X>，影响 <Y>
- 未覆盖：<场景>，建议 <下一步>
```

## 反例

- 只跑了 `npm test -- --run src/foo.test.ts` 就写「测试通过」：结论超出执行范围且没写只跑子集，卡 G2，同时卡 G1（没有全量证据却下了完成结论）。
- 没读 diff 就交付，留下的调试 `console.log` 与临时脚本进了改动：卡 G3。
- 把 300 行构建日志整段贴给用户：卡 G5，用户拿不到可扫读结论。
- 错误路径只在脑子里推演，回复写「异常情况也处理了」：没有执行记录，卡 G4 与 G1。

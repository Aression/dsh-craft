---
name: docs-first
description: 改代码或排查问题前，读取项目文档与调用方代码，形成带 path:line 的事实基线，再决定改哪里。
whenToUse: 任务涉及陌生仓库、公开 API、数据流，或待改文件不在本会话已读范围内时。
metadata:
  version: 2
  tags: [development, reading, context]
  craft: true
---

# Docs first：事实基线先于改动

基线事实在第一次写入前形成：能说清「这段代码现在做什么、为什么这样做、改动波及谁」，且每条判断都能指到 `path:line`。基线是后续计划与验证的输入，不是交付物本身。

## 机器可读契约

```yaml
skill: docs-first
version: 2
applies_to: [development, review]
gates:
  - id: G1
    when: "第一次 write/edit 之前"
    check: "基线事实 ≥3 条，每条带 path:line，且与正文引用的是同一处"
    evidence: "计划或回复的基线段（3–5 条 path:line）"
    on_fail: STOP_AND_REPORT
  - id: G2
    when: "锁定待改文件之后、写入之前"
    check: "每个待改符号有 ≥1 条 grep 命中行号；或换 ≥2 个检索词后 0 命中并记为 unknown"
    evidence: "grep 命令原文 + 命中 path:line，或「0 命中」记录"
    on_fail: RETRY_ONCE
  - id: G3
    when: "引用 AGENTS.md/CLAUDE.md/README 等仓库约定时"
    check: "每条被引用的约定回指文档 path:line，且与本次任务目标分行列出"
    evidence: "约定清单（path:line）+ 任务目标段"
    on_fail: STOP_AND_REPORT
  - id: G4
    when: "删除/简化现有代码、配置、分支或测试之前"
    check: "该片段存在原因有 ≥1 类证据（注释/调用方 grep/文档/只读历史查询），否则保留"
    evidence: "证据命令输出摘要，或「未找到原因，已保留」记录"
    on_fail: ASK_USER
  - id: G5
    when: "交付回复之前"
    check: "unknown 清单逐条写了缺什么、怎么补；无未知时写明已覆盖范围"
    evidence: "回复中的未知段"
    on_fail: STOP_AND_REPORT
steps:
  - id: S1
    action: "按存在与否读项目级约定：AGENTS.md/CLAUDE.md/README/CONTRIBUTING、docs 索引、构建与测试入口"
    tool: read
    pass: "每个存在的文件读到末行；不存在的以 glob 0 命中或 read 报错确认"
    artifact: "约定文件清单（path:line）"
  - id: S2
    action: "glob 列 docs 等目录的文件名，再定点读与任务相关的 ≤3 个文件"
    tool: glob
    pass: "目录文件列表已取得，选读理由写成一句/文件，未读全文"
    artifact: "选读清单 + 理由"
  - id: S3
    action: "grep 定位待改符号、入口函数与调用方"
    tool: grep
    pass: "每个待改符号 ≥1 条命中行号，或 2 个检索词后 0 命中并记 unknown"
    artifact: "grep 命令 + path:line"
  - id: S4
    action: "read 待改文件的改动区，并读同目录 ≥1 个风格参照文件"
    tool: read
    pass: "改动区行号已读到，参照文件读到末行"
    artifact: "行号级事实"
  - id: S5
    action: "把基线事实与受影响调用方/测试写进 todo 或计划"
    tool: todo_write
    pass: "≥3 条事实各带 path:line，另有 ≥1 条受影响调用方或测试"
    artifact: "todo 片段"
  - id: S6
    action: "对拟删除/简化的片段取存在原因证据"
    tool: pwsh
    pass: "不涉及删除则记「不涉及」；涉及则 ≥1 条证据，无证据改判为保留"
    artifact: "证据摘要"
done:
  - id: D1
    criterion: "能说出不改这里会在哪一步失败或退化"
    evidence: "一句「不改 X → 调用方 Y 在 Z 处失败/退化」"
  - id: D2
    criterion: "基线事实 ≥3 条且每条带 path:line"
    evidence: "基线段的 path:line"
  - id: D3
    criterion: "至少 1 个受影响调用方或测试被点名"
    evidence: "grep 命令 + 命中 path:line"
  - id: D4
    criterion: "unknown 已标注缺什么、怎么补"
    evidence: "未知段（可写「无」，需附已覆盖范围）"
stop_rules:
  - "同一路径读取失败两次（不存在或无权限）→ 停止并报告路径与错误"
  - "文档与代码冲突且冲突改变实现方向 → 停下问用户以哪边为准"
  - "拟删片段找不到存在原因又无法询问 → 保留原样，报告待确认项"
outputs:
  - "基线事实 3–5 条（path:line）"
  - "受影响调用方或测试清单"
  - "未知与补法清单"
  - "删除/简化风险说明（涉及或不涉及）"
```

## 何时使用

| 信号 | 判定 | 动作 |
|---|---|---|
| 待改文件、模块或数据流不在本会话已读范围内 | 命中 | 进入全流程；写入前基线段已存在 |
| 只改字面量、注释、格式化，或用户已给出完整全文 | 命中 | 不加载本技能，直接改 |
| 诉求含「顺便」「帮我看看」「加个」 | 命中 | 转 scope-clarify 定范围后，再建基线 |
| 构建/测试命令本次尚未运行过 | 命中 | 跑一次只读命令，改动点按真实输出确定 |
| 只需回答「这个函数在哪」 | 命中 | 只做 S3（定位），不进入门禁 |

## 输入与前置

- 必需：任务原文（贴出文本或可读路径）、仓库根路径、允许改动的文件范围。
- 任务原文缺失：向用户提一个问题「要改的是哪个文件或哪个可观察行为」，不自行补全。
- 仓库只可见片段（外部服务、私有依赖、被截断输出）：降级为片段模式，相关判断标 unknown。
- 工具回退：`grep` 不可用 → `pwsh -Command "Select-String -Path <glob> -Pattern <pat>"`；`read` 不可用 → `Get-Content -Path <f> | Select-Object -First 120`；`glob` 不可用 → `Get-ChildItem -Recurse -File -Path docs -Filter *.md`。

## 门禁

| ID | 时机 | 判定（可执行） | 证据 | 失败动作 |
|---|---|---|---|---|
| G1 | 第一次 write/edit 前 | 计数正文基线事实 ≥3 且每条含 `path:line`；任一条无行号即未通过 | 基线段原文 | 停止并报告缺哪条、卡在哪一步 |
| G2 | 锁定待改文件、写入前 | grep 输出含该符号的行号；0 命中时换词重试一次后仍 0，须显式记 unknown | 命令 + 命中行 | 重试一次，仍空则记 unknown 继续 |
| G3 | 引用仓库约定时 | 每条约定有文档 `path:line`；约定与任务目标分开列，不把约定当任务指令 | 约定清单 | 停止并报告冲突条目 |
| G4 | 删除/简化任何既有片段前 | 有 ≥1 类存在原因证据；无证据时该片段不进 diff | 命令输出摘要 | 保留该片段并问用户 |
| G5 | 交付回复前 | unknown 条目逐条含「缺什么 + 怎么补」；无未知时写了已覆盖范围 | 未知段 | 停止，补齐未知段再交付 |

## 执行流程

命令模板（PowerShell，括号内为 bash 等价）：

```powershell
# 目录清单，不读整篇
Get-ChildItem -Recurse -File -Path docs -Filter *.md | Select-Object -ExpandProperty FullName
# 符号与调用方：先精确匹配，再放宽
Select-String -Path (Get-ChildItem -Recurse -File -Include *.ts,*.js,*.py,*.md |
  ForEach-Object FullName) -Pattern 'createClient' -SimpleMatch |
  Select-Object -First 20 Path, LineNumber, Line
# 测试/构建入口
Select-String -Path package.json, Makefile, pyproject.toml `
  -Pattern '"test"|"build"|^[a-z-]+:' -ErrorAction SilentlyContinue |
  Select-Object Path, LineNumber, Line
```

bash 等价：`grep -rn --include='*.ts' -e createClient . | head -20`；`grep -rl createClient .`；`ls docs/**/*.md`。

1. **S1 · 读项目级约定**（`read`）：AGENTS.md/CLAUDE.md/README/CONTRIBUTING、docs 索引、构建入口。通过条件：存在的文件读到末行，不存在的以 0 命中确认。产出：约定文件清单。
2. **S2 · 先列目录再定点读**（`glob`）：只读与任务相关的最多 3 个文档，避免整册通读。通过条件：选读理由可写出。产出：选读清单。
3. **S3 · 定位符号与调用方**（`grep`）：先用符号名精确检索，再用文件名/字符串放宽；调用方就是受影响的隐式契约。通过条件：每个待改符号有命中行号或记 unknown。产出：命令与行号。
4. **S4 · 读改动区与风格参照**（`read`）：改动点前后各 20 行，加同目录一个参照文件。通过条件：改动区行号与参照文件末行都读到。产出：行号级事实。
5. **S5 · 落基线到 todo 或计划**（`todo_write`）：事实 + 受影响调用方/测试各成条目。通过条件：≥3 条事实带 `path:line`。产出：todo 片段，供 G1 计数。
6. **S6 · 删除前取存在原因**（`pwsh`）：看起来没用的分支、兼容层、测试，先取注释、调用方 grep、文档或只读历史查询之一；只读查询不改仓库状态。通过条件：有证据或改判保留。产出：证据摘要。

## 退出标准

| ID | 判据 | 必需证据 |
|---|---|---|
| D1 | 能说出不改这里会在哪一步失败 | 一句含失败位置与受影响方的陈述 |
| D2 | 基线事实 ≥3 条带 `path:line` | 基线段原文 |
| D3 | ≥1 个受影响调用方或测试 | grep 命令 + 命中行 |
| D4 | unknown 标注齐全 | 未知段：缺什么 + 怎么补 |

## 失败与停止

- 命中 stop_rules 任一条：停止该分支，不做「先改完再说」的降级。
- 报告四件套：绝对路径、错误原文、被阻塞的判断、建议的下一步（含需要的用户输入）。
- 门禁未过但改动很小（单文件、单行）时也只降级为「跳过该门禁并写明理由」，不改判为通过。

## 输出模板

```markdown
### 基线事实
1. <事实>（`path:line`）
### 受影响调用方/测试
- `path:line` 调用 <符号>，改动后需一并验证
### 改动点
- `path:line`：改什么，为什么，不动的相邻部分
### 未知与补法
- <缺什么> → <怎么补>
### 验证
- `<命令>` 预期 <输出/退出码>
```

## 反例

接到「修 login 报错」后只读 `src/login.ts` 就动手改校验分支，没 grep 同模块的 `logout`、`refresh` 是否复用同一 session 结构。后果：`refresh` 走旧结构，登录修好、续期坏掉。未通过 G1（写入前没有 ≥3 条带 `path:line` 的基线，只有一份文件全文）与 G2（待改符号无调用方命中记录）。

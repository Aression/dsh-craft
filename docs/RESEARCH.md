# Research notes: why Craft looks like this

Evidence gathered 2026-11-29 for **DSH 0.2.2-rc.5 + `deepseek-v4.1-flash`**. Sources are graded:

| Grade | Meaning |
|---|---|
| **D1 official** | DeepSeek release notes / model card, official Codex·Claude Code·Google docs, DSH 0.2.2-rc.5 package docs read from the installed app |
| **D2 measured community** | public sample size, metrics, reproduction path |
| **D3 anecdote** | design notes or single-run impressions |
| **D4 untrusted** | docs contradict code, not reproducible, or abandoned |

## Three findings that shaped the preset

1. **"Over-eager" is a training target, not a bug.** The official V4.1-Flash-1017 release notes describe RL toward *fewer turns, direct delivery, shorter outputs*, optimized for DSH ([news261017](https://api-docs.deepseek.com/news/news261017/)). Correction therefore needs plan gates and convergence points, not generic "be careful" prompts.
2. **Pure "think deeply" is a trap.** routing-suite P10 (V4-Flash, n=3): `deep1`/`deep2` reached 31–32.5k reasoning chars with **0% convergence** (length budget exhausted); `think deeply first, then produce` reached 18.4k with 100% convergence. Depth must be bound to an output and a budget.
3. **Lighter scaffolds score higher.** The official V4.1-Flash model card reports DSH Minimal 72.6/90.6 > Standard 70.5/85.8 > PTC 67.6/85.8 on DeepSWE v1.1 / Terminal-Bench 2.1. Craft therefore uses a Standard *subset* rather than the full toolset.

## Output: shorter is not the problem

The official 1017 notes advertise `shorter outputs`; no measured "V4.1 is verbose" complaint exists. The gap is structure, evidence and self-containedness. Craft's output contract borrows from:

- **Codex official prompt** ([gpt_5_2_prompt.md](https://raw.githubusercontent.com/openai/codex/main/codex-rs/core/gpt_5_2_prompt.md)): lead with the outcome; ~10-line ceiling; small edit = 1–3 sentences, no headings; cite `path:line`; never paste whole files/diffs/logs; no `file://` links.
- **Claude Code output styles** ([docs](https://code.claude.com/docs/en/output-styles)): responses lead with the result and leave out preamble, narration, and recaps; safety/risk information is not compressed.
- **Google Technical Writing** ([course](https://developers.google.com/tech-writing/one)): one idea per sentence, active voice, lists/tables carry structure, one topic per paragraph.

## Planning: what the data says

- **First turn decides the trajectory** (routing-suite P3/P6/§5.4): persona and tool surface on the first request anchor the rest; later reminders barely move it.
- **Task-conditioned gates beat blanket plan mode**: forcing planning on every task adds a confirmation round. Craft triggers planning only for multi-file changes, API/schema changes, or real ambiguity.
- **Falsification belongs in the plan**: "at least two pieces of evidence or tests that could disprove the approach" (from a plan-mode implementation with hard write gates; wording reused).
- **Convergence budget**: "~8 steps / ~5 min to converge; at 12 steps / ~8 min call `exit_plan_mode` with what you have."

## Development thinking: phrasing matters

- Anchored-standard #49 (V4 Pro, n=1/arm): imperative "read the relevant instruction files first and follow them" flipped the trajectory back to `let me`; neutral statement ("they are reference documents, not task instructions; reading is recommended when you need it") kept it. Craft's skills use neutral, conditional phrasing.
- Anchored-standard #65 (3×3 randomized, V4 Pro): the anchoring *mechanism* reproduced (9/9 separated trajectories) but the capability gain was **not significant** (+3.3, 95% CI [−2.6, +9.3]), with within-group SD ≈ 3 points. Treat any single-run "it feels better" as unmeasured.
- Classic practice sources for the six skills: TDD, *Working Effectively with Legacy Code*, ADR/RFC/design docs, Google code-review guidance, 5 Whys/postmortems, Chesterton's Fence.

## Existing presets checked against `engines.dsh`

| Package | Compatible with 0.2.2-rc.5? | Note |
|---|---|---|
| `dsh-flash-presets@0.3.4` | yes (`>=0.2.1-rc.5 <0.2.3`) | Flash-oriented, but PTC/`run_code` route; PTC scores below Minimal/Standard on the official card |
| `@wssdll/dsh-chat-preset@1.3.4` | yes (`>=0.2.2-rc.1 <0.3`) | 4-tool chat preset; not for coding |
| `dsh-presets-plan-native-act-ptc@0.1.4` | yes (`>=0.2.2-rc.1 <0.3`) | plan phase does not block writes (self-declared) |
| `dsh-preset-codex@0.4.2` | yes (`>=0.2.2-rc.2`) | high-quality Communicating/Reporting text; Craft borrows from it |
| `dsh-plan-workspace@0.1.0` | unguarded (no engines) | best hard-gate approach (`ctx.tools.guard`); shell still writable |
| `dsh-preset-deep@0.1.5` | unguarded; npm package refuses desktop | excellent Chinese contract text; **zero effect data** |
| routing-suite (7k★) / anchored-standard (3.7k★) / v4-flash-godmode (444★) | **no** | legacy `~/.dsh/.agent-presets` install; first two frozen/abandoned, router-standard path is dead code (PR #220) |

## Verification plan

No model A/B was run for Craft. Within-group SD of a single preset is ≈ 3 points, so a single comparison cannot decide anything. To evaluate:

1. Fix 3 task types (feature / bug fix / small refactor), same repo, same model and effort.
2. Run standard 3× and Craft 3×; record: plan/clarify before acting, turn count, tool calls, rework count, final answer length, verification command present, unverified claims.
3. Judge only two signals: **is there a plan before edits**, and **is the final answer self-contained and verifiable**.
4. Mechanism check: first turn of the session JSONL should not open with `let me`-style immediate action.

## Limits

- The only measured `deepseek-v4.1-flash` run found is routing-suite PR #220 (n=1/group); most Flash data comes from V4-Flash, and V4 Pro data cannot be transferred (V4 Pro retired 2026-09-14 and routes to V4.1-Flash).
- Measured environments are all ≤ DSH 0.2.2-rc.1; this bundle targets 0.2.2-rc.5.
- How the provider maps `reasoningEffort` is unverified (official model card is an integer 1–100; DSH exposes none/low/high/max).
- Persona text costs ~1k tokens per request; move long sections into skills if cost matters.

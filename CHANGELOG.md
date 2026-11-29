# Changelog

All notable changes to `dsh-craft` are recorded here. Versions are the bundle/package versions declared in `package.json`; GitHub tags use `v<version>`.

## [Unreleased]

## [0.3.0] - 2026-11-29

### Changed

- **Skills upgraded to contract v2** (see `docs/SKILL-SPEC.md`): every `SKILL.md` now carries frontmatter metadata (`version: 2`, `craft: true`) and a single machine-readable YAML block that is the only source of truth for gates, steps and done criteria. The prose gate table, execution flow and exit checklist must match it by ID, order and count.
- All six skills rewritten for executability: observable gate checks (`path:line`, command output, counts, diffs), per-step pass conditions and artifacts, explicit stop rules, failure enums (`STOP_AND_REPORT` / `ASK_USER` / `RETRY_ONCE` / `FALLBACK`), output templates and anti-examples. Key additions include Chesterton's Fence evidence gate (`docs-first`), one-round questioning limit (`scope-clarify`), tried falsification command (`design-first`), first-frame stack + assumption gates (`root-cause`), per-hunk diff and error-path verification (`verify-loop`), and an uncompressible-risk gate (`human-readable`).
- `scripts/validate.mjs` now enforces the v2 contract: required sections in order, ID/count agreement between YAML and prose, gate/step/done minimums, enum values, one YAML block, frontmatter metadata, and the 12 KB / 260-line budget.

## [0.2.1] - 2026-11-29

### Fixed

- **Restored official Standard capabilities in the Craft preset.** The lean tool surface dropped user-visible features; these rows are back: `command-goal` + `tool-goal` (the `/goal` command and goal bar), `tool-schedule`, the `delegation` group (`tool-subagent-control`, `tool-subagent`, `tool-subagent-fork`, `workflow-ptc`, `tool-workflow`), `tool-office`, and `tool-plugin-manager`. Craft now matches the official Standard preset apart from persona, plan-mode text, search provider, and the omitted `tool-plugin-market` (disabled upstream anyway).
- Removed the `customSkillDirs` `!!js` expression from the `skill-filesystem` row: it resolved relative to the linked bundle and could fail preset activation. `dsh-doc` is now documented as a copy-to-`~/.dsh/skills` step instead.
- `tool-todo` uses `allowParallelInProgress: true`, matching Standard.

### Changed

- Web search provider: when `DSH_INSTALL_DIR` is unavailable, look for the harness `undici` copy through `process.resourcesPath` before falling back to the platform `fetch`.

## [0.2.0] - 2026-11-29

### Added

- **Keyless web search provider** (`lib/web-search.js`, provider id `craft`) for `ctx.web`: Bing RSS backend with Bing HTML fallback, optional Brave Search API and SearXNG backends, in-memory result cache, proxy support through undici `ProxyAgent`.
- The bundle patch now mounts the provider and pins `web.searchProvider: craft`, replacing the built-in DeepSeek-backed search path that fails with HTTP 401 when the DeepSeek credential is invalid.
- `scripts/test-search.mjs` network smoke test, and provider wiring checks in `scripts/validate.mjs` / CI.
- README section documenting search configuration, verification, and limits.

### Changed

- Version bumped to 0.2.0; package exports `./web-search`.

## [0.1.0] - 2026-11-29

### Added

- Initial Craft preset (`craft`): plan-first persona with build/fix classification, planning budget and convergence, human-readable output contract, and development discipline.
- Rebuilt plan mode with a falsification section and an 8/12-step convergence budget; compaction with tool-result pruning.
- Six on-demand skills: `docs-first`, `scope-clarify`, `design-first`, `root-cause`, `verify-loop`, `human-readable`.
- Bundle manifest, localized metadata, detail document, research notes, and structural validation script.

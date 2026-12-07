<div align="center">
  <h1>@devcxl/opencode-cabbage</h1>
  <p>A lean full-lifecycle development plugin for OpenCode v2.3+ — 4 core agents, 8 flow skills, 7 <code>/flow-*</code> commands, GitHub Issues single task ledger, living specs (<code>docs/specs/</code>), and native <code>/goal</code> integration.</p>
  <p>
    <a href="https://github.com/devcxl/opencode-cabbage/actions/workflows/ci.yml"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
    <a href="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-draft.yml"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-draft.yml/badge.svg?branch=main" alt="Release"></a>
    <a href="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-publish.yml"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-publish.yml/badge.svg?branch=main" alt="Publish to npm"></a>
    <a href="https://www.npmjs.com/package/@devcxl/opencode-cabbage"><img src="https://img.shields.io/npm/v/@devcxl/opencode-cabbage" alt="npm version"></a>
    <a href="https://www.npmjs.com/package/@devcxl/opencode-cabbage"><img src="https://img.shields.io/npm/dm/@devcxl/opencode-cabbage" alt="npm downloads"></a>
    <a href="https://devcxl.github.io/opencode-cabbage"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/pages.yml/badge.svg?branch=main" alt="GitHub Pages"></a>
  </p>
  <p>English | <a href="README.zh.md">简体中文</a></p>
</div>

---

## Requirements

- **OpenCode v2.3+** (tested with `@opencode/plugin@^2.3.2`; OpenCode v1 users should stay on `1.x`)
- **Node.js >= 24**
- **`gh` CLI** authenticated with GitHub

## Installation

```bash
opencode plugin add @devcxl/opencode-cabbage
```

Restart OpenCode or run `opencode reload`. The plugin injects **7 `/flow-*` slash commands**, **8 flow skills** (loaded directly from the read-only package directory), and **4 core agents** with zero custom runtime tools:

- **Native `/goal` integration**: Autonomous multi-round execution uses OpenCode's built-in `/goal` (`/goal pause|resume|clear`). Cabbage reads `opencode.goal` RPC state to inject workflow bootstrap and root `CONTEXT.md` without running a competing loop.
- **Native `/review` preserved**: Quick local diff reviews stay on OpenCode's built-in `/review`; dual-axis PR review, independent Flow verification, and merge live at `/flow-review`.
- **Single task ledger**: Feature flows track progress exclusively in GitHub Parent/Sub Issues—no local task Markdown, `DAG.md`, or `.cabbage/` change records.

## Commands & Skills

| Command | Skill | Purpose |
|---------|-------|---------|
| `/flow-setup` | `flow-setup` | Probe environment and confirm root `AGENTS.md` Project Profile |
| `/flow-requirements` | `flow-requirements` | Fog-of-war grilling → PRD (`docs/prd/`) + GitHub Parent Issue |
| `/flow-design` | `flow-design` | Living spec (`docs/specs/`) + `Testing Decisions` + ADR + semantic sync |
| `/flow-tasks` | `flow-tasks` | Tracer-bullet vertical slices → GitHub Sub Issues |
| `/flow-code` | `flow-code` | Worktree coding + unified behavior TDD (`RED→GREEN`) → PR |
| `/flow-review` | `flow-review` | Dual-axis PR review + independent Flow acceptance verification + merge |
| `/flow-release` | `flow-release` | ⚠️ Manual only: version bump → Release PR → tag → GitHub Actions |
| *(on-demand)* | `flow-research` | Source-tiered fact-checking & counter-evidence → `docs/dev/research/` |

## Core Agents (4)

| Agent | Mode | Permissions | Role |
|-------|------|-------------|------|
| `@dev-lifecycle` | `primary` | Full `bash` (orchestrator writes) | Scenario dispatch, stage gates, worktree/PR/CI/merge |
| `@architect` | `subagent` | Read-only `git`; `edit: docs/**` | Living specs, ADR, Design Amendment, Task Plan, research |
| `@developer` | `subagent` | Profile test/regression prefix + local `git add/commit`; `edit: .worktree/**` | Tech-stack-agnostic TDD implementation |
| `@reviewer` | `subagent` | Read-only `git`/`gh` + Profile test/regression prefix; `edit: deny` | Dual-axis PR review & fresh-context Flow acceptance |

## Quick Start

```bash
# 1. Install
opencode plugin add @devcxl/opencode-cabbage

# 2. In OpenCode
# /flow-setup → /flow-requirements → @dev-lifecycle (optionally with /goal)
```

## Architecture

```text
src/
├── index.ts                  # Default export (Plugin.define)
├── plugin.ts                 # Plugin definition & package root wiring
├── plugin/
│   ├── server.ts             # setup(ctx): skill/command/agent transforms & context hook
│   ├── builtin-goal.ts       # OpenCode v2.3 opencode.goal RPC reader
│   ├── commands.ts           # /flow-* command loader
│   ├── skills.ts             # Direct read-only skill loader
│   ├── prompts.ts            # Instance-scoped prompt/bootstrap loader
│   ├── agents.ts             # Agent loader + hardened V2 permission renderer
│   ├── shell.ts              # Non-interactive git shell env
│   └── prompt-lint.ts        # Dev-time asset linter (excluded from npm tarball)
└── kernel/
    ├── context.ts            # Root CONTEXT.md discovery/injection (mtime cache)
    ├── profile.ts            # AGENTS.md Project Profile parser
    └── permission.ts         # Last-match-wins permission matcher

assets/
├── commands/                 # 7 /flow-* slash commands
├── skills/                   # 8 compact single-layer skills
├── agents/                   # 4 core agent definitions
└── prompts/                  # bootstrap.md
```

## Documentation

| Document | Link |
|----------|------|
| Quick Start | [docs/guides/quickstart.md](docs/guides/quickstart.md) |
| Configuration Guide | [docs/guides/configuration.md](docs/guides/configuration.md) |
| Usage Guide | [docs/guides/usage.md](docs/guides/usage.md) |
| Architecture Overview | [docs/guides/architecture.md](docs/guides/architecture.md) |
| Contributing Guide | [docs/dev/guides/contributing.md](docs/dev/guides/contributing.md) |

## License

MIT

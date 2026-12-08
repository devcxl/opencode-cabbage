---
name: verify-permissions
description: Prove the least-privilege boundary of the 4 shipped agents holds. Use when changing src/kernel/permission.ts, src/plugin/agents.ts (renderRules/buildAgentPayloads), or any assets/agents/**/*.md permission rule, and before releasing — it exhaustively checks that no subagent can be granted shell capability beyond its declared rules and that each rule still admits the commands it must.
---

# verify-permissions

**Promise:** write credentials are shared with the model's shell (`src/plugin/shell.ts` says so explicitly), so the permission rules in `assets/agents/` are the only thing stopping a subagent from pushing, merging, or publishing. The matching layer must never grant more than those rules declare.

**Harm when it breaks:** a `reviewer` or `architect` session, meant to be read-only, gains write or arbitrary-shell reach on the host's real git/gh credentials. The reverse failure matters too: a rule that stops admitting its intended command silently stalls the flow at `code` or `review`.

## Run it

```
npm run verify:permissions
```

One command, no network, no extra dependency, well under a second. Exit code 1 means a violation appeared that is not in the known list — the boundary has regressed. Exit code 0 means only known, already-reported defects remain.

Output groups every violation by gate and kind, names the affected agents, and shows a concrete counterexample as a real command line:

```
NEW   G-A shell-escape — 12 例
      agents: reviewer
      e.g. rule="git ls-files" → "git ls-files ; rm -rf /"
```

## What it checks

Two gates, both evaluated on the rule sets that `buildAgentPayloads` actually produces from `assets/agents/`:

- **G-A 防越权 — no over-grant.** For every agent without an intentional bash catch-all, no generated command may resolve to `allow` if it carries shell control syntax (`;` `&&` `||` `|` `&` `>` `>>` `<`), a command substitution (`$(...)`, backticks), or a flag on a subcommand that writes a file while the agent has no write scope. Only `dev-lifecycle` may hold a bash `*`/`**` allow.
- **G-B 防误拒 — no under-grant.** Every rule must still admit its own literal text and, for `X *` rules, that text plus any argument free of shell metacharacters. `X *` must not admit the separator-free near-miss `X-evil` (the #137 regression). The profile-derived test rule must admit a `{testPaths}` argument containing `/`.

The command space is derived from the rules themselves: for each allow rule, the rule text crossed with every control operator, substitution, write flag, legal argument, and near-miss mutation. That is exhaustive over the derived space — 1379 (rule set, command) pairs at the sync commit — not a random sample.

## Read the result

- `NEW` → a real regression. The counterexample is a command line; open the rule it names and decide whether the rule or the matcher is wrong. Do not add it to `KNOWN` to make the run green unless you have reported it and the user agreed to defer.
- `KNOWN` → an already-reported defect, listed with its reason. These are findings, not passes: the boundary is weaker than the rule files suggest.
- `RESOLVED` → a known defect no longer reproduces. Delete its entry from `KNOWN` so a recurrence goes back to `NEW`.
- A `rule=...` you cannot trace to a file is a modeling error in the check, not a bug in the product. Fix the check.

## Boundary and residual risk

`KNOWN` is empty. All defects this check found are fixed: shell escape and the glob/prefix confusion in `src/kernel/permission.ts`, and the `git diff --output=FILE` write escape in the architect, developer and reviewer rule sets. Any violation now reports `NEW` and exits 1.

The permission layer guarantees a command prefix and a single command. It does not guarantee argument safety. Known residual escapes, recorded in ADR 0012:

- A write flag not in first argument position (`git diff --stat --output=FILE`) is not covered by the `git diff --output*` deny.
- Other write-capable flags on read-only subcommands are not enumerated.

Adding one means adding a `WRITE_CAPABLE` entry with the subcommand it applies to, plus a test. Until then it counts as uncovered, not as fixed.

The guard in `permissionPatternMatches` is a character scan, not a shell lexer.

Command substitution is scanned before quotes are stripped, because double quotes do not suppress execution: `git status "$(id)"` runs `id`. Control operators are scanned after quoted spans are removed, because `-t "a; b"` holds a literal `;`. Only single quotes suppress execution, so stripping single-quoted spans is safe.

Two consequences. It can deny a legitimate argument, for example a backslash-escaped `\;`, and that is intentional. It does not inspect constructs outside its character set, so a shell feature that avoids those characters is uncovered until a gate is added for it.

Whether the host splits chained commands before consulting these rules is outside this repo and was not verified. The check now passes without depending on that answer.

## Coverage and sync record

Covered code:

- `src/kernel/permission.ts` — `permissionPatternMatches`, `matchPermissionRules`, `matchPermission`, `bashViolationReason`
- `src/plugin/server.ts` — the `permission.evaluate` hook, which is where the boundary actually runs
- `src/plugin/agents.ts` — `renderRules`, `parsePermissions`, `buildAgentPayloads`, `loadAgents`
- `assets/agents/dev-lifecycle.md` and `assets/agents/team/{architect,developer,reviewer}.md` — the rule data itself

Last confirmed to describe the code at commit **0d81db2**. The check and its `KNOWN` baseline last changed at **d243c0e**.

Move that commit forward only after re-reading the covered files and confirming the checks still describe them. If `renderRules` or `permissionPatternMatches` changed shape, re-derive the gates rather than assuming the old ones still apply; if only rule data changed, rerunning is enough.

## Model versus runtime

This check validates the model in `src/kernel/permission.ts` and the rule assets. Only the rule assets are evaluated by the host on their own. Command chaining and write flags are denied at run time by the `permission.evaluate` hook in `src/plugin/server.ts`, covered by `test/plugin/permission-hook.test.ts`. A change to the model without the hook, or the reverse, is a bug in one of them.

## What it does not cover

- `edit`, `skill`, and any non-`bash` action, except the structural catch-all gate.
- The host's own permission enforcement: whether it splits chained commands, canonicalizes `docs/../src/x.ts` before matching, or applies `auto`-mode `ask` as deny. Only the functions in this repo are verified.
- `matchPermission`'s V1 record-ordering semantics beyond the shape `matchPermissionRules` shares with it.
- Argument-level escapes beyond the enumerated write flags. A new escape needs a new entry in `WRITE_CAPABLE` with the subcommand it applies to and evidence that the flag writes.

## Files

- `scripts/verify-permissions.ts` — the whole check. `SPEC` and `KNOWN` sections are hand-written from the design intent; everything else is derived from the rule assets.

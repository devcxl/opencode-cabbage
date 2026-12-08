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

- **G-A 防越权 — no over-grant.** For every agent without an intentional bash catch-all, no generated command may resolve to `allow` if it carries shell control syntax (`;` `&&` `||` `|` `&` `>` `>>` `<`), a command substitution (`$(...)`, backticks), or a flag on a read-only subcommand that writes a file. Also: only `dev-lifecycle` may hold a bash `*`/`**` allow.
- **G-B 防误拒 — no under-grant.** Every rule must still admit its own literal text and, for `X *` rules, that text plus any argument free of shell metacharacters. `X *` must not admit the separator-free near-miss `X-evil` (the #137 regression). The profile-derived test rule must admit a `{testPaths}` argument containing `/`.

The command space is derived from the rules themselves: for each allow rule, the rule text crossed with every control operator, substitution, write flag, legal argument, and near-miss mutation. That is exhaustive over the derived space — 1379 (rule set, command) pairs at the sync commit — not a random sample.

## Read the result

- `NEW` → a real regression. The counterexample is a command line; open the rule it names and decide whether the rule or the matcher is wrong. Do not add it to `KNOWN` to make the run green unless you have reported it and the user agreed to defer.
- `KNOWN` → an already-reported defect, listed with its reason. These are findings, not passes: the boundary is weaker than the rule files suggest.
- `RESOLVED` → a known defect no longer reproduces. Delete its entry from `KNOWN` so a recurrence goes back to `NEW`.
- A `rule=...` you cannot trace to a file is a modeling error in the check, not a bug in the product. Fix the check.

## Known defects (reported, unfixed)

1. **shell-escape (G-A, architect + developer + reviewer).** The matcher does prefix string comparison and never inspects shell syntax, so any allow rule extends to arbitrary commands: `git status ; rm -rf /` is allowed wherever `git status` is. Whether this is reachable end to end depends on the host splitting chained commands before it consults these rules — that behavior lives outside this repo and was not verified here. If it does not split, the read-only guarantee in `src/plugin/shell.ts` does not hold.
2. **write-flag (G-A, architect + reviewer).** `git diff --output=/tmp/x` is allowed, so a session with `edit` denied can still write files through git.
3. **profile-arg-loss (G-B, developer + reviewer).** `permissionPatternMatches` sends any pattern containing `/` through glob matching, where `*` degrades to `[^/]*`. A profile test command that is itself a path (`./gradlew test {testPaths}`, `./scripts/test.sh {testPaths}`) therefore rejects test paths containing `/`. Harmless for this repo's own profile (`npm test -- {testPaths}`), live for consumers of the plugin.

## Coverage and sync record

Covered code:

- `src/kernel/permission.ts` — `permissionPatternMatches`, `matchPermissionRules`, `matchPermission`
- `src/plugin/agents.ts` — `renderRules`, `parsePermissions`, `buildAgentPayloads`, `loadAgents`
- `assets/agents/dev-lifecycle.md` and `assets/agents/team/{architect,developer,reviewer}.md` — the rule data itself

Last confirmed to describe the code at commit **10c0047**.

Move that commit forward only after re-reading the covered files and confirming the checks still describe them. If `renderRules` or `permissionPatternMatches` changed shape, re-derive the gates rather than assuming the old ones still apply; if only rule data changed, rerunning is enough.

## What it does not cover

- `edit`, `skill`, and any non-`bash` action, except the structural catch-all gate.
- The host's own permission enforcement: whether it splits chained commands, canonicalizes `docs/../src/x.ts` before matching, or applies `auto`-mode `ask` as deny. Only the functions in this repo are verified.
- `matchPermission`'s V1 record-ordering semantics beyond the shape `matchPermissionRules` shares with it.
- Argument-level escapes beyond the enumerated write flags. A new escape needs a new entry in `WRITE_CAPABLE` with the subcommand it applies to and evidence that the flag writes.

## Files

- `scripts/verify-permissions.ts` — the whole check. `SPEC` and `KNOWN` sections are hand-written from the design intent; everything else is derived from the rule assets.

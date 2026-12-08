# ADR 0012: Permission 匹配边界与命令语义

**状态:** Accepted（2026-11-26）
**关联:** ADR 0011（薄内核）；`src/plugin/shell.ts` 的凭据共享取舍；`/skill:verify-permissions`

## 背景

`src/plugin/shell.ts` 明确写明：写操作与模型 shell 共享宿主 `gh`/`git` 凭据，因此写操作只能靠 permission 规则收敛。这使 `src/kernel/permission.ts` 成为唯一安全边界。

该边界此前有两个缺陷，均由 `.pi/skills/verify-permissions` 的穷举检查发现：

1. **语义靠 pattern 形状反推。** 匹配器用「resource 里有没有 `/`」判断是路径规则还是命令规则。bash 规则一旦自身含路径（`./scripts/test.sh *`）就走 glob，`*` 退化为 `[^/]*`，含 `/` 的 `{testPaths}` 被误拒。任何以路径形式声明测试命令的项目都会卡在编码或审查阶段。
2. **前缀匹配不拒绝 shell 控制语法。** `git status ; rm -rf /` 命中 `git status *`，子 agent 可把任一只读命令拼接成任意命令。

另有第三类，性质不同：**参数级逃逸**。`git diff --output=FILE` 不含控制符号，且命令前缀完全合法，却会写文件，使 `edit: deny` 的只读角色仍能写任意路径。

## 决策

- **语义由 action 决定，不由 pattern 内容推断。** `bash` 恒为前缀语义；`edit`/`read`/`skill` 恒为 glob。`*` 保持全动作 catch-all。
- **bash 规则只匹配单条命令。** 匹配入口 fail-closed：除 catch-all `*` 外，含 `; & | < > \` $ ( 换行` 的命令不匹配任何规则。先剥离单双引号片段，避免误拒 `-t "a; b"` 这类合法参数。
- **编排器保留组合命令能力。** `dev-lifecycle` 持有 `bash: *` allow，不受单命令约束，否则 `cd x && npm test` 这类正常编排会失效。
- **参数级逃逸按清单止血，不做通用 argv 规约。** 已证实的一类（`git diff --output`）在 architect 与 reviewer 规则集末尾追加 deny，靠 last-match-wins 覆盖前序 allow。
- **权限声明必须显式。** `mode: primary` 的 agent 必须声明 `bash`/`edit`/`skill` 三类动作，由 `prompt-lint` 的 `primary-missing-action` 在 CI 拦截。

## 边界（本次明示）

本插件的权限层只保证 **命令前缀 + 单条命令**，不保证 **参数安全**。已知残余逃逸包括：

- 参数顺序改变后的写标志（`git diff --stat --output=FILE`）不被 `git diff --output*` 覆盖。
- 只读子命令的其他写副作用参数未穷举。

新增一类须同时补验证器 `WRITE_CAPABLE` 条目与对抗用例，否则视为未覆盖而非已修复。

`permissionPatternMatches` 的引号剥离是近似处理，不是完整 shell 词法分析。遇到嵌套引号或转义时偏保守（拒绝），失败方向安全，但可能拒绝含复杂引号的合法参数。

## 备选方案

| 方案 | 说明 | 否决理由 |
|------|------|----------|
| 在规则资产里为每种控制语法追加 deny | 不改代码 | 组合爆炸，且任何新规则都可能漏 |
| 引入 per-subcommand 的 argv 白名单 | 根治参数级逃逸 | 等于重写一个 shell 参数规约器，超出薄内核边界 |
| 移除 bash 白名单，一律走 `ask` | 最简单 | 自动流程会被反复打断，违背无人值守目标 |
| 依赖宿主切分链式命令 | 零成本 | 宿主行为不在本仓库，且无法在此验证；fail-closed 不依赖它 |

## 后果

- 正向：bash 语义与文档一致，路径形式的测试命令不再被误拒；子 agent 失去命令拼接能力，安全边界不再依赖宿主是否切分命令。
- 正向：三类已发现缺陷全部由 `verify:permissions` 覆盖，检查已接入 CI。
- 负向：含未引用控制符号的合法参数会被拒绝（如 `npm test -- -t a;b`）。这是有意的保守取舍。
- 负向：参数级逃逸仍需逐类登记。残余清单写在验证器的 `WRITE_CAPABLE` 与本节，属于可追踪的技术债，不是未知风险。

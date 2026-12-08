# ADR 0013: 权限的运行时执行点是 permission.evaluate 钩子

**状态:** Accepted（2026-11-26）
**关联:** ADR 0012（匹配语义与命令边界）；ADR 0011（薄内核）
**更正:** ADR 0012 把 `src/kernel/permission.ts` 当作权限边界，该函数的运行时调用者并不存在

## 背景

ADR 0012 的安全结论建立在一个未核实的假设上：修改 `src/kernel/permission.ts` 的匹配逻辑会改变实际拦截行为。

核实结果是否定的。`kernel/permission.ts` 的唯一 import 者是 `src/plugin/prompt-lint.ts`，即开发期资产 lint。运行时的判定由 OpenCode 宿主按 agent 的 `permissions` 规则集完成，插件不参与。因此 ADR 0012 的两处改动只改善了校验模型与资产 lint，对线上拦截能力为零。规则资产里的 deny 条目是当时唯一真正生效的部分。

宿主提供 `PermissionDomain`：

```ts
const evaluate: PermissionEvaluation  // sessionID, agent?, action, resources[], effect, message?
effect 与 message 可写
```

## 决策

- 注册 `ctx.permission.hook("evaluate")`，对 `action === "bash"` 且 `agent !== "dev-lifecycle"` 的判定追加检查：任一 resource 命中 `bashViolationReason` 就把 `effect` 改为 `deny`，并写入 `message`。
- `bashViolationReason` 归入 `kernel/permission.ts`，与匹配器共用同一套判定，避免两处规则漂移。
- 宿主缺少 `permission` 域时降级为告警，不中断 setup。此时只剩规则集前缀匹配与资产 deny 条目兜底。
- `kernel/permission.ts` 的定位明确为**校验模型**：它供 lint 与 `verify:permissions` 判断资产是否符合设计语义，不承担运行时执行。

## 未验证的前提

以下三点只能在一台真实 OpenCode 上确认，本仓库的测试替身无法回答：

1. 宿主是否在每次 bash 判定前调用 `evaluate`。
2. `resources` 是否携带原始命令行（未被预先切分）。若已被切分，命令拼接检查成为空转，`--output` 检查仍按 token 生效。
3. `effect` 的写入是否被宿主采纳，以及 `deny` 是否优先于交互批准。

在这三点确认之前，本 ADR 的防护效果按「已实现、未实证」计。

## 备选方案

| 方案 | 说明 | 否决理由 |
|------|------|----------|
| 只用规则资产表达边界 | 不改代码 | 前缀匹配无法表达「`;` 出现在中间」与「写标志在第 3 个参数」，事实上有洞 |
| 用自定义工具包装 bash | 拦截后自行执行 | 违背零自建运行时工具（ADR 0011），并重复宿主职责 |
| 收回子 agent 的 bash 权限 | 只给编排器 | 编码与审查阶段无法跑测试，流程坏死 |
| 依赖宿主自行切分命令 | 零成本 | 宿主行为不可验证，且不解决写标志问题 |

## 后果

- 正向：命令边界有实际执行点，不再依赖宿主是否切分命令；写标志检查覆盖任意参数位置。
- 正向：`kernel/permission.ts` 与运行时职责分离清晰，lint 与验证器的结论仍可追溯到同一份判定。
- 负向：多出一条运行时依赖，宿主 API 变动会影响拦截能力。降级路径有告警，不会静默。
- 负向：`--output` 仍是枚举，只是从「第一个参数」扩到「任意参数」。新增写标志需改 `WRITE_ARGUMENT` 并补测试。

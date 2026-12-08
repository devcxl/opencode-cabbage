# ADR 0014: 权限动作名以宿主实现为准，agent 规则集按内置模板自包含

**状态:** Accepted（2026-11-26）
**关联:** ADR 0013（运行时执行点）；ADR 0012（匹配语义）
**更正:** 本仓库此前把命令动作写成 `bash`，并把 agent 规则当作对全局策略的补充

## 背景

`dev-lifecycle` 与三个子 agent 在真实 OpenCode 上反复弹权限确认。实测 `opencode v2.4.5` 的 `debug agents --standalone` 与二进制内的判定函数后，得到三条与会话假设相冲突的事实：

1. **命令动作名是 `shell`，不是 `bash`。** 内置 agent 的动作集合为 `read/edit/glob/grep/shell/subagent/skill/question/webfetch/websearch/external_directory/browser`。`bash` 不是有效动作，仓库里的命令规则全部未绑定。
2. **未命中即 `ask`。** `qZ` 在规则集无命中时返回 `{action, resource:"*", effect:"ask"}`，不是放行。因此任何未声明的动作都会弹窗。
3. **agent 级规则集是自包含的。** 内置 agent 第一条规则就是 `{action:"*", resource:"*", effect:"allow"}`，说明它们不依赖全局策略补充。全局策略只提供 `* * allow` 之外的收窄。

匹配实现为 `Jp`（同一 action+resource 取最后命中）+ `wo`（多 resource 聚合时 deny > ask > allow）。resource 是 glob，`*` 跨 `/`，`X *` 编译为 `X( .*)?` 同时匹配 `X` 本身。

## 决策

- 命令动作统一写 `shell`。`bash` 保留为历史别名，避免旧配置静默失效。
- 规则集按内置模板自包含：`* * allow` → `.env` 读取 ask → `* * deny` → 逐动作 allow。
- 主编排器（`dev-lifecycle`）只保留 `build` 的形态：`* * allow` 加 `.env` ask，不设 deny 重置。
- 子 agent 在重置后显式放行 `read`/`glob`/`grep`/`webfetch`/`websearch`，禁止 `subagent`，再叠各自的 `shell`/`edit`/`skill` 白名单。
- 校验模型同步：`action: "*"` 对所有动作生效，resource 改成宿主同款 glob（含 `X *` 的空格可选语义）。

## 后果

- 正向：命令白名单首次真正绑定；未声明的只读动作不再弹窗。
- 正向：`opencode debug agents --standalone` 可直接核对解析结果，成为新的验证面。
- 负向：子 agent 未显式放行的动作（`question`、`todowrite`、`browser`）被 deny。需要时再加。
- 负向：`.env` 读取会产生一次询问，与内置 agent 行为一致，属有意保留。

## 验证方式

```
opencode debug agents --standalone | jq '.[] | select(.id=="architect") | .permissions'
```

四个 agent 的动作集合应为 `*`/`read`/`glob`/`grep`/`webfetch`/`websearch`/`subagent`/`shell`/`edit`/`skill`，且命令规则一律挂在 `shell` 下。

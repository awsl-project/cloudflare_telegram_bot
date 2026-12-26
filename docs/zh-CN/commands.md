[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/commands.md) · 简体中文

# Webhook 命令

进入「我的 Bot → 选择机器人 → 命令」。成员主动发出已启用的斜杠命令时，机器人会请求对应的 HTTPS 地址。AI 助手无法调用这些地址。每个命令列表最多有 99 个自定义命令。名称符合 `[a-z0-9_]{1,32}`，填写时省略开头的斜杠。`start` 和 `ping` 为保留名称。

![编辑 release 命令](../images/commands-zh-CN.png)

## GET 示例

将示例域名换成自己管理的服务。下方每个示例都是 `commands` 数组中的一项。若接口返回 `{"result":"v0.1.0"}`，发送 `/release` 就会收到 `v0.1.0`。

```json
{
  "command": "release",
  "description": "Latest release",
  "enabled": true,
  "method": "GET",
  "url": "https://api.example.org/release",
  "passArgs": false,
  "path": "$.result",
  "reply": "text"
}
```

## POST 示例

发送 `/docs webhooks` 时，请求体为 `{"query":"webhooks","source":"docs"}`。机器人会取出第一项结果的标题。

```json
{
  "command": "docs",
  "description": "Find a guide",
  "enabled": true,
  "url": "https://api.example.org/search",
  "method": "POST",
  "passArgs": true,
  "headers": { "Accept": "application/json" },
  "body": { "query": "{{args}}", "source": "{{command}}" },
  "path": "$.items[0].title",
  "reply": "text"
}
```

| 字段 | 行为 |
| --- | --- |
| `passArgs` | 默认关闭。开启后，GET 将非空参数放进 `args`。POST 未设置模板时发送 `{"command":"docs","args":"webhooks"}`。 |
| `body`、`headers` | POST 在编码 JSON 前替换嵌套字符串中的占位符。关闭参数转发时，`{{args}}` 为空字符串。请求头只接受非敏感的 ASCII 值。 |
| `path` | 纯文本留空。JSON 路径支持 `$`、点号键名、带引号的方括号键名和数字索引。结果须为字符串、数字或布尔值。 |
| `reply` | `text` 返回文字。选择 `photo` 时接口应返回公开 HTTPS 图片地址，Telegram 发送图片，Discord 以文字发送地址。 |

能使用命令的成员都能触发请求。请使用可信、适合公开调用的服务。管理员可读取完整命令配置，地址、请求头和请求体都不要放凭据。Worker 会尝试遮盖参数中的常见敏感信息，不会自动附加发送者或群信息。请求超时 10 秒，不跟随重定向，响应上限为 256 KiB。

## 保存与同步

Telegram 保存到 D1 后立即更新菜单。`/start` 列出已启用命令。删除所有自定义命令后菜单只保留 `/start`，仍能使用 `/ping`。Discord 保存后[每个 Bot 手动同步一次](bots.md)，无需逐个服务器操作。没有配置频道也可以同步私聊菜单。

控制台确认同步时附加 `&reset=1`。Discord 将 `/ping` 和已启用的自定义命令发布到[服务器和 Bot 私聊](https://docs.discord.com/developers/interactions/application-commands#interaction-contexts)（`contexts: [0, 1]`）。`/ask` 仅限服务器（`[0]`），启用了 AI 问答的频道才能调用内置答疑。Worker 先回读全局命令的名称、类型和范围，再清空已配置服务器的独立菜单并逐一验证。未配置服务器的独立菜单保持原样。API 请求省略 `reset=1` 时仅更新全局命令，不清理服务器菜单。

Telegram 先更新默认菜单，再移除通用、中文和英文的私聊、群聊、管理员及本 Bot 已配置群的菜单覆盖。其他语言、指定成员和未配置聊天的专属菜单保留。清理失败时可能已有部分范围更新，检查权限后可重试。普通保存、初始化和未带该参数的同步请求不执行额外清理。

自动化管理时先读取 `GET /api/commands?bot=<id>`，再向同一地址 PUT 当前 `version` 和**完整的** `commands` 数组。ID 填 Telegram Bot 数字 ID 或 `GET /api/summary` 返回的 `services.discordBots[].key`。Discord Bot 的标识统一为 `discord:<应用 ID>`。返回 409 表示配置已变化，请重新读取。Telegram 返回 `synced: false` 表示保存成功但同步失败，可点击「同步菜单」或调用 `POST /api/commands/sync?bot=<id>`。Discord 使用 `POST /api/discord/sync?bot=<id>`。参见[接口认证](development.md)。

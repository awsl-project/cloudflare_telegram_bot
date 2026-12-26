[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/bots.md) · 简体中文

# 接入 Telegram 和 Discord

先选一个测试群或频道。`/ping` 能收到回复，说明命令链路正常。读取普通消息、删除消息和限制成员还需要相应权限。

## Telegram

1. 向 [BotFather](https://t.me/BotFather) 创建机器人。在「我的 Bot → 添加 Telegram Bot」填写 Token 并保存，控制台会查询机器人身份。
2. 从正式域名进入「连接状态 → 初始化机器人」。这一步会注册 Webhook、同步命令菜单，并尝试解除已关闭验证的群中遗留的验证禁言。点击「查询状态」，再私聊发送 `/ping` 和 `/start`。
3. 把机器人加入群聊。在「群组」中添加带负号的群 ID。在 Bot 的「默认规则」里配置共用规则，再到个别群修改有差异的开关和文案。恢复「跟随 Bot」后，这一项会继续随默认规则更新。
4. 在群中试发 `/ping@机器人用户名`。若收不到普通消息，请检查 [Telegram 隐私模式](https://core.telegram.org/bots/faq)。可将 Bot 设为管理员，或通过 BotFather 关闭隐私模式后重新加群。按需授予删除消息和限制成员权限。

「已启用」只统计至少开启一项实际生效功能的群。没添加的群、全部关闭的群，只要 Telegram 把命令交给机器人，仍能使用已启用的命令。机器人处理新收到的文字和媒体说明，不导入过去的聊天记录，也不分析图片。

群昵称在控制台内共享，清空昵称后恢复平台群名。点击「更新群名」可以立即刷新。修改昵称不会改动 Telegram 群名。

## 超级群组入群验证

授予机器人限制成员的权限。欢迎和验证都开启时，超级群组优先验证。机器人先禁言新成员，再发送仅本人可用的验证按钮。入群事件有可能晚于第一条发言送达。发送按钮失败时，机器人会尝试恢复默认权限。

D1 按 Bot、群和成员保存最新验证。退群或人工调整限制会使旧验证失效。验证禁言不会定时自动解除。停用后请检查待验证成员，必要时再次「初始化机器人」。提示被删或权限恢复失败时需人工处理。普通欢迎、验证提示、验证成功三条文案各保留一个 `{user}`。

## Discord

邀请应用时勾选 `bot` 和 `applications.commands`，允许查看频道、发送消息和读取历史。需要执行审核删除时再授予「管理消息」。聊天记录和审核需要开启 **Message Content Intent**。

1. 在「我的 Bot → 添加 Discord Bot」填写 Token。可沿用已有机器人的 Token。选择一种[交互接收方式](https://docs.discord.com/developers/interactions/receiving-and-responding)。
2. 填写服务器 ID 和频道 ID。按频道分别开启「斜杠命令」「聊天记录」「广告审核」。要用命令就需要单独打开该频道的命令开关。私信不参与处理。
3. 点击「检查连接」，进入「管理 Discord 命令」同步菜单，然后在已启用的频道测试 `/ping`。

| 方式 | 配置 |
| --- | --- |
| Gateway | 公钥留空。切换时清空 Discord 中原来的 Interactions Endpoint URL。Durable Object 维持出站 WebSocket，可能产生运行费用。 |
| HTTP 交互 | 保存应用公钥，将 Interactions Endpoint URL 设为 `https://bot.example.org/webhook/discord`。只接命令无需 Gateway，记录和审核仍需 Gateway。 |

**替换已有应用前**，先确认旧命令清单，切换时停止旧处理程序。同步会覆盖该应用在启用了命令的服务器上的全部服务器级命令，保留全局命令。若有废弃的全局命令，需另外移除。

[配置自定义命令](commands.md) · [审核消息](moderation.md)

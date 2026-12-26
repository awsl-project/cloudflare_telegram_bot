[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/architecture.md) · 简体中文

# 一个 Worker 如何服务多个群

一个 Worker 同时提供控制台、管理 API 和两个平台的回调入口。每个 Bot 都能服务多个群组或服务器。增加 Bot、接入新群、调整知识库授权都在控制台完成，无需再部署 Worker。

## 消息如何流转

```mermaid
flowchart TD
    TG("Telegram Bots") -->|Webhook| W("Cloudflare Worker")
    DC("Discord Bots") -->|HTTP Interactions| W
    UI("管理控制台") -->|/api| W
    CR("每 15 分钟") -->|定时任务| W
    W -->|命令| C("内置命令与 HTTPS 接口")
    W -->|审核与答疑| A("GroupAgent<br/>Durable Objects")
    W --> D[("D1")]
    A --> D
    A --> M("AI 服务")
    A -->|只读查询| K("GitHub Issue")
    W -->|同步文档| R("GitHub 仓库")
    classDef default fill:#f6f8fa,color:#24292f,stroke:#c9d1d9
    classDef core fill:#0969da,color:#fff,stroke:#0969da
    classDef data fill:#e5f6ed,color:#11623b,stroke:#6fc39a
    class D,A data
    class W core
```

- **Telegram** 按 Bot 区分 [Webhook](../../src/telegram.ts)。Worker 校验回调路径和独立的密钥头，再按群与话题处理消息。命令直接执行，审核、@ 答疑和自动答疑按规则交给会话对象。疑似广告进入审核队列，可通过 Web Push 通知管理员。
- **Discord** 的所有应用共用 [交互入口](../../src/discord/interactions.ts) `/webhook/discord`。Worker 根据应用 ID 选择公钥验证 Ed25519 签名，检查服务器与频道或 Bot 私聊范围，确认交互后通过 REST 写回结果。`/ask` 仅在服务器频道进入 AI 会话。服务器与 Bot 私聊共用全局菜单，按交互场景限制可用命令。普通发言和 @ 提及不会触发回复或内容审核。
- **控制台** 使用 [React 前端](../../frontend/src)和[管理 API](../../src/admin)，通过管理密钥或 Cloudflare Access 登录。[命令](../../src/commands)按 Bot 保存，模型无法调用自定义 Webhook 或执行管理操作。

## 哪些内容可以共享

| 范围 | Telegram | Discord |
| --- | --- | --- |
| 规则与提示词 | Bot 默认规则，群组可单独覆盖 | 功能按频道开关。提示词按应用和服务器保存，未设置时使用中性身份 |
| 知识库 | 同时检查 Bot 授权和群组范围 | 按应用和服务器分配，服务器内已启用的频道共用 |
| 多轮对话 | 按 Bot、群组、话题隔离 | 按应用、服务器、频道隔离，同一频道成员共享 |
| 聊天记录 | 接收新消息时按规则保存 | 仅对开启记录的频道定时拉取，与实时问答分开 |

例如，给用户群和社区服务器分配同一份《部署指南》，两个地方都能查到文档。社区服务器的 `#安装` 和 `#反馈` 各自保留对话。在测试服务器没有获得授权时，那里无法检索这份指南。未配置提示词的测试服务器也不会继承社区服务器的身份。

[知识库授权](knowledge.md)决定模型能检索哪些资料。[服务器提示词](../../src/discord/prompts.ts)决定 Discord 助手如何介绍自己。修改提示词、切换聊天记录模式或变更可用资料来源后，Discord 使用独立的[会话上下文](../../src/agent/session.ts)，保留 D1 中尚未过期的记录。

会话的只读工具可查找历史消息、上下文和回复链，也可搜索和读取获准使用的文档与 Issue。每次[文档搜索](../../src/agent/wiki.ts)最多返回 5 条结果。

## 数据和后台任务

- **D1** 保存加密的运行配置、Bot 资料、命令、知识库及文档缓存、聊天记录、审核和审计数据。`settings` 第 9 行保存各 Discord 频道的同步进度，第 10 行保存服务器提示词和版本。详见[建表与清理逻辑](../../src/database.ts)和[保留策略](moderation.md)。
- **[GroupAgent](../../src/agent/index.ts)** 通过 `AGENT` 绑定按需处理 Telegram 话题任务和 Discord 连续问答。会话状态存放在各自的 Durable Object。两个平台都不需要常驻 WebSocket。
- **[定时任务](../../src/index.ts)** 每 15 分钟检查清理任务、Bot 身份、Telegram 回调、群名、成员、Discord 消息和文档缓存。Discord 按频道增量读取消息，同步前已删除的内容可能漏过。文档按来源检查更新时间，Issue 在答疑时按需查询。

[部署与绑定](deploy.md) · [平台权限](bots.md) · [命令同步](commands.md) · [开发与 API](development.md)

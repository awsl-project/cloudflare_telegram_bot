[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/upgrade.md) · 简体中文

# 升级已有部署

## 常规升级

1. 记录当前 Worker 版本和 [D1 恢复点](https://developers.cloudflare.com/d1/reference/time-travel/)。保留现有 `wrangler.toml`、Worker 密钥、D1 绑定和 Durable Object 迁移历史。对照[模板](../../wrangler.toml.template)检查差异。**不要用模板覆盖已有 TOML。**
2. 按锁文件安装依赖。执行 `pnpm run check`、`pnpm test` 和 `pnpm run build`。通过 Actions 部署时先更新 CI 的 TOML，手动部署使用 `pnpm run deploy`。
3. 打开控制台，若提示「迁移」，点击后等待完成。「系统设置 → 数据库」显示「已初始化」时无需操作。核对机器人身份、群组归属和历史消息。检查 Telegram 连接，测试 `/ping` 和 `/bots` 等页面直达链接。自行调用接口的客户端请将 `/admin/*` 改为 `/api/*`。旧的 `/#bots` 书签仍能打开。管理密钥登录可能需要重新认证。

## 多 Discord Bot 迁移

部署前记录 Worker 版本并确认 D1 恢复点。首次加载旧配置时，Worker 运行[一次性迁移](../../src/migrations/discord.ts)，用同一笔 D1 事务更新加密配置、命令、频道记录、昵称、同步进度和知识库授权。无需手动导出密钥。每个应用的频道标识统一为 `discord:应用ID:服务器ID:频道ID`。原有 Discord 会话留在旧对象中按期过期，新会话从空上下文开始。Telegram 的标识不变。

用 Observe Worker 检查 `discordVersion=2`、`commandTable=1`、`unscoped=0`。如需回退至单 Bot 版本，先暂停写入，评估恢复点后的数据，确保 Worker 和 D1 同步回退。仅回滚 Worker 无法读取新配置。

## Discord 迁移到 HTTP

旧版已部署过 `v2` 的实例要保留既有迁移历史，移除 `DISCORD_GATEWAY` 绑定，在末尾添加新迁移（例如 `tag = "v3"` 和 `deleted_classes = ["DiscordGateway"]`，放在同一个 `[[migrations]]` 段）。[删除类](https://developers.cloudflare.com/workers/wrangler/configuration/#migrations)会删除该类的对象和状态。升级前核对实际部署记录，勿删除 `GroupAgent`。新部署直接使用模板。使用 Actions 时同步更新生产 TOML。

本仓库的生产工作流会在临时部署配置中将已核实的 `v2` 迁移历史补到 `v3`，保留原始 GitHub Secret。发布前校验 D1 恢复点，发布前后比对 D1 和 `GroupAgent` 的实际绑定。删除迁移不可撤销，不能直接回滚至 `v2`。需要恢复旧业务代码时，基于 `v3` 保留迁移历史和 HTTP 接入，重新构建发布。

重新保存 Discord Bot 基本信息以取得公钥，按[接入步骤](bots.md#discord)设置回调并验证。旧频道保留命令与聊天记录开关，AI 问答和手动管理默认关闭。原审核开关失效。更换域名时同步更新 Discord 回调地址。

## 首次从环境变量迁移

按顺序补齐缺失的绑定和迁移。模板中 `v1` 创建 `GroupAgent`。只有缺少 `ENCRYPTION_KEY` 时才首次生成并备份。第一次部署时保留原来平台和服务的配置，确认连接的是原有数据库。

首次使用时，Worker 将配置导入 `console_config`，使用 AES-256-GCM 加密并回读验证。之后从 D1 读取配置。请在**实际绑定的数据库**中执行下列检查，避免输出密文、Token 或完整配置内容。

```sql
SELECT verified, checks FROM console_config WHERE id = 1;
SELECT count(*) AS profiles FROM bot_profiles;
SELECT count(*) AS messages FROM messages;
SELECT count(*) AS reviews FROM reviews;
```

确认 `verified` 已有值，机器人和群组数量与原安装相符。`checks` 记录的是导入时的快照，仍需单独验证实时连接。确认无误后，才从 Worker 和 CI 移除旧业务变量与密钥。保留两个 Worker 密钥，已使用 Access 时也保留相关变量。检查失败时先核对数据库 ID 和加密密钥。

首次访问 Bot 配置或执行定时任务时，会批量迁移配置，并在 settings 第 8 行留下标记。保留原有规则、命令列表和知识库授权。所有已分配的 Telegram 群都开启的功能会成为 Bot 默认值，其余群按原开关生成独立设置。Discord 保留原共享命令列表。原来的单仓库配置迁为全局知识库。同一 Telegram ID 更换 Token 会保留配置。新增 ID 默认关闭群功能，无知识库授权，自定义命令为空。

## 更换 D1 名称

模板使用 `cloudflare-bot-console-db`，已有部署可以继续使用 `cloudflare-telegram-bot-db`。只改 TOML 中的名称不会搬迁数据。[D1 配置更新接口](https://developers.cloudflare.com/api/d1/methods/edit/)没有名称字段。

- 如需更名，创建空的目标库，在私密环境执行 [D1 导出和导入](https://developers.cloudflare.com/d1/best-practices/import-export-data/)。导出文件包含用户数据，不要写入日志、构建产物或 Git。
- 最终复制时暂停写入，或在切换前补齐增量。核对各表数据、索引、触发器和序列。检查加密配置、Bot 档案、订阅、审核和验证记录。
- 更新数据库名，指定了 ID 时同步更新 ID。保持 `DB` 绑定名、Worker 身份、密钥和 Durable Object 不变。更新 CI 密钥和监控配置，部署后复查线上实际绑定。
- 保留原库以便恢复。若新库已有写入，切回前先处理差异。只回滚 Worker 无法合并两边的数据。

## 更换域名

先在新域名配置 Access 和回调放行路径，再从新域名逐个初始化 Telegram Bot。验证后的域名会写入 D1，用于定时注册。确认新回调正常后再移除旧路径和域名绑定。换域名后，各设备要重新订阅推送。

[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/knowledge.md) · 简体中文

# AI 答疑与知识库

## 决定何时回答

在「系统设置 → AI 服务」选择协议，填写 HTTPS 基础地址、模型 ID 和 API 密钥。地址末尾省略 `/v1`。更换地址时需要重新输入密钥。审核与答疑共用此配置。请选择支持 JSON 输出、流式响应和工具调用的模型。

| 协议 | 请求路径 | 可选参数 |
| --- | --- | --- |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) | `/v1/responses` | `reasoning.effort`，模型支持时可设置采样温度 |
| [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `/v1/chat/completions` | `reasoning_effort`，模型支持时可设置采样温度 |
| [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) | `/v1/messages` | 支持的模型可设置 `output_config.effort`。不发送采样温度 |

新安装默认使用 [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) 和 Responses。旧配置未指定协议时沿用 Chat Completions。Luna 在 Chat Completions 下调用工具需要将推理强度设为 `none`，控制台会自动设置。[GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) 调用工具需要 Responses。

新安装的分类输出默认使用 **JSON Schema**，要求模型返回 `kind`、`confidence`、`reason` 和 `evidence`。服务端还会检查置信度范围，并对照原文核验广告和诈骗证据。如果服务不支持结构化输出，请选 **JSON（兼容）**。该模式使用 OpenAI JSON 模式或通过提示词要求 Anthropic 返回 JSON。已有配置沿用兼容模式。群聊答疑仍以正常文字回复。

可选参数留空时沿用服务商默认值。各模型支持的强度档位不同。只有关闭推理或模型默认设置允许时，才可指定采样温度（0–2）。

在 Telegram Bot 的「默认规则」或某群的「功能」中打开「@ 答疑」，即可响应直接提问。打开「自动答疑」后，系统还会判断普通消息是否在提问，即使没有问号也会判断。自动答疑排除命令，直接 @ 不受自动答疑冷却限制。AI 跟随提问语言回答。中英文文档匹配分数相同时，优先展示与提问语言一致的文档。只有其他语言的资料时，提示词要求翻译步骤并标注来源语言。内置提示会在可用时参考平台提供的语言。

| 设置 | 默认值 | 作用 |
| --- | --- | --- |
| `replyThreshold` | 90% | 自动判断为问题并回复的最低置信度 |
| `adThreshold` | 80% | 将疑似广告或诈骗提交审核的最低置信度 |
| `cooldown` | 60 秒 | 同一话题两次自动答疑的最短间隔 |

用 `instructions` 调整回答方式，用 `classification` 界定哪些消息属于问题。审核与自动答疑同时生效时共享一次分类，疑似广告优先处理。模型调用量随消息量增加。参见[数据使用与保留](moderation.md)。

## Discord 服务器提示词

进入「我的 Bot → Discord Bot → 答疑提示词」，选择服务器。每个应用在每个服务器单独保存提示词。留空时使用中性身份。知识库授权单独设置，不能决定助手身份。修改提示词会让该服务器各频道分别开始新会话，D1 的聊天记录保留。Telegram 继续使用原来的 Bot 规则和群组覆盖设置。

升级前如需保留旧版共享提示词，先核实归属服务器，再把 `discord:<应用 ID>:<服务器 ID>` 绑定到 [一次性迁移 SQL](../../src/migrations/discord-prompt.sql) 的第一个参数。脚本只将非空提示词复制到明确分配了知识库的指定服务器，不会覆盖已经编辑过或已重置的提示词。迁移不会随部署自动执行。其他服务器默认使用中性助手。

## 引用与查证

开启聊天记录后，直接引用的同话题原文会与当前问题分开提供给模型，即使原文早于最近 20 条消息。模型使用平台显示名。系统按平台 ID 判断原作者和提问者是否为同一人，只把判断结果传给模型。已删除、已清理或其他话题的原文不会补入。

从共用会话的版本升级后，@ 答疑和自动答疑各自从新会话开始。旧会话摘要不迁移，D1 中保留的群聊记录仍可查询。

助手优先回答本轮点名或链接的项目，再参考引用和追问。项目不明确时，直接 @ 会提示澄清，自动答疑可以跳过。Wiki 可按知识库筛选，零命中返回空列表。已知 Issue 编号可直接查详情。提示词要求在证据充分、结果重复或服务限流时停止检索，区分未找到、资料不全和查询失败。

在审计日志的 AI 事件详情中，`modelCalls`、`toolCalls`、`totalTokens` 分别记录本次 Pi 答疑的模型响应次数、模型请求的工具调用次数和服务商报告的 token 总量，不含消息分类。每次答疑最多 6 轮，最后一轮关闭工具调用，用已有证据回答。未生成答案时可查看 `piFailure`。

## 分配知识库

1. 在「共享知识库」点「添加知识库」，填写名称和公开的 GitHub 仓库。默认分支为 `main`。文档公开地址留空时只检索 Issue。未分配的知识库也可以保存。
2. 点开已保存的知识库，在「可用范围」勾选 Telegram 群组或 Discord 服务器，然后保存。开启「所有群组和服务器」会覆盖当前和未来的目标。原有 Discord 频道授权只在原频道生效，选择对应服务器并保存后才扩展至整个服务器。
3. Telegram 还需要在「我的 Bot → 选择 Telegram Bot → 知识库」授权。Discord 同一 Bot 在服务器内已启用的频道共用资料，分别保留问答上下文。
4. 填写了文档公开地址时，可以点击「同步文档」。需要时可在系统设置配置只读 GitHub Token。

假设同一机器人服务用户互助群、开发者群和设计群。以下配置允许前两个群检索部署指南，设计群无法检索。社区手册可以设置为 `"groups": "all"`，授权后供三个群共用。全局范围也需要给 Bot 授权。

```json
{
  "name": "Deployment guide",
  "repo": "example/northwind",
  "branch": "main",
  "docs": "docs",
  "wiki": "https://docs.example.org/",
  "groups": ["telegram:-10012000004", "telegram:-10012000001"]
}
```

示例是 `settings.libraries` 中的一个新增条目。编辑时保留已有知识库 ID。同一仓库分支的文档目录不能重叠。**Issue 检索覆盖整个仓库**，不受文档目录限制。实际可用的知识库变化后，AI 会使用独立会话，已经发到群里的回复仍然可见。

## 同步周期

共用的定时器每 15 分钟检查各来源上次成功同步的时间。已完成的来源每三天刷新一次。新来源或未完成的来源在下一轮继续处理。Worker 读取 GitHub 递归文件树，跳过未变更的文件，将每篇不超过 512,000 字节的 `.md` 文档缓存到 D1。每轮按待更新来源分配 16 个下载名额，每个来源至少一个。

点击「同步文档」或调用 `POST /api/wiki/sync` 可立即执行。首次导入量较大时，可重复执行直到 `remaining` 为零。若 `failed` 大于零，检查仓库可见性、分支、路径、Token 权限和 GitHub 服务。完整同步成功后重新计时。群名也由同一个定时器检查，按各群独立计算三天周期。

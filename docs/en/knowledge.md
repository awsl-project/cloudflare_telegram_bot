[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/knowledge.md)

# AI replies and knowledge bases

## Choose when to answer

In **Settings → AI service**, choose the protocol, then enter an HTTPS base URL without `/v1`, a model ID and an API key. Changing the base URL requires re-entering the key. Moderation and replies share these settings. Choose a model that supports JSON output, streaming and tool calls.

| Protocol | Request path | Optional controls |
| --- | --- | --- |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) | `/v1/responses` | `reasoning.effort` and temperature when supported |
| [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `/v1/chat/completions` | `reasoning_effort` and temperature when supported |
| [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) | `/v1/messages` | `output_config.effort` on compatible models. No temperature is sent. |

New installations default to [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) with Responses. Existing configurations without a protocol use Chat Completions. Luna needs `none` for tools on Chat Completions, so the console sets it automatically. [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) needs Responses for tools.

New installations use **JSON Schema** for classification. It requires `kind`, `confidence`, `reason` and `evidence`. The server also checks the confidence range and matches ad or scam evidence against the original text. For endpoints without structured output support, choose **JSON**. This uses OpenAI JSON mode or a JSON prompt on Anthropic. Existing installations keep compatibility mode until changed. Replies still use plain text.

Leave optional fields blank for provider defaults. Effort levels vary by model. The console only allows temperature (0–2) with reasoning off or with compatible model defaults.

In the Telegram bot’s **Default rules** or a group’s **Features**, enable mentions for direct questions. Enable auto-reply to classify ordinary messages, including questions without a question mark. Commands are excluded from automatic replies. A direct mention bypasses the automatic cooldown. Replies follow the question language. For equally relevant English and Chinese guides, search favors the language of the question. If only a different language is available, the assistant is instructed to translate the steps and label the source language. Built-in notices use platform locale when available.

| Setting | Default | Effect |
| --- | --- | --- |
| `replyThreshold` | 90% | Minimum confidence for answering an automatically detected question |
| `adThreshold` | 80% | Minimum confidence for sending a suspected ad or scam to review |
| `cooldown` | 60 seconds | Minimum time between automatic replies in the same topic |

Customize `instructions` for responses and `classification` for deciding what counts as a question. Moderation and automatic replies share one classification when both apply. Suspected ads take priority. Model requests grow with message volume. See [data use and retention](moderation.md).

## Discord server instructions

Open **My Bots → Discord bot → Answer instructions** and select a server. Each app stores independent instructions per server. Leave the field blank for a neutral identity. Library grants are separate. Changing the instructions starts a new conversation per channel and retains synced messages in D1. Telegram keeps its existing bot rules and group overrides.

To preserve legacy shared instructions, verify the intended server before upgrading. Bind `discord:<application ID>:<server ID>` as the first parameter of the [one-time migration](../../src/migrations/discord-prompt.sql). It copies nonempty instructions only to an explicitly assigned server and skips existing or reset prompts. Deployment does not run this migration automatically.

## Quotes and sources

With history enabled, the assistant receives a direct quote separately from the question, even when the original falls outside the latest 20 messages. The model receives platform display names and a flag indicating whether the authors match. The platform IDs used for that comparison stay internal. The lookup excludes deleted or pruned messages and messages from other topics.

When upgrading from a shared session, mentions and automatic replies each start a fresh session. Previous session summaries do not carry over. Retained group messages remain searchable in D1.

The assistant prioritizes the project named or linked in the question, then considers the quote and follow-up context. When the target is unclear, mentions prompt a clarification and automatic replies can be skipped. Wiki search can target a single library and returns an empty list for no matches. Known issue numbers can be read directly. The prompt asks the assistant to stop when evidence is sufficient, results repeat or a service rate-limits requests, and to distinguish missing results, partial coverage and failed lookups.

In AI audit event details, `modelCalls`, `toolCalls` and `totalTokens` count model responses, requested tool calls and provider-reported tokens for the Pi reply, excluding classification. Each reply has a six-round limit. The final round disables tool calls so the model can answer from existing evidence. An unanswered run can include `piFailure`.

## Assign a library

1. Under **Knowledge bases**, select **Add library**. Enter a unique name and public GitHub repository. The branch defaults to `main`. Leave the public URL blank to search issues only. You can save a library before assigning it.
2. Open a library and choose Telegram groups or Discord servers under **Access**. Save your changes. **All groups and servers** includes future targets. Existing channel grants remain restricted until you select the corresponding server and save.
3. Telegram also requires a grant under **My bots → the Telegram bot → Knowledge bases**. Discord channels on the same server share the selected bot’s libraries and keep separate conversations.
4. If you entered a public documentation URL, select **Sync documents**. Optionally configure a read-only GitHub token in Settings.

For example, a bot serving Support, Developers and Design can use the following library in the first two groups. Design cannot retrieve it. A global handbook with `"groups": "all"` can serve all three once granted to the bot. A global scope still requires a bot grant.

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

This is one new entry in `settings.libraries`. Preserve existing library IDs when editing. Keep documentation folders on the same repository branch separate. **Issue search covers the whole repository**, even when documents come from one folder. Changing the effective libraries starts a separate AI session, while previously posted replies stay visible.

## Synchronization

The shared 15-minute schedule checks each source’s last successful sync. A completed source is due after three days. New or incomplete sources run on the next tick. The Worker checks GitHub’s recursive file tree, skips unchanged files and caches `.md` files up to 512,000 bytes each in D1. Each run divides 16 downloads among due sources, with at least one per source.

**Sync documents** or `POST /api/wiki/sync` bypasses the interval. For a large first import, repeat while `remaining` is positive. If `failed` is nonzero, check repository visibility, branch, paths, token permissions and GitHub availability. A successful complete sync resets the timer. Group titles use a separate three-day timer on the same schedule.

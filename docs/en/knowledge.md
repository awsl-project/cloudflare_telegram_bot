[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/knowledge.md)

# AI replies and knowledge bases

## Choose when to answer

In **Settings → AI service**, enter an OpenAI-compatible HTTPS base URL without `/v1`, a model ID and an API key. Changing the base URL requires re-entering the key. The model must support JSON output, streaming and tool calls.

In the Telegram bot’s **Default rules** or a group’s **Features**, enable mentions for direct questions. Enable auto-reply to classify ordinary messages, including questions without a question mark. Commands are excluded from automatic replies. A direct mention bypasses the automatic cooldown. Replies follow the question language. For equally relevant English and Chinese guides, search favors the language of the question. If only a different language is available, the assistant is instructed to translate the steps and label the source language. Built-in notices use platform locale when available.

| Setting | Default | Effect |
| --- | --- | --- |
| `replyThreshold` | 90% | Minimum confidence for answering an automatically detected question |
| `adThreshold` | 80% | Minimum confidence for sending a suspected ad or scam to review |
| `cooldown` | 60 seconds | Minimum time between automatic replies in the same topic |

Customize `instructions` for responses and `classification` for deciding what counts as a question. Moderation and automatic replies share one classification when both apply. Suspected ads take priority. Model requests grow with message volume. See [data use and retention](moderation.md).

## Give a group access

1. Under **Knowledge bases**, add a public GitHub repository and select **Global** or specific groups. Use a unique name. Enter the branch, documents folder and public documentation base URL. Leave the public URL blank to search issues only.
2. Save and select **Sync documents**. Optionally configure a read-only GitHub token in Settings.
3. Under **My bots → the Telegram bot → Knowledge bases**, grant that bot access and save. Test with an explicit mention in a selected group.

![The deployment guide is restricted to two groups](../images/libraries-en.png)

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

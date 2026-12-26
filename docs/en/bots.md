[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/bots.md)

# Connect Telegram and Discord

Start with one test group or channel. A working `/ping` confirms command delivery. Reading ordinary messages and moderating them require additional permissions.

## Telegram

1. Create a bot with [BotFather](https://t.me/BotFather). Open **My bots → Add Telegram bot**, enter the token and save. The console looks up the bot identity.
2. From your production domain, open **Connection → Initialize bot**. This registers the webhook, synchronizes the menu and releases outstanding verification mutes for disabled groups. Use **Check status**, then send `/ping` and `/start` in a private chat.
3. Add the bot to a group. Under **Groups**, add its signed numeric ID, including the minus sign. Set **Default rules** on the bot and override only the switches or text that differ for that group. Reset an override to inherit future defaults.
4. Try `/ping@your_bot_username` in a group. If ordinary messages are missing, check [Telegram privacy mode](https://core.telegram.org/bots/faq). Make the bot an administrator or disable privacy mode through BotFather and re-add it. Grant message deletion and member restriction rights only for features that need them.

The active group count includes groups with at least one effective feature enabled. Unlisted groups and groups with every switch off can still use enabled commands that Telegram delivers. The bot processes new text and captions, without importing older messages or analyzing images.

Group nicknames are shared across the console. Clearing a nickname restores the fetched title. **Refresh names** runs immediately. Edits leave the actual Telegram title unchanged.

## Supergroup verification

Grant the bot permission to restrict members. When both welcome and verification are enabled, verification takes priority in supergroups. The bot mutes the newcomer and posts a button bound to that member and challenge. The first message can arrive before the join update. If sending fails, the bot attempts to restore permissions.

D1 keeps the latest challenge per bot, group and member. Leaving or a manual restriction change invalidates the old challenge. There is no automatic unmute timer. When disabling verification, check outstanding mutes and run **Initialize bot** if needed. Resolve deleted prompts or failed permission changes manually. Keep exactly one `{user}` in each of the three welcome and verification messages.

After five minutes, pending checks appear under **Verification → Overdue**. The member can still verify. Confirming **Remove overdue member** checks the current challenge and mute before removing them. They may rejoin after five minutes. Telegram may clear their messages.

## Discord

Add each Discord application under **My bots**. All applications share one endpoint. The console selects the verification key by application ID. Each bot has separate channel settings, commands, history and `/ask` conversations, even in the same channel.

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications). Install it in a test server with `bot` and `applications.commands`. Grant View Channel and Send Messages.
2. Save the token in **My bots → Add Discord bot**. The console retrieves the application ID and verification key. Copy the displayed URL, such as `https://bot.example.org/webhook/discord`, into **Interactions Endpoint URL** in the portal and save. [Allow the path through Access](deploy.md) if applicable.
3. Under **Channels → Select server**, choose a server and confirm. This enables slash commands and `/ask` in current text and announcement channels where the bot can view and send messages. History sync is enabled where permitted. Notify members first. Select the server again to include new channels, or add individual channels manually.
4. Check the endpoint and key under **Connection status**. Open **Commands**, sync the menu and test `/ping` in the channel and in a DM with the bot.

Each channel starts with only slash commands enabled.

| Feature | Behavior |
| --- | --- |
| Slash commands | Allows `/ping` and enabled [custom commands](commands.md). Ordinary messages and mentions do not trigger replies. |
| AI answers /ask | Enable slash commands, configure the [model and knowledge bases](knowledge.md) and sync the menu. Conversation context is shared within a channel and isolated across servers and channels. With history enabled, answers also use up to 20 recently synced messages. Reserve the name `ask` and enable up to 98 custom commands when using this feature. |
| Chat history | Notify members, grant **Read Message History** and enable **Message Content Intent**. The 15-minute scheduled task reads the latest 100 messages initially and up to 300 newer messages per run through the [REST API](https://docs.discord.com/developers/resources/message#get-channel-messages). It saves member text, skips bots and webhooks and resumes any backlog next time. Messages deleted before sync are skipped. Edits and external deletions after sync are not tracked. |
| Manual actions | Admins can delete a message by channel link or ID and kick or ban by member ID. Grant **Manage Messages**, **Kick Members** and **Ban Members** as needed. Member actions affect the entire server and require a bot role above the target. |

`/ask` remembers questions and answers immediately. With history off, it uses earlier turns and authorized knowledge bases only. Separate sessions are used for different history settings and knowledge base scopes. Sessions expire after the configured retention period from creation, or after 30 days if no day limit is set.

Discord has no content review. History sync never triggers models, commands or notifications. Turning it off stops fetching. [Retention settings](moderation.md) still apply.

Private text channels work too. Grant the bot View Channel and Send Messages there, then select the server again or add the channel individually. Global commands may appear in channels that are disabled. The Worker still checks channel settings before execution.

**Before replacing an existing bot**, inventory its commands and stop the old handler at cutover. Confirming sync publishes one global menu for every server where the app is installed and clears old menus on configured servers. Anyone who can DM the bot can run `/ping` and enabled custom commands except `/ask`. Check webhook permissions before syncing.

[Configure custom commands](commands.md) · [Review messages](moderation.md)

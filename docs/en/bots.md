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

Install the application with the `bot` and `applications.commands` scopes. Allow it to view channels, send messages and read history. Grant **Manage Messages** for approved removals. Enable **Message Content Intent** for history and moderation.

1. Choose **My bots → Add Discord bot**. An existing bot token works. Pick one [interaction delivery method](https://docs.discord.com/developers/interactions/receiving-and-responding).
2. Add the server ID and channel ID. Enable **Slash commands**, **Chat history** and **Ad review** independently. Commands require their own switch in each channel. DMs are excluded.
3. Check the connection. Open **Manage Discord commands**, sync the menu and test `/ping` in the enabled channel.

| Mode | Configuration |
| --- | --- |
| Gateway | Leave the public key blank. At cutover clear any previous Interactions Endpoint URL in Discord. A Durable Object holds an outbound WebSocket, which can incur runtime charges. |
| HTTP interactions | Save the application public key and set the Interactions Endpoint URL to `https://bot.example.org/webhook/discord`. HTTP commands work without a Gateway. History and moderation still use the Gateway. |

**Before replacing an existing bot**, inventory its commands and stop its old handler at cutover. Sync replaces the complete server command list for the application on each configured command server. Existing global commands remain. Remove obsolete global entries separately if needed.

[Configure custom commands](commands.md) · [Review messages](moderation.md)

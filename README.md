# Codex Chat Export

Save a local Codex conversation as Markdown, HTML, plain text, or JSON. Export several formats from one history read. HTML works offline, renders Markdown, and lets you link to individual messages. JSON is suitable for conversion and scripting.

## Install

Install [Codex](https://learn.chatgpt.com/docs/codex) and Node.js 20 or newer. Local history requires a `codex` executable on `PATH`. Copy or clone this repository into `~/.agents/skills/chat-export` to use it as a Codex skill. Install the locked dependency inside the skill directory for HTML support.

```sh
git clone https://github.com/123saikiran/codex-chat-export.git ~/.agents/skills/chat-export
cd ~/.agents/skills/chat-export
npm ci --ignore-scripts
```

In a local Codex chat, ask `$chat-export Save this chat as Markdown and HTML`. The default location is `outputs/` in the active workspace. The skill may need permission to open the local Codex session store in a sandboxed chat.

## Run from a terminal

Run commands below from the cloned repository. Pass a local Codex thread ID, or run with `CODEX_THREAD_ID` already set. The reader uses the [Codex App Server](https://learn.chatgpt.com/docs/app-server) over local standard input and output.

```sh
node scripts/export-chat.mjs --thread-id THREAD_ID --format md,html --output outputs/my-chat
```

Convert the synthetic example or a previously exported JSON transcript without a running Codex chat.

```sh
node scripts/export-chat.mjs --input examples/sample.json --format md,html,txt,json --output outputs/example
npm test
```

`--final-only` omits assistant progress messages. `--check` reports the message count and skips file creation. `--include-sensitive` skips basic redaction. Run `--help` for all flags.

## What is exported

The transcript includes readable user and assistant messages, in order, with timestamps when available. Non-text attachments get placeholders. The exporter excludes internal reasoning, tool calls, and tool results. Basic redaction catches standalone phone numbers, some verification codes, and some labeled secrets. Review a transcript before sharing it.

HTML ignores raw markup and uses text for images. Exports stay local and preserve existing files. See [LICENSE](LICENSE) for the MIT license.

---
name: chat-export
description: Export the current local Codex chat as a Markdown, HTML, plain text, or JSON transcript. Use for message history and transcript conversion. Skip for summaries and bulk account exports.
---

# Export a Codex chat

Run `node '<skill-dir>/scripts/export-chat.mjs' --format md` from the user's workspace. Resolve `<skill-dir>` to this file's directory. Use `--format md,html` to generate several formats from the same history read. The default path is `outputs/codex-chat-<timestamp>`. Use `--output` for a requested destination. Multiple formats need a base path without an extension. Existing outputs are preserved.

The script reads `CODEX_THREAD_ID` using the local Codex App Server. It exports user messages and visible assistant replies and updates, in order. Pass `--final-only` if the user wants to omit progress updates. Attachments get text placeholders. Tool records and internal reasoning stay out of the transcript.

Basic redaction is on by default. Use `--include-sensitive` only if the user asks to include sensitive text. Treat exports as local files unless the user requests sharing. Mention that basic redaction is incomplete.

When the user already has a JSON transcript from this skill, use `--input PATH` to convert it without opening the chat. `--check` counts messages without writing files.

The script needs Node.js 20 or newer. HTML also needs `npm ci --ignore-scripts` in the skill directory. If the local Codex App Server cannot access the history, report the error and use a supplied JSON transcript if available. If history access is sandbox-blocked, request approval to run only this exporter against the current chat. Label partial exports explicitly.

#!/usr/bin/env node
import { createWriteStream } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, readFile, rm, unlink } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readCodexChat } from './chat-history.mjs';
import { createHtmlRenderer, redactChat, renderChat } from './render-chat.mjs';

const supported = new Set(['md', 'html', 'txt', 'json']);

function outputPlan(formats, output, exportedAt) {
  const suffix = extname(output ?? '').slice(1).toLowerCase();
  const selected = [...new Set(formats?.flatMap(value => value.split(',').map(item => item.trim().toLowerCase())) ?? [suffix || 'md'])];
  if (!selected.length || selected.some(format => !supported.has(format))) {
    throw new Error('Choose from md, html, txt, and json.');
  }
  if (suffix && (selected.length !== 1 || suffix !== selected[0])) {
    throw new Error('Use an output base path without an extension for multiple formats, or an extension matching the single format.');
  }
  const base = output ?? `outputs/codex-chat-${exportedAt.replace(/[:.]/g, '-')}`;
  if (!base.trim() || /[\u0000-\u001f\u007f]/.test(base)) throw new Error('Choose a valid output path.');
  return selected.map(format => ({ format, destination: resolve(suffix ? base : `${base}.${format}`) }));
}

function normalizeChat(source) {
  if (!Array.isArray(source?.messages)) throw new Error('Expected a JSON transcript with a messages array.');
  const messages = source.messages.map(message => {
    if (!['user', 'assistant'].includes(message?.role) || typeof message.text !== 'string') {
      throw new Error('Expected each message to have a user or assistant role and a text string.');
    }
    const visible = { role: message.role, text: message.text.replace(/[\u0000]/g, '\uFFFD').replace(/\r\n?/g, '\n') };
    if (message.role === 'assistant') visible.phase = message.phase === 'commentary' ? 'commentary' : 'final_answer';
    if (typeof message.timestamp === 'string' && Number.isFinite(Date.parse(message.timestamp))) {
      visible.timestamp = new Date(message.timestamp).toISOString();
    }
    return visible;
  }).filter(message => message.text.trim());
  const title = typeof source.title === 'string' ? source.title.replace(/\s+/g, ' ').trim() : '';
  return { title: title || 'Codex chat', messages };
}

async function publishFiles(plan, chat, renderMarkdown) {
  const folder = dirname(plan[0].destination);
  await mkdir(folder, { recursive: true });
  for (const { destination } of plan) {
    const existing = await lstat(destination).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (existing) throw new Error('An output file already exists. Choose a fresh output path.');
  }
  const staged = await mkdtemp(join(folder, '.chat-export-'));
  const published = [];
  try {
    const results = await Promise.allSettled(plan.map(({ format }) => pipeline(
      Readable.from(renderChat(chat, format, renderMarkdown)),
      createWriteStream(join(staged, format), { flags: 'wx', mode: 0o600 }),
    )));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    for (const { format, destination } of plan) {
      const source = join(staged, format);
      await link(source, destination);
      published.push({ source, destination });
    }
  } catch (error) {
    for (const { source, destination } of published) {
      const [original, current] = await Promise.all([lstat(source), lstat(destination).catch(() => null)]);
      if (current?.ino === original.ino && current.dev === original.dev) await unlink(destination);
    }
    throw error;
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export async function exportChat(source, options = {}) {
  const exportedAt = new Date().toISOString();
  const plan = outputPlan(options.formats, options.output, exportedAt);
  const normalized = normalizeChat(source);
  const content = options.includeSensitive ? normalized : redactChat(normalized);
  if (options.finalOnly) content.messages = content.messages.filter(message => message.phase !== 'commentary');
  if (!content.messages.length) throw new Error('This chat did not return any exportable messages.');
  const chat = { schemaVersion: 1, exportedAt, redacted: !options.includeSensitive || source.redacted === true, ...content };
  if (!options.check) {
    const renderMarkdown = plan.some(item => item.format === 'html') ? await createHtmlRenderer() : undefined;
    await publishFiles(plan, chat, renderMarkdown);
  }
  return { files: options.check ? [] : plan.map(item => item.destination), messageCount: chat.messages.length, formats: plan.map(item => item.format), redacted: chat.redacted };
}

export async function main(args) {
  const { values } = parseArgs({ args, options: {
    format: { type: 'string', short: 'f', multiple: true },
    output: { type: 'string', short: 'o' },
    'thread-id': { type: 'string' },
    input: { type: 'string' },
    'final-only': { type: 'boolean' },
    'include-sensitive': { type: 'boolean' },
    check: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    process.stdout.write(`Usage: node scripts/export-chat.mjs [--format md,html,txt,json] [--output BASE]\n\n  --thread-id ID       Use a local thread instead of CODEX_THREAD_ID.\n  --input FILE         Reformat a previously exported JSON transcript.\n  --final-only         Skip assistant progress updates.\n  --include-sensitive Skip basic redaction.\n  --check              Read the transcript and report the count without writing files.\n`);
    return;
  }
  if (values.input && values['thread-id']) throw new Error('Choose a thread ID or a JSON transcript.');
  const threadId = values['thread-id'] ?? process.env.CODEX_THREAD_ID;
  if (!values.input && !threadId) throw new Error('CODEX_THREAD_ID is unavailable. Pass --thread-id inside a local Codex installation, or use --input with an exported JSON transcript.');
  let source;
  if (values.input) {
    const data = await readFile(values.input, 'utf8');
    try { source = JSON.parse(data); } catch { throw new Error('The input file does not contain a valid JSON transcript.'); }
  } else {
    source = await readCodexChat(threadId);
  }
  const result = await exportChat(source, {
    formats: values.format, output: values.output, finalOnly: values['final-only'],
    includeSensitive: values['include-sensitive'], check: values.check,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(`chat-export: ${error.message}\n`);
    process.exitCode = 1;
  });
}

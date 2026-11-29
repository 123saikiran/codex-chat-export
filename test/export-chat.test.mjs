import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportChat } from '../scripts/export-chat.mjs';

test('all formats preserve message order and HTML renders Markdown safely', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-export-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const text = '### Plan\n\n| Day | Task |\n| --- | --- |\n| 1 | Read |\n\n```js\nconsole.log("Hello");\n```\n\n<script>alert(1)</script>\n\n![test](https://example.invalid/image.svg)\n\n[bad](javascript:alert(1))';
  const source = { title: 'Example', messages: [
    { role: 'user', text: 'Ask for a plan.' }, { role: 'assistant', text },
  ] };
  const result = await exportChat(source, { formats: ['md,html,txt,json'], output: join(dir, 'sample') });
  const [markdown, html, plain, json] = await Promise.all(result.files.map(path => readFile(path, 'utf8')));
  assert.match(markdown, /## 1\. You[\s\S]+## 2\. Codex/);
  assert.match(plain, /--- 1\. You ---[\s\S]+--- 2\. Codex ---/);
  assert.match(html, /<table>/);
  assert.match(html, /<pre><code class="language-js">/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<img|href="javascript:/i);
  assert.equal(JSON.parse(json).messages[1].text, text);
  if (process.platform !== 'win32') {
    const stats = await Promise.all(result.files.map(path => stat(path)));
    assert.ok(stats.every(entry => (entry.mode & 0o077) === 0));
  }
});

test('progress filtering preserves verification context and redaction survives conversion', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-export-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = { title: '+1 (202) 555-0100', messages: [
    { role: 'user', text: '+1 (202) 555-0100' },
    { role: 'assistant', phase: 'commentary', text: 'Enter the OTP.' },
    { role: 'user', text: '123789' },
    { role: 'assistant', text: 'API key: "sample_credential"' },
  ] };
  const first = await exportChat(source, { output: join(dir, 'first.json'), finalOnly: true });
  const redacted = JSON.parse(await readFile(first.files[0], 'utf8'));
  assert.equal(redacted.title, '[redacted phone number]');
  assert.deepEqual(redacted.messages.map(item => item.text), [
    '[redacted phone number]', '[redacted code]', 'API key: [redacted secret]',
  ]);
  const second = await exportChat(redacted, { output: join(dir, 'second.json') });
  const reformatted = JSON.parse(await readFile(second.files[0], 'utf8'));
  assert.deepEqual(reformatted.messages, redacted.messages);
});

test('a destination conflict preserves the existing file and publishes no partial export', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-export-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'sample.txt'), 'keep me');
  await assert.rejects(exportChat({ messages: [{ role: 'user', text: 'Hi' }] }, {
    formats: ['md', 'txt'], output: join(dir, 'sample'),
  }), /already exists/);
  assert.deepEqual(await readdir(dir), ['sample.txt']);
  assert.equal(await readFile(join(dir, 'sample.txt'), 'utf8'), 'keep me');
});

const labels = { user: 'You', assistant: 'Codex' };

function speaker(message) {
  return message.phase === 'commentary' ? 'Codex update' : labels[message.role];
}

const escapeHtml = value => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function redactChat(chat) {
  const codeLabel = /\b(?:otp|one[- ]time (?:code|password)|verification code|passcode)\b/i;
  const labeledCode = /\b((?:otp|one[- ]time (?:code|password)|verification code|passcode)(?: +is)?[ :=#]+)\d{4,8}\b/gi;
  const labeledSecret = /\b((?:password|api[_ -]?key|access[_ -]?token)\s*[:=]\s*)(?!\[redacted secret\])(?:"[^"\n]+"|'[^'\n]+'|`[^`\n]+`|[^\s<>"'`]{4,})/gi;
  const bearer = /\b(Bearer +)[A-Za-z0-9._~+\/-]{12,}={0,2}(?![A-Za-z0-9])/gi;
  const redactInline = text => text
    .replace(labeledCode, '$1[redacted code]')
    .replace(labeledSecret, '$1[redacted secret]')
    .replace(bearer, '$1[redacted secret]');

  function isStandalonePhone(candidate) {
    if (!/^\+?[\d ()-]+$/.test(candidate)) return false;
    const length = candidate.replace(/\D/g, '').length;
    return length >= 10 && length <= 15;
  }

  let lastCodeContext = -Infinity;
  let title = isStandalonePhone(chat.title) ? '[redacted phone number]' : redactInline(chat.title);
  const messages = chat.messages.map((message, index) => {
    const raw = message.text;
    const candidate = raw.trim();
    let text = redactInline(raw);
    if (message.role === 'user') {
      if (isStandalonePhone(candidate)) text = '[redacted phone number]';
      if (/^\d{4,8}$/.test(candidate) && index - lastCodeContext <= 4) text = '[redacted code]';
      if (candidate === chat.title && raw !== text) title = text;
    }
    if (codeLabel.test(raw)) lastCodeContext = index;
    return { ...message, text };
  });
  return { ...chat, title, messages };
}

export async function createHtmlRenderer() {
  let MarkdownIt;
  try {
    ({ default: MarkdownIt } = await import('markdown-it'));
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    throw new Error('HTML export requires markdown-it. Run npm ci --ignore-scripts in the chat-export skill directory.');
  }
  const markdown = new MarkdownIt({ html: false });
  markdown.renderer.rules.image = (tokens, index) => {
    const alt = tokens[index].content.trim();
    return escapeHtml(alt ? `[Image: ${alt}]` : '[Image omitted]');
  };
  return text => markdown.render(text);
}

export function* renderChat(chat, format, renderMarkdown) {
  const metadata = `${chat.messages.length} messages · Exported ${chat.exportedAt} · ${chat.redacted ? 'Basic redaction' : 'Unredacted'}`;
  if (format === 'json') {
    yield `${JSON.stringify(chat, null, 2)}\n`;
    return;
  }
  if (format === 'html') {
    yield htmlHeader(chat, metadata);
  } else {
    yield `${format === 'md' ? '# ' : ''}${chat.title}\n\n${metadata}\n`;
  }

  for (const [index, message] of chat.messages.entries()) {
    const number = index + 1;
    const label = speaker(message);
    const date = message.timestamp;
    if (format === 'md') {
      yield `\n## ${number}. ${label}\n\n${date ? `_${date}_\n\n` : ''}${message.text}\n`;
    } else if (format === 'txt') {
      yield `\n--- ${number}. ${label}${date ? ` · ${date}` : ''} ---\n${message.text}\n`;
    } else {
      yield `<article id="message-${number}" class="${message.role}"><header><h2>${label}</h2>`;
      if (date) yield `<time datetime="${escapeHtml(date)}">${escapeHtml(date.replace('T', ' ').replace(/\.\d+Z$/, ' UTC'))}</time>`;
      yield `<a class="permalink" href="#message-${number}" aria-label="Link to message ${number}">#${number}</a></header>\n`;
      yield `${renderMarkdown(message.text)}</article>\n`;
    }
  }
  if (format === 'html') yield '</main></body></html>\n';
}

function htmlHeader(chat, metadata) {
  const title = escapeHtml(chat.title);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title}</title>
<style>
:root { color-scheme: light dark; --accent: #12634e; --panel: #eff7f3; --line: #c8d1ce; --soft: #495651; }
@media (prefers-color-scheme: dark) { :root { --accent: #7de0bc; --panel: #192b25; --line: #43524c; --soft: #b1bfb9; } }
body { margin: 0; font: 1rem/1.6 system-ui, sans-serif; }
main { max-width: 76ch; margin: auto; padding: clamp(1rem, 5vw, 3.5rem) 1rem 4rem; }
h1 { font-size: clamp(1.9rem, 5vw, 3rem); line-height: 1.12; margin: 0; }
.info { color: var(--soft); margin: .6rem 0; }
nav { display: flex; gap: 1rem; margin: 1rem 0 1.5rem; flex-wrap: wrap; }
a { color: var(--accent); text-underline-offset: .18em; }
article { border-block-start: 1px solid var(--line); padding: 1rem; margin-block: .5rem; scroll-margin: 1rem; }
article:target { outline: 2px solid var(--accent); }
article.user { background: var(--panel); border-radius: .5rem; }
article header { display: flex; flex-wrap: wrap; align-items: baseline; gap: .4rem .75rem; }
article header h2 { font-size: 1rem; margin: 0; }
article time, .permalink { color: var(--soft); font-size: .85rem; }
.permalink { margin-inline-start: auto; }
article p, li, h1, td, th { overflow-wrap: anywhere; }
pre { overflow: auto; padding: .75rem; background: var(--panel); border: 1px solid var(--line); border-radius: .3rem; }
code { font-family: ui-monospace, monospace; }
blockquote { border-inline-start: 3px solid var(--line); margin-inline: 0; padding-inline: .9rem; }
table { display: block; overflow-x: auto; border-collapse: collapse; }
td, th { border: 1px solid var(--line); padding: .25rem .5rem; }
@media print { nav, .permalink { display: none; } pre { white-space: pre-wrap; } article { break-inside: auto; } }
</style></head><body><main>
<h1>${title}</h1><p class="info">${escapeHtml(metadata)}</p>
<nav aria-label="Transcript"><a href="#message-1">First message</a><a href="#message-${chat.messages.length}">Latest message</a></nav>
`;
}

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export async function readCodexChat(threadId, codex = 'codex') {
  const server = spawn(codex, ['app-server', '--listen', 'stdio://'], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: server.stdout });
  const pending = new Map();
  let requestId = 0;
  let stopped;

  function stop(error) {
    stopped = error;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }

  server.once('error', error => stop(new Error(`Could not start Codex App Server (${error.code ?? 'spawn failed'}).`)));
  server.once('close', () => stop(new Error('Codex App Server exited. Check that Codex can start and access its local session store.')));
  server.stdin.on('error', () => stop(new Error('Could not send a request to Codex App Server.')));
  lines.on('line', line => {
    let response;
    try {
      response = JSON.parse(line);
    } catch {
      return;
    }
    const request = pending.get(response?.id);
    if (!request) return;
    pending.delete(response.id);
    if (response.error) {
      const error = new Error(`Codex App Server rejected ${request.method} (${response.error.code}).`);
      error.unsupported = response.error.code === -32601 || /unsupported|does not support|not implemented|not supported/i.test(response.error.message ?? '');
      request.reject(error);
    } else {
      request.resolve(response.result);
    }
  });

  function send(message) {
    server.stdin.write(`${JSON.stringify(message)}\n`);
  }

  function call(method, params) {
    if (stopped) return Promise.reject(stopped);
    const id = ++requestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Codex App Server timed out during ${method}.`));
      }, 30_000);
      pending.set(id, {
        method,
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      send({ id, method, params });
    });
  }

  try {
    await call('initialize', { clientInfo: { name: 'codex_chat_export', version: '1.0.0' } });
    send({ method: 'initialized' });
    const [{ thread }, messages] = await Promise.all([
      call('thread/read', { threadId }),
      readMessages(call, threadId),
    ]);
    return { title: thread.name ?? 'Codex chat', messages };
  } finally {
    lines.close();
    server.stdin.end();
    server.kill();
  }
}

async function readMessages(call, threadId) {
  const messages = [];
  const cursors = new Set();
  let cursor;
  try {
    do {
      const page = await call('thread/items/list', { threadId, limit: 100, sortDirection: 'asc', cursor });
      if (!Array.isArray(page.data)) throw new Error('Codex App Server returned an invalid history page.');
      for (const entry of page.data) {
        const message = visibleMessage(entry);
        if (message) messages.push(message);
      }
      cursor = page.nextCursor;
      if (cursor && cursors.has(cursor)) throw new Error('Codex App Server repeated a history cursor.');
      cursors.add(cursor);
    } while (cursor);
    return messages;
  } catch (error) {
    if (!error.unsupported || messages.length) throw error;
    const { thread } = await call('thread/read', { threadId, includeTurns: true });
    if (!Array.isArray(thread.turns)) throw new Error('This Codex App Server could not return chat history.');
    return thread.turns.flatMap(turn => turn.items.map(item => visibleMessage({ item })).filter(Boolean));
  }
}

function visibleMessage({ item, startedAtMs, completedAtMs }) {
  let message;
  if (item?.type === 'userMessage') {
    const text = item.content.map(part => part.type === 'text' ? part.text : '[Attachment omitted]').join('\n\n');
    if (text.trim()) message = { role: 'user', text };
  } else if (item?.type === 'agentMessage' && item.text?.trim()) {
    message = { role: 'assistant', phase: item.phase ?? 'final_answer', text: item.text };
  }
  const timestamp = startedAtMs ?? completedAtMs;
  if (message && Number.isFinite(timestamp) && Math.abs(timestamp) < 8.64e15) {
    message.timestamp = new Date(timestamp).toISOString();
  }
  return message;
}

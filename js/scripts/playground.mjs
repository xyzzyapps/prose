#!/usr/bin/env node
/**
 * Local web playground: a browser REPL backed by this interpreter.
 *
 * Serves http://127.0.0.1:4321 (override with PORT). It runs code on your
 * machine with the same powers as the CLI, so it binds to localhost only -
 * do not expose it.
 *
 * Run: npm run playground
 */

import * as http from 'node:http';
import { Lexer } from '../src/lexer/Lexer.js';
import { Parser } from '../src/parser/Parser.js';
import { Interpreter } from '../src/interpreter/Interpreter.js';
import { Environment } from '../src/core/Environment.js';

const PORT = Number(process.env.PORT || 4321);
const MAX_BODY = 1024 * 1024;

const HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Prose playground</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 2rem auto; max-width: 52rem; padding: 0 1rem; }
  h1 { font-size: 1.3rem; }
  textarea { width: 100%; height: 12rem; font: 14px/1.5 ui-monospace, monospace; padding: .6rem; box-sizing: border-box; }
  button { margin: .6rem 0; padding: .45rem 1rem; }
  pre { background: #f4f4f4; padding: .8rem; min-height: 3rem; white-space: pre-wrap; }
  .err { color: #a00; }
  .hint { color: #666; font-size: .9rem; }
</style>
</head>
<body>
<h1>Prose playground</h1>
<p class="hint">Lowercase Prose sentences. Ctrl+Enter runs.</p>
<textarea id="src">set greeting to "Hello, World".
print greeting.
list named scores exists.
scores contains 10, 20, and 30.
print sum(scores).</textarea>
<p><button id="run">Run</button></p>
<pre id="out"></pre>
<script>
const src = document.getElementById('src');
const out = document.getElementById('out');
async function run() {
  out.className = '';
  out.textContent = '...';
  try {
    const res = await fetch('/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: src.value }),
    });
    const data = await res.json();
    out.className = data.ok ? '' : 'err';
    out.textContent = data.ok ? (data.output || '(no output)') : ('Error: ' + data.error);
  } catch (e) {
    out.className = 'err';
    out.textContent = String(e);
  }
}
document.getElementById('run').onclick = run;
src.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run();
});
</script>
</body>
</html>
`;

/**
 * Parse and run a snippet with a fresh environment.
 * @param {string} source
 */
async function run(source) {
  const interpreter = new Interpreter(new Environment(), { maxSteps: 200_000 });
  try {
    const tokens = new Lexer(source, '<playground>').tokenize();
    const program = new Parser(tokens).parse();
    const result = await interpreter.interpret(program);
    return { ok: true, output: result.output };
  } catch (e) {
    return { ok: false, error: e.message, line: e.line || 0 };
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(HTML);
    return;
  }

  if (req.method === 'POST' && req.url === '/run') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', async () => {
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Expected JSON {source}' }));
        return;
      }
      const result = await run(String(payload.source ?? ''));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result));
    });
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Prose playground: http://127.0.0.1:${PORT}`);
});

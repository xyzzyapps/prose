/**
 * interpreter/WorkerEntry.js - worker_threads entry point for Prose workers.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { Interpreter } from './Interpreter.js';
import { VerbDefinition } from '../core/Environment.js';
import { createRootContext, getRuntime, runInRootContext } from './AsyncRuntime.js';
import { applyVerbBodyAsync } from './AsyncEvaluator.js';
import { RuntimeError } from '../core/Errors.js';
import { deserializeAst, deserializeValue, serializeValue, serializeAst } from './WorkerCodec.js';

const interp = new Interpreter();
if (workerData.cwd) interp.env.setCwd(workerData.cwd);
const runtime = getRuntime(interp.env);
runtime.isWorker = true;

let requestSeq = 0;
const pending = new Map();
parentPort.on('message', (msg) => {
  if (!msg || !msg.__mainResponse) return;
  const req = pending.get(msg.id);
  if (!req) return;
  pending.delete(msg.id);
  if (msg.ok) req.resolve(deserializeValue(msg.value));
  else
    req.reject(
      new RuntimeError(msg.error || 'Main-thread call failed', msg.line || 0, msg.column || 0)
    );
});
runtime.onMainThread = (body, _line, _column, env) => {
  const vars = [];
  const seen = new Set();
  let scope = env;
  while (scope) {
    for (const [name, value] of scope.variables) {
      if (seen.has(name)) continue;
      seen.add(name);
      try {
        vars.push([name, serializeValue(value)]);
      } catch {
        // Non-serializable values stay worker-local.
      }
    }
    scope = scope.parent;
  }
  return new Promise((resolve, reject) => {
    const id = ++requestSeq;
    pending.set(id, { resolve, reject });
    parentPort.postMessage({
      __mainThreadRequest: true,
      id,
      body: serializeAst(body),
      vars,
    });
  });
};

const body = deserializeAst(workerData.body);
const slots = deserializeAst(workerData.slots);
const def = new VerbDefinition(
  workerData.name,
  slots.map((s) => s.type),
  body,
  interp.env
);
def.slots = slots;
def.async = true;

const args = [];
for (const item of workerData.args || []) args.push(deserializeValue(item));

const ctx = createRootContext(interp);
runInRootContext(ctx, async () => {
  try {
    const result = await applyVerbBodyAsync(interp, workerData.name, def, args, 0, 0);
    parentPort.postMessage({ ok: true, value: serializeValue(result) });
  } catch (e) {
    parentPort.postMessage({
      ok: false,
      error: e && e.message ? e.message : String(e),
      errorName: e && e.name ? e.name : 'Error',
      line: e && e.line ? e.line : 0,
      column: e && e.column ? e.column : 0,
    });
  }
});

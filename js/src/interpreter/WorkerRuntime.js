/**
 * interpreter/WorkerRuntime.js - run worker definitions in real JS threads.
 */

import { Worker } from 'node:worker_threads';
import { RuntimeError, CancelledError, ThreadAffinityError } from '../core/Errors.js';
import { createTask, throwIfCancelled } from './AsyncRuntime.js';
import { ReturnSignal } from './Signals.js';
import { serializeAst, deserializeAst, deserializeValue, serializeValue } from './WorkerCodec.js';
import { execBlockAsync } from './AsyncEvaluator.js';
import { Interpreter } from './Interpreter.js';
import { Environment } from '../core/Environment.js';

/**
 * Start a worker definition on a worker_thread.
 * @param {import('./Interpreter.js').Interpreter} interp
 * @param {string} name
 * @param {object} def
 * @param {any[]} args
 * @param {number} line
 * @param {number} column
 */
export function startWorkerTask(interp, name, def, args, line, column) {
  return createTask(
    interp,
    async (ctx) => {
      throwIfCancelled(ctx);
      const workerData = {
        name,
        body: serializeAst(def.body),
        slots: serializeAst(def.slots || def.params.map((type) => ({ role: null, type }))),
        args: args.map(serializeValue),
        cwd: interp.env.getCwd(),
      };
      return await new Promise((resolve, reject) => {
        let settled = false;
        let terminated = false;
        let worker;
        const requestTasks = new Set();
        const stopWorker = () => {
          if (terminated || !worker) return;
          terminated = true;
          worker.terminate().catch(() => {});
        };
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          ctx.abortController.signal.removeEventListener('abort', onAbort);
          for (const task of [...requestTasks]) task.cancel();
          requestTasks.clear();
          stopWorker();
          fn(value);
        };
        const onAbort = () => {
          finish(reject, new CancelledError(`Worker "${name}" was cancelled`));
        };
        try {
          worker = new Worker(new URL('./WorkerEntry.js', import.meta.url), {
            workerData,
            execArgv: [],
          });
        } catch (e) {
          reject(new RuntimeError(`Cannot start worker "${name}": ${e.message}`, line, column));
          return;
        }
        const signal = ctx.abortController.signal;
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
        worker.on('message', (msg) => {
          if (settled) return;
          if (msg && msg.__mainThreadRequest) {
            const runRequest = async () => {
              const rootEnv = interp.env.root();
              let requestEnv = rootEnv;
              if (Array.isArray(msg.vars) && msg.vars.length > 0) {
                requestEnv = new Environment(rootEnv);
                for (const [name, data] of msg.vars) {
                  requestEnv.define(name, deserializeValue(data));
                }
              }
              const mainInterp = new Interpreter(requestEnv, { debug: interp.debug });
              mainInterp.outputBuffer = interp.outputBuffer;
              let value;
              try {
                const bodyAst = deserializeAst(msg.body);
                try {
                  value = await execBlockAsync(mainInterp, bodyAst);
                } catch (e) {
                  if (e instanceof ReturnSignal) value = e.value;
                  else throw e;
                }
                if (settled) return;
                worker.postMessage({
                  __mainResponse: true,
                  id: msg.id,
                  ok: true,
                  value: serializeValue(value),
                });
              } catch (e) {
                if (settled) return;
                worker.postMessage({
                  __mainResponse: true,
                  id: msg.id,
                  ok: false,
                  error: e && e.message ? e.message : String(e),
                  line: e && e.line ? e.line : 0,
                  column: e && e.column ? e.column : 0,
                });
              }
            };
            const requestTask = createTask(interp, runRequest, 'main-thread-request');
            requestTasks.add(requestTask);
            requestTask.promise.finally(() => requestTasks.delete(requestTask)).catch(() => {});
            return;
          }
          if (msg && msg.ok) {
            finish(resolve, deserializeValue(msg.value));
          } else if (msg && msg.errorName === 'ThreadAffinityError') {
            finish(
              reject,
              new ThreadAffinityError(msg.error, msg.line || line, msg.column || column)
            );
          } else {
            finish(
              reject,
              new RuntimeError(
                `Worker "${name}" failed: ${msg ? msg.error : 'no response'}`,
                line,
                column
              )
            );
          }
        });
        worker.once('error', (err) => {
          finish(reject, new RuntimeError(`Worker "${name}" failed: ${err.message}`, line, column));
        });
        worker.once('exit', (code) => {
          if (!settled && code !== 0) {
            finish(
              reject,
              new RuntimeError(`Worker "${name}" exited with code ${code}`, line, column)
            );
          }
        });
      });
    },
    `worker:${name}`
  );
}

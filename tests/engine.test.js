import test from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../src/engine.js";

class FakeWorker {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.commands = [];
    this.terminated = false;
    FakeWorker.instances.push(this);
  }
  postMessage(command) {
    this.commands.push(command);
    if (command === "uci") queueMicrotask(() => this.emit("uciok"));
    if (command === "isready") queueMicrotask(() => this.emit("readyok"));
  }
  emit(data) { this.onmessage?.({ data }); }
  terminate() { this.terminated = true; }
}

async function setup(t) {
  FakeWorker.instances = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const previous = globalThis.Worker;
  globalThis.Worker = FakeWorker;
  t.after(() => { if (previous === undefined) delete globalThis.Worker; else globalThis.Worker = previous; });
  const engine = new Engine("engine/stockfish.js");
  await engine.init();
  return engine;
}

test("uses a bounded search and accepts the engine's complete result", async t => {
  const engine = await setup(t);
  const worker = FakeWorker.instances[0];
  const pending = engine.analyze("position", 2, () => {});
  assert.ok(worker.commands.includes("go movetime 20000 depth 20"));
  worker.emit("info depth 12 multipv 1 score cp 10 pv e2e4");
  worker.emit("info depth 12 multipv 2 score cp -10 pv d2d4");
  worker.emit("bestmove e2e4");
  const result = await pending;
  assert.equal(result.lines[0].depth, 12);
  assert.equal(result.recovered, false);
  assert.equal(worker.terminated, false);
  engine.stop();
});

test("recovers a complete snapshot when the worker fails to stop and starts a fresh worker next time", async t => {
  const engine = await setup(t);
  const worker = FakeWorker.instances[0];
  const pending = engine.analyze("position", 2, () => {});
  worker.emit("info depth 11 multipv 1 score cp 10 pv e2e4");
  worker.emit("info depth 11 multipv 2 score cp -10 pv d2d4");
  worker.emit("info depth 12 multipv 1 score cp 15 pv e2e4");
  t.mock.timers.tick(35000);
  const result = await pending;
  assert.equal(result.lines[0].depth, 11);
  assert.equal(result.recovered, true);
  assert.equal(worker.terminated, true);
  const next = engine.analyze("other", 1, () => {});
  await new Promise(resolve => setImmediate(resolve));
  const replacement = FakeWorker.instances[1];
  assert.ok(replacement.commands.includes("go movetime 20000 depth 20"));
  replacement.emit("info depth 9 score cp 7 pv e7e5");
  replacement.emit("bestmove e7e5");
  assert.equal((await next).lines[0].uci, "e7e5");
  engine.stop();
});

test("reports a stalled worker without a complete snapshot as an error", async t => {
  const engine = await setup(t);
  const pending = engine.analyze("position", 2, () => {});
  const rejected = assert.rejects(pending, /no completó todas las alternativas/);
  FakeWorker.instances[0].emit("info depth 10 multipv 1 score cp 1 pv e2e4");
  t.mock.timers.tick(35000);
  await rejected;
  assert.equal(FakeWorker.instances[0].terminated, true);
  engine.stop();
});

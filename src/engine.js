export function engineLines(count) {
  let depth = 0;
  let pending = new Map();
  let complete = null;
  return {
    add(line) {
      const parts = line.trim().split(/\s+/);
      const d = parts.indexOf("depth"), s = parts.indexOf("score");
      const p = parts.indexOf("pv"), m = parts.indexOf("multipv");
      if (parts[0] !== "info" || d < 0 || s < 0 || p < 0 || !parts[p + 1] ||
          parts.includes("lowerbound") || parts.includes("upperbound") ||
          !["cp", "mate"].includes(parts[s + 1])) return;
      const nextDepth = Number(parts[d + 1]), index = m < 0 ? 1 : Number(parts[m + 1]), value = Number(parts[s + 2]);
      if (!Number.isInteger(nextDepth) || nextDepth < 1 || !Number.isInteger(index) ||
          index < 1 || index > count || !Number.isInteger(value)) return;
      if (nextDepth < depth) return;
      if (nextDepth > depth) { depth = nextDepth; pending = new Map(); }
      pending.set(index, { uci: parts[p + 1], score: { type: parts[s + 1], value }, depth });
      if (pending.size === count) complete = Array.from({ length: count }, (_, i) => pending.get(i + 1));
    },
    result() { return complete; }
  };
}

export class Engine {
  constructor(url) {
    this.worker = new Worker(url);
    this.waiter = null;
    this.failed = null;
    this.worker.onmessage = event => {
      for (const line of String(event.data).split(/\r?\n/)) {
        if (this.waiter) this.waiter.line(line);
      }
    };
    this.worker.onerror = event => this.fail(new Error(`Error de Stockfish: ${event.message || "no se pudo iniciar el motor"}`));
  }
  fail(error) {
    this.failed = error;
    if (this.waiter) this.waiter.reject(error);
  }
  stop() {
    this.fail(new Error("Análisis cancelado."));
    this.worker.terminate();
  }
  commandUntil(command, expected) {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error("Stockfish no respondió a tiempo.")), 15000);
      const finish = error => {
        clearTimeout(timer);
        this.waiter = null;
        if (error) reject(error); else resolve();
      };
      this.waiter = { line: line => { if (line.trim() === expected) finish(); }, reject: finish };
      this.worker.postMessage(command);
    });
  }
  async init() {
    await this.commandUntil("uci", "uciok");
    await this.commandUntil("isready", "readyok");
  }
  analyze(fen, count, onDepth) {
    if (this.failed) return Promise.reject(this.failed);
    const collector = engineLines(count);
    return new Promise((resolve, reject) => {
      let stopped = false;
      let timeout;
      let guard;
      const finish = (error, value) => {
        clearTimeout(timeout);
        clearTimeout(guard);
        this.waiter = null;
        if (error) reject(error); else resolve(value);
      };
      const stop = () => {
        if (stopped) return;
        stopped = true;
        this.worker.postMessage("stop");
        guard = setTimeout(() => finish(new Error("Stockfish no respondió al detener el análisis.")), 5000);
      };
      this.waiter = {
        line: line => {
          collector.add(line);
          const result = collector.result();
          if (result) {
            onDepth(result[0].depth);
            if (result[0].depth >= 20) stop();
          }
          if (line.startsWith("bestmove ")) {
            if (!result) finish(new Error("Stockfish no completó todas las alternativas dentro del tiempo disponible."));
            else finish(null, result);
          }
        },
        reject: error => finish(error)
      };
      this.worker.postMessage(`setoption name MultiPV value ${count}`);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage("go infinite");
      timeout = setTimeout(stop, 20000);
    });
  }
}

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
      pending.set(index, { uci: parts[p + 1], score: { type: parts[s + 1], value }, depth, pv: parts.slice(p + 1).filter(move => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) });
      if (pending.size === count) complete = Array.from({ length: count }, (_, i) => pending.get(i + 1));
    },
    result() { return complete; }
  };
}

export class Engine {
  constructor(url) {
    this.url = url;
    this.waiter = null;
    this.failed = null;
    this.name = null;
    this.createWorker();
  }
  createWorker() {
    this.worker = new Worker(this.url);
    this.worker.onmessage = event => {
      for (const line of String(event.data).split(/\r?\n/)) {
        if (line.startsWith("id name ")) this.name = line.slice(8).trim();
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
    this.discardWorker();
  }
  discardWorker() {
    if (!this.worker) return;
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
    this.worker = null;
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
  async analyze(fen, count, onDepth) {
    if (this.failed) throw this.failed;
    if (!this.worker) {
      this.createWorker();
      await this.init();
    }
    const collector = engineLines(count);
    return new Promise((resolve, reject) => {
      let guard;
      const finish = (error, value) => {
        clearTimeout(guard);
        this.waiter = null;
        if (error) reject(error); else resolve(value);
      };
      this.waiter = {
        line: line => {
          collector.add(line);
          const result = collector.result();
          if (result) onDepth(result[0].depth);
          if (line.startsWith("bestmove ")) {
            if (!result) finish(new Error("Stockfish no completó todas las alternativas dentro del tiempo disponible."));
            else finish(null, { lines: result, recovered: false });
          }
        },
        reject: error => finish(error)
      };
      guard = setTimeout(() => {
        const result = collector.result();
        this.discardWorker();
        if (!result) finish(new Error("Stockfish no completó todas las alternativas dentro del tiempo disponible."));
        else finish(null, { lines: result, recovered: true });
      }, 45000);
      this.worker.postMessage(`setoption name MultiPV value ${count}`);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage("go movetime 30000 depth 20");
    });
  }
}

import "./style.css";
import { parseGame, selectStart, legalCount, classify, toWhite, formatScore, optionLabel, terminalScore, groupMoves, optionSummary, optionCountPercent } from "./chess-analysis.js";
import { Engine } from "./engine.js";
import { createPdf, savePdf } from "./pdf.js";

const $ = id => document.getElementById(id);
let engine = null;
let game = null;
let rows = [];

function cell(row, text) {
  const td = document.createElement("td");
  td.textContent = text;
  row.append(td);
}

function describeMove(row, move) {
  cell(row, move?.san || "");
  cell(row, move?.theory ? "Teoría" : move ? formatScore(move.score) : "");
  cell(row, move && !move.theory ? optionLabel(move) : "");
  cell(row, move && !move.theory ? String(move.depth) : "");
}

function render() {
  const h = game.headers;
  $("metadata").textContent = `${h.White || "Blancas"} (${h.WhiteElo || "—"}) — ${h.Black || "Negras"} (${h.BlackElo || "—"}) · ${h.Date || "Fecha desconocida"} · ${h.Result || "*"} · ${h.TimeControl || "Ritmo no indicado"} · ${h.ECO || "ECO no indicado"}`;
  const summary = optionSummary(rows);
  $("summary-rows").replaceChildren();
  $("available-rows").replaceChildren();
  for (const [side, label, name] of [["w", "Blancas", h.White], ["b", "Negras", h.Black]]) {
    const result = summary[side];
    const tr = document.createElement("tr");
    const player = `${label}${name ? ` · ${name}` : ""}`;
    cell(tr, player);
    cell(tr, String(result.total));
    for (const count of result.counts) cell(tr, optionCountPercent(count, result.total));
    $("summary-rows").append(tr);
    const availableRow = document.createElement("tr");
    cell(availableRow, player);
    cell(availableRow, String(result.total));
    for (const count of [...result.available].reverse()) cell(availableRow, String(count));
    $("available-rows").append(availableRow);
  }
  $("rows").replaceChildren();
  for (const item of rows) {
    const tr = document.createElement("tr");
    cell(tr, `${item.number}.`);
    describeMove(tr, item.w);
    describeMove(tr, item.b);
    const td = document.createElement("td");
    const input = document.createElement("textarea");
    input.rows = 2;
    input.value = item.notes;
    input.setAttribute("aria-label", `Notas de la jugada ${item.number}`);
    input.addEventListener("input", () => { item.notes = input.value; });
    td.append(input);
    tr.append(td);
    $("rows").append(tr);
  }
  $("preview").hidden = false;
}

$("pgn-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    $("pgn").value = await file.text();
    $("error").textContent = "";
  } catch (error) {
    $("error").textContent = `No se pudo leer el archivo: ${error.message}`;
  }
});

$("cancel").addEventListener("click", () => {
  if (engine) engine.stop();
});

$("analyze").addEventListener("click", async () => {
  $("error").textContent = "";
  $("engine-notice").textContent = "";
  let parsed;
  let selected;
  try {
    parsed = parseGame($("pgn").value);
    selected = selectStart(parsed.moves, Number($("start-move").value), $("start-side").value);
  } catch (error) {
    $("error").textContent = error.message;
    return;
  }
  if (game && !confirm("Al iniciar otro análisis se perderán el resultado y las notas actuales. ¿Continuar?")) return;
  game = null;
  rows = [];
  $("preview").hidden = true;
  $("analyze").disabled = true;
  $("pgn").disabled = true;
  $("pgn-file").disabled = true;
  $("start-move").disabled = true;
  $("start-side").disabled = true;
  $("cancel").hidden = false;
  $("progress-box").hidden = false;
  const total = selected.filter(item => !item.theory).length;
  $("progress").max = total;
  $("progress").value = 0;
  $("progress-text").textContent = "Iniciando Stockfish…";
  try {
    engine = new Engine(`${import.meta.env.BASE_URL}engine/stockfish.js`);
    await engine.init();
    const analyzed = [];
    let completed = 0;
    let recoveries = 0;
    const reportRecovery = result => {
      if (result.recovered) {
        recoveries++;
        $("engine-notice").textContent = `Stockfish tardó en responder ${recoveries} ${recoveries === 1 ? "vez" : "veces"}. Se ha utilizado el último análisis completo disponible y se ha reiniciado el motor.`;
      }
      return result.lines;
    };
    for (const { move, theory } of selected) {
      if (theory) {
        analyzed.push({ ...move, theory: true });
        continue;
      }
      const progress = (kind, depth) => {
        $("progress-text").textContent = `Jugada ${completed + 1} de ${total} (${move.color === "w" ? "blancas" : "negras"} ${move.san}) · ${kind} · profundidad ${depth}`;
      };
      progress("analizando alternativas", 0);
      const lines = reportRecovery(await engine.analyze(move.before, Math.min(6, legalCount(move.before)), depth => progress("analizando alternativas", depth)));
      const result = classify(lines, move);
      let score = terminalScore(move.after);
      let scoreDepth = null;
      if (!score && result.line) score = toWhite(result.line.score, move.color);
      if (!score) {
        progress("valorando jugada fuera de las alternativas", 0);
        const after = reportRecovery(await engine.analyze(move.after, 1, depth => progress("valorando jugada fuera de las alternativas", depth)));
        score = toWhite(after[0].score, move.color === "w" ? "b" : "w");
        scoreDepth = after[0].depth;
      }
      analyzed.push({ ...move, rank: result.rank, count: result.count, score, depth: lines[0].depth, scoreDepth });
      $("progress").value = ++completed;
    }
    game = parsed;
    rows = groupMoves(analyzed);
    render();
    $("progress-text").textContent = `Análisis completado: ${completed} jugadas; ${analyzed.length - completed} teóricas.`;
    $("preview").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    $("error").textContent = error.message;
    $("progress-text").textContent = "Análisis no completado.";
  } finally {
    if (engine) engine.stop();
    engine = null;
    $("analyze").disabled = false;
    $("pgn").disabled = false;
    $("pgn-file").disabled = false;
    $("start-move").disabled = false;
    $("start-side").disabled = false;
    $("cancel").hidden = true;
  }
});

$("pdf").addEventListener("click", async () => {
  $("pdf-status").textContent = "";
  try {
    const pdf = createPdf(game.headers, rows);
    $("pdf-status").textContent = await savePdf(pdf);
  } catch (error) {
    $("pdf-status").textContent = `No se pudo generar el PDF: ${error.message}`;
  }
});

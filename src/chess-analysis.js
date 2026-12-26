import { Chess } from "chess.js";

export function parseGame(pgn) {
  if (!pgn.trim()) throw new Error("Introduce una partida PGN.");
  const chess = new Chess();
  try { chess.loadPgn(pgn); } catch (error) {
    throw new Error(`No se pudo leer el PGN: ${error.message}`);
  }
  const moves = chess.history({ verbose: true });
  if (!moves.length) throw new Error("El PGN no contiene jugadas.");
  return { headers: chess.getHeaders(), moves };
}

export function legalCount(fen) {
  return new Chess(fen).moves({ verbose: true }).length;
}

export function uci(move) {
  return move.from + move.to + (move.promotion || "");
}

export function selectStart(moves, start, side = "w") {
  if (!Number.isSafeInteger(start) || start < 1) throw new Error("Indica un número de jugada inicial válido.");
  if (!["w", "b"].includes(side)) throw new Error("Indica un bando inicial válido.");
  const selected = moves.map(move => {
    const number = Number(move.before.split(" ")[5]);
    return { move, theory: number < start || (number === start && side === "b" && move.color === "w") };
  });
  if (!selected.some(item => !item.theory)) {
    throw new Error("La jugada inicial es posterior a la última jugada de la partida.");
  }
  return selected;
}

export function toWhite(score, side) {
  return { type: score.type, value: side === "w" ? score.value : -score.value };
}

export function formatScore(score) {
  if (!score) return "—";
  if (score.type === "mate") return `#${score.value < 0 || Object.is(score.value, -0) ? "-" : "+"}${Math.abs(score.value)}`;
  return `${score.value >= 0 ? "+" : ""}${(score.value / 100).toFixed(2)}`;
}

export function acceptable(score) {
  return score.type === "mate" ? score.value > 0 : score.value > -90;
}

export function classify(lines, move) {
  const count = lines.filter(line => acceptable(line.score)).length;
  const index = lines.findIndex(line => line.uci === uci(move));
  return { count, rank: index < 0 ? null : index + 1, line: index < 0 ? null : lines[index] };
}

// Scores here are from the side to move. Mate distances are not centipawns.
export const RELATIVE_THRESHOLDS = [30, 50];

export function withinMargin(best, candidate, tolerance) {
  if (best.type === "cp" && candidate.type === "cp") return best.value - candidate.value <= tolerance;
  if (best.type === "mate" && candidate.type === "mate") return Math.sign(best.value) === Math.sign(candidate.value);
  return false;
}

export function relativeOptions(lines) {
  if (!lines.length) throw new Error("Faltan alternativas para calcular el margen.");
  return Object.fromEntries(RELATIVE_THRESHOLDS.map(tolerance => [tolerance,
    lines.filter(line => withinMargin(lines[0].score, line.score, tolerance)).length]));
}

export function relativeLabel(move) {
  if (!move?.relative) return "—";
  return RELATIVE_THRESHOLDS.map(tolerance => {
    const count = move.relative[tolerance];
    return String(count) + (count === 6 && move.legalMoves > 6 ? "+" : "");
  }).join("/");
}

export function relativeSummary(rows) {
  const summary = Object.fromEntries(["w", "b"].map(side => [side, {
    total: 0, within30: Array(7).fill(0), within50: Array(7).fill(0)
  }]));
  for (const row of rows) for (const side of ["w", "b"]) {
    const move = row[side];
    if (!move || move.theory || !move.relative) continue;
    const counts = RELATIVE_THRESHOLDS.map(t => move.relative[t]);
    if (counts.some(n => !Number.isInteger(n) || n < 1 || n > 6) || counts[0] > counts[1]) {
      throw new Error("El margen de maniobra de una jugada no es válido.");
    }
    summary[side].total++;
    summary[side].within30[counts[0]]++;
    summary[side].within50[counts[1]]++;
  }
  return summary;
}

export function optionLabel(item) {
  return `${item.rank === null ? "Fuera" : item.rank}/${item.count}`;
}

export function terminalScore(fen) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { type: "mate", value: chess.turn() === "w" ? -0 : 0 };
  if (chess.isGameOver()) return { type: "cp", value: 0 };
  return null;
}

export function groupMoves(moves) {
  const rows = [];
  for (const move of moves) {
    const number = Number(move.before.split(" ")[5]);
    let row = rows[rows.length - 1];
    if (!row || row.number !== number || row[move.color]) {
      row = { number, w: null, b: null, notes: "" };
      rows.push(row);
    }
    row[move.color] = move;
  }
  return rows;
}

export function optionSummary(rows) {
  const summary = Object.fromEntries(["w", "b"].map(side => [side, {
    total: 0, counts: Array(7).fill(0), available: Array(7).fill(0)
  }]));
  for (const row of rows) {
    for (const side of ["w", "b"]) {
      const move = row[side];
      if (!move || move.theory) continue;
      if (move.rank !== null && (!Number.isInteger(move.rank) || move.rank < 1 || move.rank > 6)) {
        throw new Error("La clasificación de una jugada analizada no es válida.");
      }
      if (!Number.isInteger(move.count) || move.count < 0 || move.count > 6) {
        throw new Error("El número de opciones analizadas que aguantan no es válido.");
      }
      const result = summary[side];
      result.total++;
      result.counts[move.rank === null ? 6 : move.rank - 1]++;
      result.available[move.count]++;
    }
  }
  return summary;
}

export function optionPercent(count, total) {
  return total ? `${(count * 100 / total).toFixed(1)} %` : "—";
}

export function optionCountPercent(count, total) {
  return `${count} - ${optionPercent(count, total)}`;
}

import { Chess } from "chess.js";
import { toWhite, uci, optionSummary, relativeSummary } from "./chess-analysis.js";

// A JSON number cannot preserve negative zero; the winner resolves terminal mate signs.
function exportScore(score) {
  if (!score) return null;
  return score.type === "mate" ? { type: "mate", value: score.value, winner: score.value < 0 || Object.is(score.value, -0) ? "b" : "w" }
    : { type: "cp", value: score.value };
}

function sanForMove(fen, move) {
  try { return new Chess(fen).move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] }).san; } catch { return null; }
}

export function createGameExport(headers, rows, metadata, exportedAt = new Date().toISOString()) {
  const moves = [];
  for (const row of rows) for (const side of ["w", "b"]) {
    const move = row[side];
    if (!move) continue;
    const base = { ply: moves.length + 1, moveNumber: row.number, side, fenBefore: move.before,
      fenAfter: move.after, played: { san: move.san, uci: uci(move) }, theory: !!move.theory, notesForFullMove: row.notes || null };
    if (move.theory) { moves.push({ ...base, analysis: null }); continue; }
    const best = move.lines[0].score;
    const chosen = move.rank == null ? null : move.lines[move.rank - 1];
    const loss = best.type === "cp" && chosen?.score.type === "cp" ? Math.max(0, best.value - chosen.score.value) : null;
    moves.push({ ...base, analysis: { legalMoves: move.legalMoves, analyzedOptions: move.lines.length,
      bestScore: exportScore(toWhite(best, side)), playedScore: exportScore(move.score), playedRank: move.rank,
      optionsHolding: move.count, within30: move.relative[30], within50: move.relative[50],
      alternativesDepth: move.depth, playedDepth: move.scoreDepth, playedEvaluationSource: move.playedSource,
      playedPvUci: move.playedPv, comparableRootLossCp: loss,
      alternatives: move.lines.map((line, index) => ({ rank: index + 1, uci: line.uci,
        san: sanForMove(move.before, line.uci), score: exportScore(toWhite(line.score, side)), depth: line.depth,
        pvUci: line.pv || [line.uci] })) } });
  }
  return { schema: "mister-chess-game-analysis", version: 1, exportedAt, scorePerspective: "white",
    scoreUnits: { cp: "centipawns", mate: "mate in moves; winner identifies sign including mate 0" },
    settings: { startMove: metadata.startMove, startSide: metadata.startSide, engineName: metadata.engineName,
      engineBuild: "engine/stockfish-19-lite-single.js", enginePackageVersion: "19.0.2",
      engineWasmSha256: "ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de", sourceRef: "https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2", timeLimitMs: 30000,
      targetDepth: 20, multiPvMax: 6, holdingThresholdCp: 90, relativeThresholdsCp: [30, 50],
      mateComparison: "same sign, no conversion of mate distances to centipawns", startedAt: metadata.startedAt,
      finishedAt: metadata.finishedAt, engineRecoveries: metadata.recoveries },
    headers, pgn: metadata.pgn, moveCount: moves.length, summary: { options: optionSummary(rows), relative: relativeSummary(rows) }, moves };
}

export async function saveGameExport(data, browser = window) {
  const filename = `analisis-ajedrez-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  if (browser.showSaveFilePicker) {
    try {
      const handle = await browser.showSaveFilePicker({ suggestedName: filename, types: [{ description: "Análisis JSON", accept: { "application/json": [".json"] } }] });
      const writable = await handle.createWritable();
      await writable.write(blob); await writable.close();
      return "Archivo JSON guardado.";
    } catch (error) {
      if (error.name === "AbortError") return "Guardado cancelado.";
      if (!["NotAllowedError", "SecurityError", "NotSupportedError"].includes(error.name)) throw error;
    }
  }
  const url = browser.URL.createObjectURL(blob);
  const link = browser.document.createElement("a");
  link.href = url; link.download = filename;
  browser.document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); browser.setTimeout(() => browser.URL.revokeObjectURL(url), 1000); }
  return "Se ha solicitado la descarga del JSON.";
}

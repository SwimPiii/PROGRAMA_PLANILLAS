import test from "node:test";
import assert from "node:assert/strict";
import { relativeOptions, relativeLabel, relativeSummary, parseGame, groupMoves, classify, toWhite, terminalScore } from "../src/chess-analysis.js";
import { engineLines } from "../src/engine.js";
import { createGameExport, saveGameExport } from "../src/export.js";
import { createPdf } from "../src/pdf.js";
const cp = value => ({ type: "cp", value });
const mate = value => ({ type: "mate", value });
const line = (uci, score, pv = [uci]) => ({ uci, score, depth: 20, pv });

test("relative counts work in already lost or won positions, inclusive of both thresholds", () => {
  const lines = [-300, -330, -331, -350, -351, -500].map((value, i) => line(`m${i}`, cp(value)));
  assert.deepEqual(relativeOptions(lines), { 30: 2, 50: 4 });
  assert.deepEqual(relativeOptions([line("a", cp(500)), line("b", cp(469)), line("c", cp(449))]), { 30: 1, 50: 2 });
  assert.equal(relativeLabel({ relative: { 30: 6, 50: 6 }, legalMoves: 20 }), "6+/6+");
  assert.equal(relativeLabel({ relative: { 30: 6, 50: 6 }, legalMoves: 6 }), "6/6");
  assert.equal(relativeLabel({ relative: { 30: 1, 50: 2 }, legalMoves: 2 }), "1/2");
});

test("mate outcomes are not converted to fabricated centipawns", () => {
  assert.deepEqual(relativeOptions([line("a", mate(2)), line("b", mate(8)), line("c", cp(900)), line("d", mate(-1))]), { 30: 2, 50: 2 });
  assert.deepEqual(relativeOptions([line("a", mate(-5)), line("b", mate(-2))]), { 30: 2, 50: 2 });
  assert.deepEqual(relativeOptions([line("a", cp(-900)), line("b", mate(-5))]), { 30: 1, 50: 1 });
});

test("sums each relative histogram and excludes theory and missing legacy data", () => {
  const result = relativeSummary([{ w: { theory: true }, b: { relative: { 30: 1, 50: 3 } } }, { w: { relative: { 30: 2, 50: 6 } }, b: null }]);
  assert.equal(result.w.total, 1);
  assert.equal(result.w.within30[2], 1);
  assert.equal(result.w.within50[6], 1);
  assert.equal(result.b.within30[1], 1);
  assert.equal(result.b.within50[3], 1);
  assert.throws(() => relativeSummary([{ w: { relative: { 30: 4, 50: 1 } } }]), /no es válido/);
});

test("retains full UCI variations from a complete engine snapshot", () => {
  const collector = engineLines(1);
  collector.add("info depth 20 score cp 20 pv e2e4 e7e5 g1f3 b8c6");
  assert.deepEqual(collector.result()[0].pv, ["e2e4", "e7e5", "g1f3", "b8c6"]);
});

const metadata = { pgn: "[Event \"Test\"]\n\n1. e4 {nota} e5 2. Nf3 *", startMove: 1, startSide: "b", startedAt: "2026-12-26T08:00:00Z", finishedAt: "2026-12-26T08:01:00Z", engineName: "Test engine", recoveries: 0 };
function reportMove(move, lines, source = "multipv") {
  const result = classify(lines, move);
  return { ...move, rank: result.rank, count: result.count, relative: relativeOptions(lines), legalMoves: 20,
    lines, score: result.line ? toWhite(result.line.score, move.color) : cp(60), depth: 20, scoreDepth: source === "after-move" ? 16 : 20,
    playedSource: source, playedPv: [move.from + move.to, "g1f3"] };
}

test("exports all half-moves, actual and best alternatives, white scores, notes and PGN without invented off-list ranks", () => {
  const { headers, moves } = parseGame(metadata.pgn);
  const rows = groupMoves([{ ...moves[0], theory: true },
    reportMove(moves[1], [line("c7c5", cp(20), ["c7c5", "g1f3"]), line("e7e5", cp(-10), ["e7e5", "g1f3"]), line("e7e6", cp(-65))]),
    reportMove(moves[2], [line("f1c4", cp(50))], "after-move")]);
  rows[0].notes = "Mi nota";
  const output = createGameExport(headers, rows, metadata, "2026-12-26T08:03:00Z");
  assert.equal(output.schema, "mister-chess-game-analysis");
  assert.equal(output.settings.enginePackageVersion, "19.0.2");
  assert.equal(output.settings.engineBuild, "engine/stockfish-19-lite-single.js");
  assert.equal(output.pgn, metadata.pgn);
  assert.equal(output.moveCount, 3);
  assert.equal(output.moves[0].analysis, null);
  assert.equal(output.moves[1].notesForFullMove, "Mi nota");
  assert.equal(output.moves[1].fenBefore, moves[1].before);
  assert.equal(output.moves[1].played.uci, "e7e5");
  assert.equal(output.moves[1].analysis.bestScore.value, -20);
  assert.equal(output.moves[1].analysis.playedScore.value, 10);
  assert.equal(output.moves[1].analysis.comparableRootLossCp, 30);
  assert.equal(output.moves[1].analysis.alternatives[0].san, "c5");
  assert.deepEqual(output.moves[1].analysis.alternatives[0].pvUci, ["c7c5", "g1f3"]);
  assert.equal(output.moves[2].analysis.playedRank, null);
  assert.equal(output.moves[2].analysis.playedEvaluationSource, "after-move");
  assert.equal(output.moves[2].analysis.playedDepth, 16);
  assert.equal(output.moves[2].analysis.comparableRootLossCp, null);
  assert.equal(output.summary.relative.b.within30[2], 1);
  const pdf = createPdf(headers, rows), page = pdf.internal.pages[pdf.getNumberOfPages()].join("\n");
  assert.match(page, /Margen de maniobra/); assert.match(page, /0,30/); assert.match(page, /0,50/);
});

test("exports black terminal mate with explicit winner despite JSON negative zero", () => {
  const { headers, moves } = parseGame('[SetUp "1"]\n[FEN "8/8/8/8/8/6k1/5q2/7K b - - 0 1"]\n\n1... Qg2# 0-1');
  const move = reportMove(moves[0], [line("f2g2", mate(1))]);
  move.score = terminalScore(move.after); move.playedSource = "terminal"; move.scoreDepth = null;
  const output = JSON.parse(JSON.stringify(createGameExport(headers, groupMoves([move]), { ...metadata })));
  assert.equal(output.moves[0].analysis.playedScore.type, "mate");
  assert.equal(output.moves[0].analysis.playedScore.winner, "b");
  assert.equal(output.moves[0].analysis.playedScore.value, 0);
});

test("JSON file picker writes actual parseable UTF-8 data and cancellation is not a download", async () => {
  let captured;
  const browser = { showSaveFilePicker: async () => ({ createWritable: async () => ({ write: async blob => { captured = await blob.text(); }, close: async () => {} }) }) };
  assert.equal(await saveGameExport({ notes: "análisis" }, browser), "Archivo JSON guardado.");
  assert.deepEqual(JSON.parse(captured), { notes: "análisis" });
  assert.equal(await saveGameExport({}, { showSaveFilePicker: async () => { throw new DOMException("cancel", "AbortError"); } }), "Guardado cancelado.");
});

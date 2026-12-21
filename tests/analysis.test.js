import test from "node:test";
import assert from "node:assert/strict";
import { acceptable, classify, formatScore, groupMoves, optionLabel, optionSummary, optionCountPercent, parseGame, selectStart, terminalScore, toWhite } from "../src/chess-analysis.js";
import { engineLines } from "../src/engine.js";
import { createPdf, savePdf } from "../src/pdf.js";

const sample = `[Event "Liga Madrileña 2026-2027"]
[Site "Expansion"]
[Date "2026.12.20"]
[Round "4"]
[White "Enrique Iriarte"]
[Black "Ismael Fernández Saez"]
[Result "1-0"]
[WhiteElo "1920"]
[BlackElo "1909"]
[TimeControl "90 + 30"]

1. Nf3 d5 2. g3 Nf6 3. Bg2 c5 4. d4 Nc6 5. O-O e6 6. c4 dxc4 7. dxc5 Qxd1 8.
Rxd1 Bxc5 9. Nbd2 c3 10. bxc3 O-O 11. Nb3 Bb6 12. Ba3 Re8 13. Nfd4 Ne5 14. Nb5
Nc4 15. Bc5 Bd7 16. a4 $6 a6 $2 17. Nd6 Nxd6 18. Rxd6 Bc7 19. Rd3 Bc6 20. Bxc6 bxc6
21. f3 e5 22. e4 Rad8 23. Rad1 Rxd3 24. Rxd3 h6 $2 25. Nd2 $9 Rd8 26. Rxd8+ Bxd8
27. Nc4 Nd7 28. Be3 Bc7 29. Kf2 Kf8 30. Ke2 Ke7 31. Kd3 f6 32. g4 Kd8 33. Kc2
Kc8 34. Kb3 Kb7 35. Kb4 Bb8 $2 36. a5 $9 Bc7 $6 37. Bc5 Kb8 $2 38. h4 Kc8 39. Be7 g5
40. h5 $1 Bd8 41. Bc5 $2 Bc7 42. Be7 Bb8 43. Nb6+ Nxb6 $2 44. axb6 Kb7 1-0`;
const cp = value => ({ type: "cp", value });
const line = (uci, value) => ({ uci, score: cp(value), depth: 20 });

test("summarizes each side separately, excluding theory and counting outside the analyzed options", () => {
  const rows = [
    { w: { theory: true }, b: { rank: 1, count: 6 } },
    { w: { rank: 1, count: 0 }, b: { rank: null, count: 5 } },
    { w: { rank: 2, count: 1 }, b: { rank: 6, count: 4 } },
    { w: { rank: null, count: 2 }, b: { rank: 3, count: 3 } }
  ];
  const result = optionSummary(rows);
  assert.deepEqual(result.w, { total: 3, counts: [1, 1, 0, 0, 0, 0, 1], available: [1, 1, 1, 0, 0, 0, 0] });
  assert.deepEqual(result.b, { total: 4, counts: [1, 0, 1, 0, 0, 1, 1], available: [0, 0, 0, 1, 1, 1, 1] });
  assert.equal(optionCountPercent(result.w.counts[0], result.w.total), "1 - 33.3 %");
  assert.equal(optionCountPercent(0, 0), "0 - —");
  assert.deepEqual(optionSummary([{ w: { theory: true }, b: null }]).w.available, [0, 0, 0, 0, 0, 0, 0]);
  assert.throws(() => optionSummary([{ w: { rank: 7 } }]), /no es válida/);
  assert.throws(() => optionSummary([{ w: { rank: 1, count: -1 } }]), /no es válido/);
});

test("reads the supplied annotated PGN and preserves metadata and all 88 half-moves", () => {
  const game = parseGame(sample);
  assert.equal(game.headers.White, "Enrique Iriarte");
  assert.equal(game.headers.Black, "Ismael Fernández Saez");
  assert.equal(game.moves.length, 88);
  assert.equal(game.moves[0].san, "Nf3");
  assert.equal(game.moves.at(-1).san, "Kb7");
  assert.equal(groupMoves(game.moves).length, 44);
  assert.throws(() => parseGame(""), /Introduce/);
  assert.throws(() => parseGame("1. e4 e9 *"), /PGN/);
});

test("marks both sides before the selected move as theory and validates the boundary", () => {
  const moves = parseGame(sample).moves;
  const selection = selectStart(moves, 3);
  assert.equal(selection.filter(item => item.theory).length, 4);
  assert.equal(selection[4].move.san, "Bg2");
  assert.equal(selection[4].theory, false);
  assert.throws(() => selectStart(moves, 45), /posterior/);
  assert.throws(() => selectStart(moves, 1.5), /válido/);
  assert.equal(selectStart(moves, 1).filter(item => item.theory).length, 0);
});

test("can start with Black after treating White's move in the same turn as theory", () => {
  const moves = parseGame(sample).moves;
  const white = selectStart(moves, 10, "w");
  const black = selectStart(moves, 10, "b");
  assert.equal(white.filter(item => item.theory).length, 18);
  assert.equal(white[18].move.san, "bxc3");
  assert.equal(white[18].theory, false);
  assert.equal(black.filter(item => item.theory).length, 19);
  assert.equal(black[18].move.san, "bxc3");
  assert.equal(black[18].theory, true);
  assert.equal(black[19].move.san, "O-O");
  assert.equal(black[19].theory, false);
  assert.throws(() => selectStart(parseGame("1. e4 *").moves, 1, "b"), /posterior/);
  assert.throws(() => selectStart(moves, 1, "invalid"), /bando/);
  const blackStart = parseGame('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 12"]\n\n12... Kf7 *').moves;
  assert.equal(selectStart(blackStart, 12, "b")[0].theory, false);
  assert.equal(selectStart(blackStart, 12, "w")[0].theory, false);
});

test("counts only positions that stay short of a 0.90 pawn disadvantage to the mover", () => {
  assert.equal(acceptable(cp(-89)), true);
  assert.equal(acceptable(cp(-90)), false);
  assert.equal(acceptable(cp(800)), true);
  assert.equal(acceptable({ type: "mate", value: 3 }), true);
  assert.equal(acceptable({ type: "mate", value: -3 }), false);
  const lines = [line("e2e4", -20), line("d2d4", -70), line("g1f3", -130), line("c2c4", -150), line("b2b3", -160)];
  assert.equal(optionLabel(classify(lines, { from: "b2", to: "b3" })), "5/2");
  assert.equal(optionLabel(classify(lines, { from: "h2", to: "h3" })), "Fuera/2");
  assert.equal(optionLabel(classify([line("e2e4", -120), line("d2d4", -140)], { from: "e2", to: "e4" })), "1/0");
  assert.equal(formatScore(toWhite(cp(-130), "b")), "+1.30");
  assert.equal(formatScore(toWhite(cp(-130), "w")), "-1.30");
});

test("scores a terminal mate from the winning side and groups black-to-move starts", () => {
  const game = parseGame('[SetUp "1"]\n[FEN "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1"]\n\n1. Qg7# 1-0');
  assert.equal(formatScore(terminalScore(game.moves[0].after)), "#+0");
  const black = parseGame('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 12"]\n\n12... Kf7 *');
  const rows = groupMoves(black.moves);
  assert.equal(rows[0].number, 12);
  assert.equal(rows[0].w, null);
  assert.equal(rows[0].b.san, "Kf7");
});

test("only returns a complete unbounded set at one depth", () => {
  const lines = engineLines(2);
  lines.add("info depth 10 multipv 1 score cp 10 pv e2e4");
  lines.add("info depth 10 multipv 2 score cp -90 lowerbound pv d2d4");
  assert.equal(lines.result(), null);
  lines.add("info depth 10 multipv 2 score cp -90 pv d2d4");
  assert.deepEqual(lines.result().map(value => value.uci), ["e2e4", "d2d4"]);
  lines.add("info depth 11 multipv 1 score cp 0 pv d2d4");
  assert.equal(lines.result()[0].depth, 10);
  lines.add("info depth 11 multipv 2 score mate -3 pv e2e4");
  assert.equal(lines.result()[0].depth, 11);
  assert.equal(lines.result()[1].score.value, -3);
});

test("creates paginated PDF without truncating long notes", () => {
  const rows = Array.from({ length: 44 }, (_, i) => ({
    number: i + 1,
    w: { san: "Nf3", score: cp(30), rank: 1, count: 3, depth: 16 },
    b: { san: "d5", score: cp(-30), rank: null, count: 2, depth: 20 },
    notes: i === 1 ? "Nota importante ".repeat(600) : "Buen plan"
  }));
  const pdf = createPdf({ White: "Enrique", Black: "Ismael", Result: "1-0" }, rows);
  assert.ok(pdf.getNumberOfPages() > 2);
  assert.ok(pdf.output("arraybuffer").byteLength > 1000);
  const lastPage = pdf.internal.pages[pdf.getNumberOfPages()].join("\n");
  assert.match(lastPage, /Resumen de opciones por jugador/);
  assert.match(lastPage, /44 - 100.0 %/);
  assert.match(lastPage, /Opciones que aguantan por posición/);
  assert.match(lastPage, /6 o más/);
  assert.match(lastPage, /Enrique/);
  assert.match(lastPage, /Ismael/);
});

test("saves the PDF through the file picker when writing is permitted", async () => {
  const bytes = new Blob(["pdf"]);
  const writes = [];
  const pdf = { output: () => bytes, save: () => assert.fail("Unexpected download") };
  const browser = { showSaveFilePicker: async () => ({ createWritable: async () => ({
    write: async value => writes.push(value), close: async () => writes.push("closed")
  }) }) };
  assert.equal(await savePdf(pdf, browser), "PDF guardado.");
  assert.deepEqual(writes, [bytes, "closed"]);
});

test("requests a download and reports it if the browser blocks file writing", async () => {
  const saved = [];
  const pdf = { save: name => saved.push(name) };
  const browser = { showSaveFilePicker: async () => ({ createWritable: async () => {
    throw new DOMException("The request is not allowed", "NotAllowedError");
  } }) };
  const message = await savePdf(pdf, browser);
  assert.deepEqual(saved, ["planilla-ajedrez.pdf"]);
  assert.match(message, /no se pudo escribir/i);
  assert.match(message, /vacío/);
});

test("does not download after cancellation or silently hide other write errors", async () => {
  const pdf = { save: () => assert.fail("Unexpected download") };
  const cancelled = { showSaveFilePicker: async () => { throw new DOMException("Cancelled", "AbortError"); } };
  assert.equal(await savePdf(pdf, cancelled), "Guardado cancelado.");
  const failed = { showSaveFilePicker: async () => ({ createWritable: async () => { throw new Error("Disco lleno"); } }) };
  await assert.rejects(savePdf(pdf, failed), /Disco lleno/);
});

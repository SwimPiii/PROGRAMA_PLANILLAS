import { jsPDF } from "jspdf";
import { formatScore, optionLabel, optionSummary, optionCountPercent, relativeLabel, relativeSummary } from "./chess-analysis.js";

const safe = value => String(value ?? "").replaceAll("—", "-").replaceAll("−", "-").replaceAll("½", "1/2");

export async function savePdf(pdf, browser = window) {
  const filename = "planilla-ajedrez.pdf";
  if (!browser.showSaveFilePicker) {
    pdf.save(filename);
    return "Se ha solicitado la descarga del PDF.";
  }
  try {
    const handle = await browser.showSaveFilePicker({ suggestedName: filename, types: [{ description: "Documento PDF", accept: { "application/pdf": [".pdf"] } }] });
    const writable = await handle.createWritable();
    await writable.write(pdf.output("blob"));
    await writable.close();
    return "PDF guardado.";
  } catch (error) {
    if (error.name === "AbortError") return "Guardado cancelado.";
    if (error.name !== "NotAllowedError" && error.name !== "SecurityError" && error.name !== "NotSupportedError") throw error;
    pdf.save(filename);
    return "No se pudo escribir en la ubicación elegida; se ha solicitado la descarga del PDF. El archivo elegido podría haber quedado vacío.";
  }
}

export function createPdf(headers, rows) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight();
  const margin = 8, gap = 4, colWidth = (width - 2 * margin - gap) / 2;
  const widths = [8, 15, 13, 12, 9, 15, 13, 12, 9, colWidth - 106];
  const titles = ["Nº", "Blancas", "Ev.", "Opc./M", "Prof.", "Negras", "Ev.", "Opc./M", "Prof.", "Notas"];
  let column = 0, y = 0;
  function header() {
    doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(25, 39, 68);
    doc.text("Planilla de análisis de partida de ajedrez", margin, 10);
    doc.setFont("helvetica", "normal").setFontSize(8);
    const left = `Blancas: ${headers.White || "-"} (${headers.WhiteElo || "-"})   |   Negras: ${headers.Black || "-"} (${headers.BlackElo || "-"})`;
    const right = `Fecha: ${headers.Date || "-"}   |   Ritmo: ${headers.TimeControl || "-"}   |   Resultado: ${headers.Result || "*"}`;
    doc.text(safe(left), margin, 16, { maxWidth: width - 2 * margin });
    doc.text(safe(right), margin, 21, { maxWidth: width - 2 * margin });
    doc.text(safe(`Apertura / ECO: ${headers.Opening || "-"} / ${headers.ECO || "-"}   |   Stockfish 19 Lite: hasta 30 s, profundidad objetivo 20`), margin, 26, { maxWidth: width - 2 * margin });
    doc.text("Ev.: valoración para blancas. Opción: puesto / opciones que aguantan (ventaja rival menor de 0,90).", margin, 31);
    doc.text("M (segunda linea de Opc.): opciones dentro de 0,30 / 0,50 de la mejor; 6+ = seis o mas.", margin, 35);
    y = 39;
  }
  function tableHeader() {
    const x = margin + column * (colWidth + gap);
    doc.setFillColor(36, 61, 127).rect(x, y, colWidth, 6, "F");
    doc.setFont("helvetica", "bold").setFontSize(6.5).setTextColor(255);
    let cursor = x;
    titles.forEach((title, i) => { doc.text(title, cursor + 1, y + 4); cursor += widths[i]; });
    y += 6;
  }
  function newColumn() {
    if (column === 0) column = 1;
    else { doc.addPage(); column = 0; header(); }
    if (column === 1) y = 39;
    tableHeader();
  }
  header();
  tableHeader();
  doc.setFontSize(7);
  for (const row of rows) {
    const cells = [
      `${row.number}.`, row.w?.san || "", row.w?.theory ? "Teoría" : row.w ? formatScore(row.w.score) : "", row.w && !row.w.theory ? `${optionLabel(row.w)}\n${relativeLabel(row.w)}` : "", row.w && !row.w.theory ? String(row.w.depth) : "",
      row.b?.san || "", row.b?.theory ? "Teoría" : row.b ? formatScore(row.b.score) : "", row.b && !row.b.theory ? `${optionLabel(row.b)}\n${relativeLabel(row.b)}` : "", row.b && !row.b.theory ? String(row.b.depth) : "", row.notes
    ].map(safe);
    doc.setFont("helvetica", "normal").setFontSize(7);
    const wrapped = cells.map((text, i) => doc.splitTextToSize(text || " ", widths[i] - 2));
    const lines = Math.max(...wrapped.map(parts => parts.length));
    const maxLines = Math.floor((height - 45 - 8) / 3.2);
    for (let offset = 0; offset < lines; offset += maxLines) {
      const count = Math.min(maxLines, lines - offset);
      const rowHeight = Math.max(6, count * 3.2 + 2);
      if (y + rowHeight > height - 8) newColumn();
      const x = margin + column * (colWidth + gap);
      let cursor = x;
      doc.setFont("helvetica", "normal").setFontSize(7).setTextColor(24, 35, 54);
      wrapped.forEach((parts, i) => {
        doc.setDrawColor(205, 213, 223).rect(cursor, y, widths[i], rowHeight);
        const segment = parts.slice(offset, offset + count);
        if (segment.length) doc.text(segment, cursor + 1, y + 3.5, { lineHeightFactor: 1.3 });
        cursor += widths[i];
      });
      y += rowHeight;
    }
  }
  doc.addPage();
  doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(25, 39, 68);
  doc.text("Resumen de opciones por jugador", margin, 14);
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.text("Número de jugadas - porcentaje de las jugadas analizadas; la teoría no se incluye.", margin, 21);
  doc.text("Fuera: jugada no incluida entre las alternativas analizadas. Redondeado a una décima.", margin, 26);
  const summary = optionSummary(rows);
  const summaryWidths = [68, 23, 24, 24, 24, 24, 24, 24, 24];
  const summaryTitles = ["Jugador", "Jugadas", "1a", "2a", "3a", "4a", "5a", "6a", "Fuera"];
  const summaryRows = [
    summaryTitles,
    ...[["w", "Blancas", headers.White], ["b", "Negras", headers.Black]].map(([side, label, name]) => {
      const result = summary[side];
      return [`${label}${name ? ` - ${name}` : ""}`, String(result.total),
        ...result.counts.map(count => optionCountPercent(count, result.total))];
    })
  ];
  function drawSummary(tableRows, widths, top, rowHeight = 8) {
    tableRows.forEach((cells, rowIndex) => {
      let x = margin;
      const y = top + rowIndex * rowHeight;
      doc.setFont("helvetica", rowIndex === 0 ? "bold" : "normal").setFontSize(8).setTextColor(24, 35, 54);
      cells.forEach((text, index) => {
        doc.setDrawColor(205, 213, 223).rect(x, y, widths[index], rowHeight);
        doc.text(safe(text), x + 1, y + 5.2, { maxWidth: widths[index] - 2 });
        x += widths[index];
      });
    });
  }
  drawSummary(summaryRows, summaryWidths, 31);
  doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(25, 39, 68);
  doc.text("Opciones que aguantan por posición", margin, 65);
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.text("Posiciones antes de jugar, sin teoría. 6 o más: las seis analizadas aguantan; puede haber otras.", margin, 72);
  const availableRows = [
    ["Jugador", "Jugadas", "6 o más", "5", "4", "3", "2", "1", "0"],
    ...[["w", "Blancas", headers.White], ["b", "Negras", headers.Black]].map(([side, label, name]) => {
      const result = summary[side];
      return [`${label}${name ? ` - ${name}` : ""}`, String(result.total), ...[...result.available].reverse().map(String)];
    })
  ];
  drawSummary(availableRows, summaryWidths, 76);
  doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(25, 39, 68);
  doc.text("Margen de maniobra respecto a la mejor jugada", margin, 110);
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.text("Opciones a 0,30 / 0,50 peones o menos de la mejor del jugador, incluso en posiciones inferiores.", margin, 117);
  doc.text("Mates del mismo signo cuentan como mismo desenlace; no se comparan distancias de mate. Máximo seis líneas.", margin, 122);
  const rel = relativeSummary(rows);
  const relativeRows = [["Jugador", "Margen", "Jugadas", "6 o más", "5", "4", "3", "2", "1"]];
  for (const [side, label, name] of [["w", "Blancas", headers.White], ["b", "Negras", headers.Black]]) {
    const result = rel[side];
    for (const [marginLabel, histogram] of [["0,30", result.within30], ["0,50", result.within50]]) {
      relativeRows.push([`${label}${name ? ` - ${name}` : ""}`, marginLabel, String(result.total), ...histogram.slice(1).reverse().map(String)]);
    }
  }
  drawSummary(relativeRows, summaryWidths, 126);
  return doc;
}

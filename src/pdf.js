import { jsPDF } from "jspdf";
import { formatScore, optionLabel, optionSummary, optionCountPercent } from "./chess-analysis.js";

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
  const titles = ["Nº", "Blancas", "Ev.", "Opc.", "Prof.", "Negras", "Ev.", "Opc.", "Prof.", "Notas"];
  let column = 0, y = 0;
  function header() {
    doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(25, 39, 68);
    doc.text("Planilla de análisis de partida de ajedrez", margin, 10);
    doc.setFont("helvetica", "normal").setFontSize(8);
    const left = `Blancas: ${headers.White || "-"} (${headers.WhiteElo || "-"})   |   Negras: ${headers.Black || "-"} (${headers.BlackElo || "-"})`;
    const right = `Fecha: ${headers.Date || "-"}   |   Ritmo: ${headers.TimeControl || "-"}   |   Resultado: ${headers.Result || "*"}`;
    doc.text(safe(left), margin, 16, { maxWidth: width - 2 * margin });
    doc.text(safe(right), margin, 21, { maxWidth: width - 2 * margin });
    doc.text(safe(`Apertura / ECO: ${headers.Opening || "-"} / ${headers.ECO || "-"}   |   Stockfish: hasta 30 s, profundidad objetivo 20`), margin, 26, { maxWidth: width - 2 * margin });
    doc.text("Ev.: valoración para blancas. Opción: puesto / opciones que aguantan (ventaja rival menor de 0,90).", margin, 31);
    y = 35;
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
    if (column === 1) y = 35;
    tableHeader();
  }
  header();
  tableHeader();
  doc.setFontSize(7);
  for (const row of rows) {
    const cells = [
      `${row.number}.`, row.w?.san || "", row.w?.theory ? "Teoría" : row.w ? formatScore(row.w.score) : "", row.w && !row.w.theory ? optionLabel(row.w) : "", row.w && !row.w.theory ? String(row.w.depth) : "",
      row.b?.san || "", row.b?.theory ? "Teoría" : row.b ? formatScore(row.b.score) : "", row.b && !row.b.theory ? optionLabel(row.b) : "", row.b && !row.b.theory ? String(row.b.depth) : "", row.notes
    ].map(safe);
    doc.setFont("helvetica", "normal").setFontSize(7);
    const wrapped = cells.map((text, i) => doc.splitTextToSize(text || " ", widths[i] - 2));
    const lines = Math.max(...wrapped.map(parts => parts.length));
    const maxLines = Math.floor((height - 41 - 8) / 3.2);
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
  summaryRows.forEach((cells, rowIndex) => {
    let x = margin;
    const y = 31 + rowIndex * 9;
    doc.setFont("helvetica", rowIndex === 0 ? "bold" : "normal").setFontSize(8);
    cells.forEach((text, index) => {
      doc.setDrawColor(205, 213, 223).rect(x, y, summaryWidths[index], 9);
      doc.text(safe(text), x + 1, y + 5.5, { maxWidth: summaryWidths[index] - 2 });
      x += summaryWidths[index];
    });
    doc.setFont("helvetica", "bold").setFontSize(14);
    doc.text("Opciones que aguantan por posición", margin, 73);
    doc.setFont("helvetica", "normal").setFontSize(9);
    doc.text("Número de posiciones analizadas antes de jugar; teoría excluida.", margin, 80);
    doc.text("6 o más: las seis alternativas analizadas aguantan; puede haber más.", margin, 85);
    const availableRows = [
      ["Jugador", "Jugadas", "6 o más", "5", "4", "3", "2", "1", "0"],
      ...[["w", "Blancas", headers.White], ["b", "Negras", headers.Black]].map(([side, label, name]) => {
        const result = summary[side];
        return [`${label}${name ? ` - ${name}` : ""}`, String(result.total),
          ...[...result.available].reverse().map(String)];
      })
    ];
    availableRows.forEach((cells, rowIndex) => {
      let x = margin;
      const y = 90 + rowIndex * 9;
      doc.setFont("helvetica", rowIndex === 0 ? "bold" : "normal").setFontSize(8);
      cells.forEach((text, index) => {
        doc.setDrawColor(205, 213, 223).rect(x, y, summaryWidths[index], 9);
        doc.text(safe(text), x + 1, y + 5.5, { maxWidth: summaryWidths[index] - 2 });
        x += summaryWidths[index];
      });
    });
  });
  return doc;
}

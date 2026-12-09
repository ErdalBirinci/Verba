/**
 * Excel (.xlsx) reader.
 *
 * A workbook is a set of sheet parts plus one shared string table. Verba reads
 * the workbook to learn the sheet names and their order, the shared strings,
 * and each sheet's cells. Every cell becomes a block, so the reader page can
 * draw the grid and the translate loop can replace one cell at a time.
 *
 * Numbers and dates stay as they are: a cell without a letter is drawn but not
 * sent for translation.
 */
import { DocumentError } from "./document.js";
import { readText, unzip } from "./unzip.js";
import { attr, childElements, findAll, findFirst, localName, parseXml, textOf } from "./xml.js";

const MAX_SHEETS = 20;
const MAX_ROWS = 500;
const MAX_CELLS = 8000;

/** A workbook needs its sheet list, the relations, the strings and the sheets. */
const neededPart = (name) =>
  name === "xl/workbook.xml" ||
  name === "xl/_rels/workbook.xml.rels" ||
  name === "xl/sharedStrings.xml" ||
  name.startsWith("xl/worksheets/");

/** Column number from a cell reference such as "C12". */
function columnIndex(reference) {
  const letters = /^([A-Z]+)/i.exec(String(reference ?? ""))?.[1]?.toUpperCase() ?? "";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/** Workbook part name for each relationship id. */
function relationships(files) {
  const map = new Map();
  const xml = readText(files, "xl/_rels/workbook.xml.rels");
  if (!xml) return map;

  for (const node of findAll(parseXml(xml), "Relationship")) {
    const id = attr(node, "Id");
    const target = attr(node, "Target");
    if (!id || !target) continue;
    map.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  }
  return map;
}

function sharedStrings(files) {
  const xml = readText(files, "xl/sharedStrings.xml");
  if (!xml) return [];

  return findAll(parseXml(xml), "si").map((item) => {
    let out = "";
    for (const child of childElements(item)) {
      const local = localName(child);
      // Phonetic runs (<rPh>) are notes, not cell text.
      if (local === "t" || local === "r") out += textOf(child);
    }
    return out;
  });
}

function cellText(cell, strings) {
  const type = attr(cell, "t") ?? "";

  if (type === "s") {
    const index = Number(textOf(findFirst(cell, "v")));
    return strings[index] ?? "";
  }
  if (type === "inlineStr") return textOf(findFirst(cell, "is"));
  if (type === "str") return textOf(findFirst(cell, "v"));

  return textOf(findFirst(cell, "v"));
}

/** `{ pages: [{ name, sheet: true, blocks }] }` */
export async function readXlsx(input) {
  const files = await unzip(input, neededPart);
  const workbookXml = readText(files, "xl/workbook.xml");
  if (!workbookXml) throw new DocumentError("not-excel");

  const strings = sharedStrings(files);
  const links = relationships(files);
  const pages = [];
  let cells = 0;

  for (const sheet of findAll(parseXml(workbookXml), "sheet")) {
    if (pages.length >= MAX_SHEETS || cells >= MAX_CELLS) break;

    const name = attr(sheet, "name") ?? "";
    const target = links.get(attr(sheet, "id") ?? "");
    const xml = target ? readText(files, target) : null;
    if (!xml) continue;

    const data = findFirst(parseXml(xml), "sheetData");
    const blocks = [];
    let rowNumber = 0;

    for (const row of childElements(data, "row")) {
      if (rowNumber >= MAX_ROWS || cells >= MAX_CELLS) break;
      rowNumber += 1;

      const values = new Map();
      let width = 0;
      for (const cell of childElements(row, "c")) {
        const column = columnIndex(attr(cell, "r"));
        if (column < 0) continue;
        values.set(column, cellText(cell, strings).replace(/\s+$/, ""));
        width = Math.max(width, column + 1);
      }
      if (!width) continue;

      for (let column = 0; column < width; column += 1) {
        if (cells >= MAX_CELLS) break;
        const text = (values.get(column) ?? "").replace(/\s+/g, " ").trim();
        blocks.push({
          text,
          table: 1,
          row: rowNumber,
          column,
          header: rowNumber === 1,
          // A cell without a letter is data, not prose.
          skip: !/\p{L}/u.test(text),
        });
        cells += 1;
      }
    }

    pages.push({ name, sheet: true, blocks });
  }

  if (!pages.length) throw new DocumentError("not-excel");
  return { pages };
}

/**
 * Word (.docx) reader.
 *
 * A Word file keeps its body in `word/document.xml`: paragraphs of runs, and
 * tables of cells that hold paragraphs. Verba reads only that part. The result
 * is a flat list of blocks in document order, so the reader page can draw the
 * text and the translate loop can replace each block in place.
 */
import { DocumentError } from "./document.js";
import { readText, unzip } from "./unzip.js";
import { attr, childElements, findFirst, localName, parseXml, textOf } from "./xml.js";

const PART = "word/document.xml";
// Far beyond what one press can translate, but a guard for very long reports.
const MAX_BLOCKS = 4000;
const SKIP = new Set([
  "pPr",
  "rPr",
  "del",
  "delText",
  "instrText",
  "proofErr",
  "bookmarkStart",
  "bookmarkEnd",
  "commentReference",
  "footnoteReference",
  "endnoteReference",
]);

const cleanup = (value) => String(value ?? "").replace(/[ \t]+/g, " ").trim();

/** The paragraph text, with tabs and hard line breaks kept. */
function paragraphText(paragraph) {
  let out = "";
  const walk = (node) => {
    for (const child of node.children ?? []) {
      if (child.name === "#text") continue;
      const local = localName(child);

      if (local === "t") out += textOf(child);
      else if (local === "tab") out += " ";
      else if (local === "br" || local === "cr") out += "\n";
      else if (!SKIP.has(local)) walk(child);
    }
  };
  walk(paragraph);
  return out;
}

/** Heading level from the paragraph style, or 0 for body text. */
function headingLevel(paragraph) {
  const props = childElements(paragraph, "pPr")[0];
  if (!props) return 0;

  const value = attr(childElements(props, "pStyle")[0], "val") ?? "";
  const numbered = /^heading\s*([1-6])$/i.exec(value);
  if (numbered) return Number(numbered[1]);
  if (/^title$/i.test(value)) return 1;

  const level = Number(attr(childElements(props, "outlineLvl")[0], "val"));
  return Number.isFinite(level) && level >= 0 && level <= 5 ? level + 1 : 0;
}

/** `{ pages: [{ blocks }] }` */
export async function readDocx(input) {
  const files = await unzip(input, (name) => name === PART);
  const xml = readText(files, PART);
  if (!xml) throw new DocumentError("not-word");

  const body = findFirst(parseXml(xml), "body");
  if (!body) throw new DocumentError("not-word");

  const blocks = [];
  let tableId = 0;
  let full = false;

  // Table cells keep their place even when empty, so the grid stays aligned.
  const push = (text, extra) => {
    if (blocks.length >= MAX_BLOCKS) {
      full = true;
      return;
    }
    blocks.push({ text, ...extra });
  };

  const walk = (node) => {
    for (const child of childElements(node)) {
      if (full) return;
      const local = localName(child);

      if (local === "p") {
        const text = cleanup(paragraphText(child));
        if (text) {
          const heading = headingLevel(child);
          push(text, heading ? { heading } : {});
        }
        continue;
      }

      if (local === "tbl") {
        tableId += 1;
        const id = tableId;
        childElements(child, "tr").forEach((row, rowIndex) => {
          childElements(row, "tc").forEach((cell, columnIndex) => {
            const text = childElements(cell, "p")
              .map((paragraph) => cleanup(paragraphText(paragraph)))
              .filter(Boolean)
              .join(" ");
            push(text, {
              table: id,
              row: rowIndex,
              column: columnIndex,
              header: rowIndex === 0,
              // A cell without a letter is data, not prose.
              skip: !/\p{L}/u.test(text),
            });
          });
        });
        continue;
      }

      // Content controls, tracked insertions and smart tags wrap real content.
      if (local === "sdt" || local === "sdtContent" || local === "customXml" || local === "ins" || local === "smartTag") {
        walk(child);
      }
    }
  };

  walk(body);
  return { pages: [{ blocks }] };
}

/**
 * A small but realistic Word file for the store screenshot.
 *
 * The reader only needs `word/document.xml`, but the package also carries the
 * two parts that make it a valid OOXML file, so the same fixture opens in Word
 * and in other tools.
 */
import { zipFiles } from "./zip.mjs";

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const row = (cells) =>
  `<w:tr>${cells
    .map((text) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`)
    .join("")}</w:tr>`;

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Quarterly review, northern region</w:t></w:r></w:p>
<w:p><w:r><w:t>Revenue grew by twelve percent compared with the same quarter last year. The gain came from two large accounts that renewed their contracts in March.</w:t></w:r></w:p>
<w:p><w:r><w:t>Costs stayed flat, so the margin improved for the third quarter in a row.</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>The numbers</w:t></w:r></w:p>
<w:tbl>
${row(["Region", "Revenue", "Growth"])}
${row(["North", "1,240", "12%"])}
${row(["South", "980", "4%"])}
</w:tbl>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Next steps</w:t></w:r></w:p>
<w:p><w:r><w:t>Hire one support engineer in the north office and finish the warehouse migration before June.</w:t></w:r></w:p>
</w:body></w:document>`;

export function reportDocx() {
  return zipFiles({
    "[Content_Types].xml": CONTENT_TYPES,
    "_rels/.rels": RELS,
    "word/document.xml": DOCUMENT,
  });
}

/** A small English workbook with a title row, a header row and four data rows. */
export function salesXlsx() {
  const strings = [
    "Quarterly sales overview",
    "Product",
    "Region",
    "Revenue",
    "Growth",
    "Cloud subscription",
    "North",
    "Support plan",
    "South",
    "Training workshop",
    "West",
    "Total",
  ];
  const col = (n) => String.fromCharCode(65 + n);
  const s = (row, column, text) => {
    const id = strings.indexOf(text);
    return `<c r="${col(column)}${row}" t="s"><v>${id}</v></c>`;
  };
  const n = (row, column, value) => `<c r="${col(column)}${row}"><v>${value}</v></c>`;
  const rows = [
    `<row r="1">${s(1, 0, "Quarterly sales overview")}</row>`,
    `<row r="2">${[0, 1, 2, 3].map((c) => s(2, c, strings[c + 1])).join("")}</row>`,
    `<row r="3">${s(3, 0, "Cloud subscription")}${s(3, 1, "North")}${n(3, 2, 1240)}${n(3, 3, 0.12)}</row>`,
    `<row r="4">${s(4, 0, "Support plan")}${s(4, 1, "South")}${n(4, 2, 980)}${n(4, 3, 0.04)}</row>`,
    `<row r="5">${s(5, 0, "Training workshop")}${s(5, 1, "West")}${n(5, 2, 760)}${n(5, 3, 0.09)}</row>`,
    `<row r="6">${s(6, 0, "Total")}${n(6, 2, 2980)}</row>`,
  ];

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Regional sales" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  const shared = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((text) => `<si><t>${text}</t></si>`).join("")}</sst>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/><col min="3" max="3" width="12" customWidth="1"/><col min="4" max="4" width="12" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`;

  return zipFiles({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    "_rels/.rels": RELS,
    "xl/workbook.xml": workbook,
    "xl/_rels/workbook.xml.rels": wbRels,
    "xl/sharedStrings.xml": shared,
    "xl/worksheets/sheet1.xml": sheet,
  });
}

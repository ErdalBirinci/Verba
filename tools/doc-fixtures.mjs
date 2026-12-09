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

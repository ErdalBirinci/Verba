/**
 * Small XML reader for the office formats.
 *
 * Word and Excel store their content as machine-written XML: no internal DTD,
 * no CDATA in the parts Verba reads. A real DOM would work inside the viewer
 * page, but a plain reader keeps these parsers testable in Node, where
 * DOMParser does not exist. Every node keeps its qualified name, so `w:p` and
 * `x:p` stay distinct.
 */

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(value) {
  return String(value).replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    return NAMED[body] ?? match;
  });
}

/** Parses one document into `{ name, attrs, children }` nodes. */
export function parseXml(source) {
  const text = String(source ?? "");
  const root = { name: "#document", attrs: {}, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let index = 0;

  const addText = (value) => {
    if (!value) return;
    top().children.push({ name: "#text", text: decodeXml(value) });
  };

  while (index < text.length) {
    const open = text.indexOf("<", index);
    if (open === -1) {
      addText(text.slice(index));
      break;
    }
    if (open > index) addText(text.slice(index, open));

    if (text.startsWith("<!--", open)) {
      const end = text.indexOf("-->", open + 4);
      index = end === -1 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", open)) {
      const end = text.indexOf("]]>", open + 9);
      const body = text.slice(open + 9, end === -1 ? text.length : end);
      if (body) top().children.push({ name: "#text", text: body });
      index = end === -1 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith("<?", open) || text.startsWith("<!", open)) {
      const end = text.indexOf(">", open + 2);
      index = end === -1 ? text.length : end + 1;
      continue;
    }

    const close = text.indexOf(">", open);
    if (close === -1) {
      addText(text.slice(open));
      break;
    }
    const tag = text.slice(open + 1, close);
    index = close + 1;

    if (tag[0] === "/") {
      const name = tag.slice(1).trim();
      for (let depth = stack.length - 1; depth > 0; depth -= 1) {
        if (stack[depth].name === name) {
          stack.length = depth;
          break;
        }
      }
      continue;
    }

    const selfClosing = tag.endsWith("/");
    const body = selfClosing ? tag.slice(0, -1) : tag;
    const nameMatch = /^([\w:.\-]+)/.exec(body);
    if (!nameMatch) continue;

    const node = { name: nameMatch[1], attrs: {}, children: [] };
    const attributes = body.slice(nameMatch[1].length);
    for (const attribute of attributes.matchAll(/([\w:.\-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      node.attrs[attribute[1]] = decodeXml(attribute[2] ?? attribute[3] ?? "");
    }

    top().children.push(node);
    if (!selfClosing) stack.push(node);
  }

  return root;
}

export function localName(node) {
  const name = node?.name ?? "";
  const colon = name.indexOf(":");
  return colon === -1 ? name : name.slice(colon + 1);
}

export function childElements(node, local) {
  return (node?.children ?? []).filter(
    (child) => child.name !== "#text" && (local === undefined || localName(child) === local)
  );
}

/** Depth-first search for the first element with that local name. */
export function findFirst(node, local) {
  for (const child of childElements(node)) {
    if (localName(child) === local) return child;
    const deeper = findFirst(child, local);
    if (deeper) return deeper;
  }
  return null;
}

export function findAll(node, local) {
  const found = [];
  const walk = (current) => {
    for (const child of childElements(current)) {
      if (localName(child) === local) found.push(child);
      walk(child);
    }
  };
  walk(node);
  return found;
}

/** Attribute by local name, so `w:val` also answers to `val`. */
export function attr(node, local) {
  const attrs = node?.attrs ?? {};
  if (local in attrs) return attrs[local];
  const suffix = `:${local}`;
  for (const [name, value] of Object.entries(attrs)) {
    if (name.endsWith(suffix)) return value;
  }
  return undefined;
}

/** Every text node under this element, joined. */
export function textOf(node) {
  if (!node) return "";
  let out = "";
  for (const child of node.children ?? []) {
    if (child.name === "#text") out += child.text;
    else out += textOf(child);
  }
  return out;
}

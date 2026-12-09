/**
 * One chunk of document blocks through an engine.
 *
 * A block that fails is skipped, not fatal. One label, date or stray symbol the
 * model cannot read must not end a forty-block document; the caller counts the
 * skips and says how many blocks stayed in the original.
 *
 * `send` is the page's message helper, passed in so this file can be tested in
 * Node without a browser.
 */

export async function translateChunk({ chunk, target, engine, send, isAborted = () => false }) {
  const originals = chunk.map((block) => (typeof block === "string" ? block : block.original));

  if (originals.length > 1 && engine === "ai") {
    const response = await send({
      type: "verba:translate-batch",
      payload: { items: originals, source: "auto", target, engine },
    });
    const items = response?.ok && Array.isArray(response.result?.items) ? response.result.items : [];
    if (items.length === originals.length) {
      return { texts: items.map((item) => item?.text ?? ""), failed: [], error: null };
    }
    // A whole batch that failed is a key or quota problem, not one bad block.
    if (!response?.ok) return { texts: [], failed: [], error: response?.error ?? null };
    // The model drifted from the numbering: fall through and go block by block.
  }

  const texts = new Array(originals.length).fill(null);
  const failed = [];

  for (let index = 0; index < originals.length; index += 1) {
    if (isAborted()) break;
    const response = await send({
      type: "verba:translate",
      payload: { text: originals[index], source: "auto", target, engine },
    });
    if (response?.ok) texts[index] = response.result?.text ?? "";
    else failed.push(index);
  }

  return { texts, failed, error: null };
}

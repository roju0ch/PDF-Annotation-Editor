import type { PDFDocument, PDFObject, PDFGraftMap } from "mupdf";
import {
  items,
  visitImportDictionaries,
  type ApplyCatalog,
} from "./importObjects";

const invalid = "Die PDF enthält ungültige oder zu komplexe Tag-Verweise.";
const boundary =
  "Diese Stelle liegt innerhalb einer zusammenhängenden PDF-Struktur. Bitte eine andere Seite wählen oder am Ende anhängen.";

// Number and name trees may be flat or divided into /Kids with /Limits.
function entries(tree: PDFObject, field: "Nums" | "Names") {
  const pairs: [PDFObject, PDFObject][] = [];
  const seen = new Set<number>();
  let count = 0;
  function visit(node: PDFObject, depth: number) {
    if (!node.isDictionary() || depth > 64 || ++count > 100000)
      throw new Error(invalid);
    if (node.isIndirect()) {
      if (seen.has(node.asIndirect())) throw new Error(invalid);
      seen.add(node.asIndirect());
    }
    const values = items(node.get(field)),
      children = items(node.get("Kids"));
    if (
      values.length % 2 ||
      (values.length && children.length) ||
      pairs.length + values.length / 2 > 100000
    )
      throw new Error(invalid);
    for (let i = 0; i < values.length; i += 2)
      pairs.push([values[i], values[i + 1]]);
    for (const kid of children) visit(kid, depth + 1);
  }
  if (!tree.isNull()) visit(tree, 0);
  return pairs;
}

function parents(doc: PDFDocument, tree: PDFObject, start?: number) {
  const result = new Map<number, PDFObject>();
  const keys = new Map<number, number>();
  for (const [key, value] of entries(tree.get("ParentTree"), "Nums")) {
    const old = key.asNumber();
    const id = start === undefined ? old : start + keys.size;
    if (
      !key.isInteger() ||
      old < 0 ||
      id >= 2147483647 ||
      keys.has(old) ||
      (!value.isArray() && !value.isDictionary() && !value.isNull())
    )
      throw new Error(invalid);
    keys.set(old, id);
    result.set(id, value);
  }
  // /StructParents indexes marked content on pages AND Form XObjects.
  // /StructParent indexes individual objects, including link annotations.
  // MCIDs inside a content stream are local and must never be renumbered.
  visitImportDictionaries(doc, (obj) => {
    for (const field of ["StructParents", "StructParent"]) {
      const key = obj.get(field);
      if (key.isNull()) continue;
      const id = keys.get(key.asNumber());
      if (!key.isInteger() || id === undefined) throw new Error(invalid);
      if (start !== undefined) obj.put(field, id);
    }
  });
  return result;
}

function kids(element: PDFObject) {
  const k = element.get("K");
  return k.isNull() || k.isArray() ? items(k) : [k];
}

// Find a break in logical reading order, descending through grouping
// elements only. Never split a table, a paragraph or a marked-content run.
function insertionPoint(doc: PDFDocument, tree: PDFObject, at: number) {
  const top = kids(tree);
  const main =
    top.length === 1 && top[0].get("S").asName() === "Document" ? top[0] : tree;
  const count = doc.countPages();
  const pages = new Map(
    Array.from({ length: count }, (_, i) => [doc.findPage(i).asIndirect(), i]),
  );
  const side = (page: PDFObject) => {
    if (page.isNull()) return 0;
    const index = pages.get(page.asIndirect());
    if (index === undefined) throw new Error(invalid);
    return index < at ? 1 : 2;
  };
  type Slot = { parent: PDFObject; index: number };
  const seen = new Set<number>();
  let visited = 0;
  function scan(
    node: PDFObject,
    inherited: number,
    depth: number,
  ): { side: number; slot?: Slot } {
    if (++visited > 200000 || depth > 100) throw new Error(invalid);
    if (node.isInteger()) return { side: inherited };
    if (!node.isDictionary()) throw new Error(invalid);
    const page = side(node.get("Pg")) || inherited;
    if (node.get("Type").asName() === "OBJR")
      return { side: side(node.get("Obj", "P")) || page };
    if (node.get("Type").asName() === "MCR") return { side: page };
    if (!node.isIndirect() || seen.has(node.asIndirect()))
      throw new Error(invalid);
    seen.add(node.asIndirect());
    const parts = kids(node).map((kid) => scan(kid, page, depth + 1));
    const mask = parts.reduce((sum, p) => sum | p.side, 0) || page;
    const role = node.get("S").asName();
    if (
      mask !== 3 ||
      (node !== tree &&
        !["Document", "Part", "Sect", "Div", "Art"].includes(role))
    )
      return { side: mask };
    const first = parts.findIndex((p) => p.side & 2);
    if (parts.slice(first + 1).some((p) => p.side & 1))
      throw new Error(boundary);
    return {
      side: mask,
      slot:
        parts[first].side === 3
          ? parts[first].slot
          : { parent: node, index: first },
    };
  }
  if (!at || at === count)
    return { parent: main, index: at === 0 ? 0 : kids(main).length };
  const result = scan(main, 0, 0);
  if (result.side === 3 && !result.slot) throw new Error(boundary);
  return (
    result.slot ?? {
      parent: main,
      index: result.side === 2 ? 0 : kids(main).length,
    }
  );
}

// IDTree keys are byte strings, not Unicode names. Hex preserves the PDF
// byte sort order even for non-text IDs.
function idKey(obj: PDFObject) {
  if (!obj.isString()) throw new Error(invalid);
  const bytes = obj.asByteString();
  if (bytes.length > 4096) throw new Error(invalid);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function planIDs(
  target: PDFObject,
  incoming: PDFObject,
  source: PDFDocument,
): ApplyCatalog | undefined {
  const ids = entries(incoming.get("IDTree"), "Names");
  if (!ids.length) return;
  const existing = entries(target.get("IDTree"), "Names");
  const taken = new Set(existing.map(([key]) => idKey(key)));
  const used = new Set(ids.map(([key]) => idKey(key)));
  if (taken.size !== existing.length || used.size !== ids.length)
    throw new Error(invalid);
  const changed = new Map<string, PDFObject>();
  let suffix = 0;
  for (const pair of ids) {
    const [key, element] = pair;
    const old = idKey(key);
    if (!element.isIndirect() || idKey(element.get("ID")) !== old)
      throw new Error(invalid);
    if (!taken.has(old)) continue;
    let replacement;
    do {
      replacement = source.newString("Imported-" + ++suffix);
    } while (taken.has(idKey(replacement)) || used.has(idKey(replacement)));
    changed.set(old, replacement);
    element.put("ID", replacement);
    pair[0] = replacement;
  }
  if (changed.size)
    visitImportDictionaries(source, (obj) => {
      if (obj.get("O").asName() !== "Table") return;
      const headers = obj.get("Headers");
      items(headers).forEach((id, i) => {
        const current = changed.get(idKey(id));
        if (current) headers.put(i, current);
      });
    });
  return (map) => {
    const all = [
      ...existing,
      ...ids.map(([k, v]) => [map.graftObject(k), map.graftObject(v)] as const),
    ].map(([k, v]) => ({ key: idKey(k), k, v }));
    all.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    target.put("IDTree", { Names: all.flatMap(({ k, v }) => [k, v]) });
  };
}

function joinTrees(
  target: PDFDocument,
  source: PDFDocument,
  at: number,
): ApplyCatalog {
  const tree = target.getTrailer().get("Root", "StructTreeRoot");
  const root = source.getTrailer().get("Root");
  const incoming = root.get("StructTreeRoot");
  for (const node of [tree, incoming]) {
    if (!node.isIndirect()) throw new Error(invalid);
    node.forEach((_, key) => {
      if (
        ![
          "Type",
          "K",
          "ParentTree",
          "ParentTreeNextKey",
          "RoleMap",
          "ClassMap",
          "IDTree",
        ].includes(String(key))
      )
        throw new Error(
          "Diese Erweiterung des PDF-Strukturbaums kann noch nicht zusammengeführt werden.",
        );
    });
  }
  const slot = insertionPoint(target, tree, at);
  const original = parents(target, tree);
  let next = Math.max(0, tree.get("ParentTreeNextKey").asNumber());
  for (const key of original.keys()) next = Math.max(next, key + 1);
  if (!Number.isInteger(next) || next > 2147483647) throw new Error(invalid);
  const imported = parents(source, incoming, next);
  const ids = planIDs(tree, incoming, source);
  const added = kids(incoming);
  for (const kid of added) {
    if (
      !kid.isIndirect() ||
      !kid.get("S").isName() ||
      kid.get("P").asIndirect() !== incoming.asIndirect()
    )
      throw new Error(invalid);
    // Avoid copying an extra catalog root via the back reference.
    kid.delete("P");
    if (kid.get("S").asName() === "Document") kid.put("S", "Part");
  }
  const fields = ["RoleMap", "ClassMap"];
  for (const field of fields) {
    const a = tree.get(field),
      b = incoming.get(field);
    if (
      (!a.isNull() && !a.isDictionary()) ||
      (!b.isNull() && !b.isDictionary())
    )
      throw new Error(invalid);
    b.forEach((v, key) => {
      const prev = tree.get(field, key);
      if (
        !prev.isNull() &&
        (prev.resolve().toString() !== v.resolve().toString() ||
          /\d+ \d+ R/.test(v.resolve().toString()))
      )
        throw new Error(
          "Die PDFs verwenden denselben Tag-Namen mit unterschiedlicher Bedeutung.",
        );
    });
  }
  return (map) => {
    const nums = target.newArray();
    for (const [key, v] of [...original].sort(([a], [b]) => a - b)) {
      nums.push(key);
      nums.push(v);
    }
    for (const [key, v] of imported) {
      nums.push(key);
      nums.push(map.graftObject(v));
    }
    tree.put("ParentTree", { Nums: nums });
    tree.put("ParentTreeNextKey", next + imported.size);
    ids?.(map);
    for (const field of fields) {
      if (incoming.get(field).isNull()) continue;
      if (tree.get(field).isNull()) tree.put(field, {});
      const dest = tree.get(field);
      incoming.get(field).forEach((v, key) => {
        if (dest.get(key).isNull()) dest.put(key, map.graftObject(v));
      });
    }
    const children = kids(slot.parent);
    const inserted = added.map((k) => map.graftObject(k));
    inheritLanguage(root, inserted, map);
    for (const k of inserted) k.put("P", slot.parent);
    slot.parent.put("K", [
      ...children.slice(0, slot.index),
      ...inserted,
      ...children.slice(slot.index),
    ]);
  };
}

function inheritLanguage(
  root: PDFObject,
  elements: PDFObject[],
  map: PDFGraftMap,
) {
  const lang = root.get("Lang");
  if (!lang.isString()) return;
  const value = map.graftObject(lang);
  for (const kid of elements)
    if (kid.get("S").isName() && kid.get("Lang").isNull())
      kid.put("Lang", value);
}

export function planStructure(
  target: PDFDocument,
  source: PDFDocument,
  at: number,
): ApplyCatalog | undefined {
  const catalog = target.getTrailer().get("Root"),
    incoming = source.getTrailer().get("Root");
  const tree = incoming.get("StructTreeRoot");
  const taggedTarget = !catalog.get("StructTreeRoot").isNull(),
    taggedSource = !tree.isNull();
  if (!taggedTarget && !taggedSource) return;
  for (const root of [catalog, incoming]) {
    const info = root.get("MarkInfo");
    if (!info.isNull() && !info.isDictionary()) throw new Error(invalid);
  }
  const both = taggedTarget && taggedSource;
  const merge = both ? joinTrees(target, source, at) : undefined;
  if (!both) {
    const plain = taggedSource ? target : source;
    const orphan =
      "Eine PDF enthält Tag-Verweise ohne Strukturbaum. Einfügen ist nicht sicher möglich.";
    if (plain.getTrailer().get("Root", "MarkInfo", "Marked").asBoolean())
      throw new Error(orphan);
    visitImportDictionaries(plain, (obj) => {
      if (
        !obj.get("StructParents").isNull() ||
        !obj.get("StructParent").isNull()
      )
        throw new Error(orphan);
    });
  }
  const marked =
    both &&
    [catalog, incoming].every((r) => r.get("MarkInfo", "Marked").asBoolean());
  return (map) => {
    if (merge) merge(map);
    else if (taggedSource) {
      const copy = map.graftObject(tree);
      catalog.put("StructTreeRoot", copy);
      inheritLanguage(incoming, kids(copy), map);
    }
    if (catalog.get("MarkInfo").isNull()) catalog.put("MarkInfo", {});
    const info = catalog.get("MarkInfo");
    info.put("Marked", marked);
    for (const flag of ["UserProperties", "Suspects"])
      if (incoming.get("MarkInfo", flag).asBoolean()) info.put(flag, true);
  };
}

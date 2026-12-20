import type { PDFDocument, PDFObject } from "mupdf";
import { items, type ApplyCatalog } from "./importObjects";

const invalid =
  "Die Ebenen oder ihre Sichtbarkeit sind in dieser PDF nicht eindeutig definiert.";
function layerSet(properties: PDFObject) {
  const groups = items(properties.get("OCGs"));
  const ids = new Set<number>();
  for (const g of groups) {
    if (
      !g.isIndirect() ||
      g.get("Type").asName() !== "OCG" ||
      !g.get("Name").isString() ||
      ids.has(g.asIndirect())
    )
      throw new Error(invalid);
    ids.add(g.asIndirect());
  }
  const primary = properties.get("D"),
    extra = items(properties.get("Configs"));
  if (
    !primary.isDictionary() ||
    !properties.get("OCGs").isArray() ||
    (extra.length + 1) * groups.length > 200000 ||
    extra.length > 200
  )
    throw new Error(invalid);
  let visited = 0;
  const checkGroup = (g: PDFObject) => {
    if (++visited > 500000 || !ids.has(g.asIndirect()))
      throw new Error(invalid);
  };
  function order(node: PDFObject, depth: number) {
    if (depth > 64 || ++visited > 200000) throw new Error(invalid);
    if (node.isArray()) node.forEach((child) => order(child, depth + 1));
    else if (!node.isString()) checkGroup(node);
  }
  for (const config of [primary, ...extra]) {
    if (!config.isDictionary()) throw new Error(invalid);
    const base = config.get("BaseState");
    if (!base.isNull() && !["ON", "OFF", "Unchanged"].includes(base.asName()))
      throw new Error(invalid);
    if (config === primary && base.asName() === "Unchanged")
      throw new Error(invalid);
    const states = new Set<number>();
    for (const field of ["ON", "OFF"]) {
      for (const group of items(config.get(field))) {
        checkGroup(group);
        if (states.has(group.asIndirect())) throw new Error(invalid);
        states.add(group.asIndirect());
      }
    }
    items(config.get("Locked")).forEach(checkGroup);
    for (const group of items(config.get("RBGroups"))) {
      if (++visited > 500000) throw new Error(invalid);
      items(group).forEach(checkGroup);
    }
    for (const app of items(config.get("AS"))) {
      if (!app.isDictionary()) throw new Error(invalid);
      visited += app.get("OCGs").isNull() ? groups.length + 1 : 1;
      if (visited > 500000) throw new Error(invalid);
      items(app.get("OCGs")).forEach(checkGroup);
    }
    for (const node of items(config.get("Order"))) order(node, 0);
  }
  return { primary, extra, groups, visited };
}

type Layers = ReturnType<typeof layerSet>;

function state(groups: PDFObject[], config: PDFObject) {
  const base = config.get("BaseState").asName();
  const on = items(config.get("ON")),
    off = items(config.get("OFF"));
  if (base === "Unchanged") return { on, off };
  const explicit = new Set([...on, ...off].map((g) => g.asIndirect()));
  const fallback = base === "OFF" ? off : on;
  for (const g of groups) if (!explicit.has(g.asIndirect())) fallback.push(g);
  return { on, off };
}

function applications(
  config: PDFObject,
  groups: PDFObject[],
  target: PDFDocument,
) {
  return items(config.get("AS")).map((app) => {
    if (!app.get("OCGs").isNull()) return app;
    // A rule that originally applied to all layers must stay local.
    const copy = target.newDictionary();
    app.forEach((v, k) => copy.put(k, v));
    copy.put("OCGs", groups);
    return copy;
  });
}

function combine(
  target: PDFDocument,
  left: Layers,
  right: Layers,
  name: string,
) {
  // Some readers (including MuPDF 1.26) compare equal OCG dictionaries
  // by value when applying ON/OFF. Give only colliding imports new names.
  const used = new Set(left.groups.map((g) => g.get("Name").asString()));
  const reserved = new Set(right.groups.map((g) => g.get("Name").asString()));
  const suffix = new Map<string, number>();
  for (const group of right.groups) {
    const name = group.get("Name").asString();
    if (!used.has(name)) {
      used.add(name);
      continue;
    }
    let number = suffix.get(name) ?? 1;
    let label;
    do {
      label = name + " (" + ++number + ")";
    } while (used.has(label) || reserved.has(label));
    group.put("Name", target.newString(label));
    suffix.set(name, number);
    used.add(label);
  }
  const order = (config: PDFObject, groups: PDFObject[]) =>
    config.get("Order").isNull() ? groups : items(config.get("Order"));
  const config = (a: PDFObject, b: PDFObject, preferred: PDFObject) => {
    const d = target.newDictionary();
    for (const key of ["Name", "Creator", "Intent", "ListMode"]) {
      const value = preferred.get(key);
      if (!value.isNull()) d.put(key, value);
    }
    const first = state(left.groups, a),
      second = state(right.groups, b);
    // A common base alone would invert all unlisted layers of a document
    // with a different BaseState. Spell out the two effective states.
    const unchanged = [a, b].some(
      (c) => c.get("BaseState").asName() === "Unchanged",
    );
    d.put("BaseState", unchanged ? "Unchanged" : "ON");
    d.put("ON", [...first.on, ...second.on]);
    d.put("OFF", [...first.off, ...second.off]);
    const extra = order(b, right.groups);
    const display = target.newArray();
    for (const item of order(a, left.groups)) display.push(item);
    if (extra.length) display.push([target.newString(name), ...extra]);
    d.put("Order", display);
    for (const key of ["Locked", "RBGroups"]) {
      const values = [...items(a.get(key)), ...items(b.get(key))];
      if (values.length) d.put(key, values);
    }
    const rules = [
      ...applications(a, left.groups, target),
      ...applications(b, right.groups, target),
    ];
    if (rules.length) d.put("AS", rules);
    return d;
  };
  const result = target.newDictionary();
  result.put("OCGs", [...left.groups, ...right.groups]);
  result.put("D", config(left.primary, right.primary, left.primary));
  const configs = [
    ...left.extra.map((c) => config(c, right.primary, c)),
    ...right.extra.map((c) => config(left.primary, c, c)),
  ];
  if (configs.length) result.put("Configs", configs);
  return result;
}

export function planLayers(
  target: PDFDocument,
  source: PDFDocument,
  name: string,
): ApplyCatalog | undefined {
  const catalog = target.getTrailer().get("Root");
  const incoming = source.getTrailer().get("Root", "OCProperties");
  if (incoming.isNull()) return;
  const b = layerSet(incoming);
  const original = catalog.get("OCProperties");
  const a = original.isNull() ? null : layerSet(original);
  if (a) {
    if (
      a.visited * (1 + b.extra.length) + b.visited * (1 + a.extra.length) >
        1000000 ||
      a.extra.length + b.extra.length > 200 ||
      (a.groups.length + b.groups.length) *
        (1 + a.extra.length + b.extra.length) >
        200000
    )
      throw new Error(invalid);
    const intent = (c: PDFObject) => {
      const value = c.get("Intent");
      return value.isNull()
        ? "View"
        : (value.isArray() ? items(value) : [value])
            .map((x) => x.asName())
            .sort()
            .join(",");
    };
    if (
      [a.primary, ...a.extra, b.primary, ...b.extra].some(
        (c) => intent(c) !== intent(a.primary),
      )
    )
      throw new Error(
        "Die Ebenen dieser PDFs verwenden unterschiedliche Anzeigearten.",
      );
  }
  // Cache the original state even when insertion precedes the first render.
  // Undo must see the original group table again.
  target.countLayers();
  return (map) => {
    const copy = map.graftObject(incoming);
    catalog.put(
      "OCProperties",
      a ? combine(target, a, layerSet(copy), name) : copy,
    );
    if (target.getVersion() < 15 && catalog.get("Version").isNull())
      catalog.put("Version", "1.5");
  };
}

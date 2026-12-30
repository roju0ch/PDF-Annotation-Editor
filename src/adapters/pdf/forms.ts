import {
  PDFAnnotation,
  PDFWidget,
  type PDFDocument,
  type PDFPage,
} from "mupdf";
import type { FormWidget, FieldChange } from "../../core/annotations/model";

const hidden =
  PDFAnnotation.IS_HIDDEN |
  PDFAnnotation.IS_NO_VIEW |
  PDFAnnotation.IS_INVISIBLE;
const locked =
  PDFAnnotation.IS_LOCKED |
  PDFAnnotation.IS_LOCKED_CONTENTS |
  PDFAnnotation.IS_READ_ONLY;

function describe(widget: PDFWidget, restriction: string | null): FormWidget {
  const obj = widget.getObject();
  const kind = widget.getFieldType();
  const flags = widget.getFieldFlags();
  const id = obj.asIndirect();
  const label = widget.getLabel() || widget.getName() || "Formularfeld";
  const bounds = widget.getBounds();
  const field = obj.get("T").isNull() ? obj.get("Parent") : obj;
  const group = field.asIndirect() || id;
  const base = {
    id,
    label,
    bounds,
    group,
    rotation: obj.get("MK", "R").asNumber(),
  };
  const reason =
    restriction ||
    (widget.isReadOnly() || widget.getFlags() & locked
      ? "Schreibgeschütztes Feld"
      : null);
  const unsupported = (
    message = "Dieser Feldtyp wird nur angezeigt.",
  ): FormWidget => ({ ...base, kind: "unsupported", reason: message });
  if (!id || reason) return unsupported(reason || undefined);
  if (kind === "text") {
    if (
      widget.isPassword() ||
      flags &
        (PDFWidget.TX_FIELD_IS_FILE_SELECT | PDFWidget.TX_FIELD_IS_RICH_TEXT)
    )
      return unsupported();
    const max = widget.getMaxLen();
    return {
      ...base,
      kind,
      value: widget.getValue(),
      multiline: widget.isMultiline(),
      maxLength: max > 0 ? Math.min(10000, max) : 10000,
    };
  }
  if (kind === "combobox" || kind === "listbox") {
    if (
      flags & PDFWidget.CH_FIELD_IS_MULTI_SELECT ||
      obj.getInheritable("Opt").length > 2000
    )
      return unsupported(
        "Mehrfachauswahl oder zu viele Optionen. Nur Anzeige.",
      );
    const values = widget.getOptions(true);
    const options = widget
      .getOptions()
      .map((label, i) => ({ label, value: values[i] }));
    if (!options.length || new Set(values).size !== options.length)
      return unsupported();
    return { ...base, kind, value: widget.getValue(), options };
  }
  if (kind === "checkbox" || kind === "radiobutton") {
    const states: string[] = [];
    const normal = obj.get("AP", "N");
    normal.forEach((item, key) => {
      if (typeof key === "string" && key !== "Off" && item.isStream())
        states.push(key);
    });
    if (states.length !== 1 || !normal.get("Off").isStream())
      return unsupported("Unvollständige Schaltzustände. Nur Anzeige.");
    const on = states[0];
    return {
      ...base,
      kind,
      on,
      value: obj.get("AS").asName() === on ? on : "Off",
    };
  }
  return unsupported();
}

export function formWidgets(doc: PDFDocument, restriction: string | null) {
  const form = doc.getTrailer().get("Root", "AcroForm");
  if (form.isNull()) return;
  if (!form.get("XFA").isNull())
    restriction = "XFA-Formulare können nur angezeigt werden.";
  const widgets: Record<number, FormWidget[]> = {};
  let count = 0;
  for (let i = 0; i < doc.countPages(); i++) {
    const obj = doc.findPage(i);
    if (!obj.get("Annots").length) continue;
    const page = doc.loadPage(i);
    try {
      const fields: FormWidget[] = [];
      for (const w of page.getWidgets()) {
        if (w.getFlags() & hidden) continue;
        if (++count > 10000)
          return {
            warning: "Zu viele Formularfelder. Nur Anzeige.",
            widgets: {},
          };
        const field = describe(w, restriction);
        const [x, y, r, b] = field.bounds;
        if (field.bounds.every(Number.isFinite) && r > x && b > y)
          fields.push(field);
      }
      if (fields.length) widgets[obj.asIndirect()] = fields;
    } finally {
      page.destroy();
    }
  }
  return { widgets, warning: restriction ?? undefined };
}

/** All validation happens again on the live widget, including during export.
 * Widget flags and options are inherited from the PDF field dictionary. */
export function setField(
  doc: PDFDocument,
  page: PDFPage,
  c: FieldChange,
  restriction: string | null,
) {
  const w = page
    .getWidgets()
    .find((w) => w.getObject().asIndirect() === c.widget);
  if (
    !w ||
    w.getFlags() & hidden ||
    !doc.getTrailer().get("Root", "AcroForm", "XFA").isNull()
  )
    throw new Error("Dieses Formularfeld ist nicht verfügbar.");
  const field = describe(w, restriction);
  if (field.kind === "unsupported") throw new Error(field.reason);
  const value = c.value;
  if (typeof value !== "string" || value.includes("\0") || value.length > 10000)
    throw new Error("Ungültige Feldeingabe.");
  if (field.value === value) return;
  let restoreChoice: (() => void) | undefined;
  if (field.kind === "text") {
    if (
      value.length > field.maxLength ||
      (!field.multiline && /[\r\n]/.test(value))
    )
      throw new Error("Unzulässige Textlänge oder Zeilenumbruch.");
    if (!w.setTextValue(value))
      throw new Error("Der Feldwert konnte nicht übernommen werden.");
  } else if ("options" in field) {
    const index = field.options.findIndex((o) => o.value === value);
    if (index < 0) throw new Error("Ungültige Auswahl.");
    const owner = doc.newIndirect(field.group);
    // MuPDF 1.28 renders the export code of a combo and can leave an inherited
    // list box blank. Generate a single visible label, then restore the native
    // list flags and export value in the same atomic journal operation.
    const flags = owner.get("Ff");
    if (field.kind === "listbox")
      owner.put("Ff", w.getFieldFlags() | PDFWidget.CH_FIELD_IS_COMBO);
    if (!w.setChoiceValue(field.options[index].label))
      throw new Error("Ungültige Auswahl.");
    restoreChoice = () => {
      if (flags.isNull()) owner.delete("Ff");
      else owner.put("Ff", flags);
      owner.put("V", doc.newString(value));
      owner.put("I", [index]);
      if (field.kind === "listbox") owner.put("TI", index);
    };
  } else {
    if (value !== field.on && (field.kind !== "checkbox" || value !== "Off"))
      throw new Error("Ungültiger Schaltzustand.");
    w.toggle();
    if (w.getObject().get("AS").asName() !== value)
      throw new Error("Schaltzustand konnte nicht übernommen werden.");
    return;
  }
  // MuPDF generates /AP when a dirty widget is updated. Explicitly load siblings
  // on other pages as well, including on a fresh replay without rendered pages.
  const ids = new Set<number>([c.widget]);
  doc
    .newIndirect(field.group)
    .get("Kids")
    .forEach((kid) => ids.add(kid.asIndirect()));
  for (let i = 0; i < doc.countPages(); i++) {
    let match = false;
    doc
      .findPage(i)
      .get("Annots")
      .forEach((a) => {
        if (ids.has(a.asIndirect())) match = true;
      });
    if (!match) continue;
    const p = doc.loadPage(i);
    try {
      for (const sibling of p.getWidgets()) {
        const obj = sibling.getObject();
        if (!ids.has(obj.asIndirect())) continue;
        sibling.update();
        if (!obj.get("AP", "N").isStream())
          throw new Error("Felddarstellung konnte nicht aktualisiert werden.");
      }
    } finally {
      p.destroy();
    }
  }
  restoreChoice?.();
}

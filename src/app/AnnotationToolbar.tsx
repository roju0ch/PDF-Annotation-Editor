import { DimensionFormat, DimensionSettings } from "./DimensionTools";
import { scaleLabel } from "../core/annotations/dimension";
import type { AnnotationControls, Tool } from "./useAnnotations";
import { annotationLabels, type Annotation } from "../core/annotations/model";
import { MenuHeading, ToolButton } from "./CompactMenu";
import { useState } from "react";
export const toolNames: Record<Tool, string> = {
  pdfText: "Text auswählen",
  select: "Auswählen / Verschieben",
  marquee: "Bereich auswählen",
  dimension: "Bemassung",
  Ink: "Freihand",
  Text: "Notiz",
  FreeText: "Textfeld",
  erase: "Ink-Teilradierer (Klick)",
};
export function DirectTools({
  editor: e,
  ready,
}: {
  editor: AnnotationControls;
  ready: boolean;
}) {
  const blocked = !ready || e.busy || e.formDirty || !!e.state.readOnly;
  const choose = (tool: Tool) => {
    e.gesture.cancel();
    e.closeContext();
    document
      .querySelectorAll<HTMLElement>(".compact-menu:popover-open")
      .forEach((menu) => menu.hidePopover());
    if (tool === "pdfText" || tool === "dimension") e.setSelected(null);
    e.setTool(tool);
  };
  return (
    <div
      className="direct-tools"
      role="toolbar"
      aria-label="Annotationswerkzeuge"
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
          return;
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        ];
        if (!buttons.length) return;
        event.preventDefault();
        const index = buttons.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : (index +
                  (event.key === "ArrowRight" ? 1 : -1) +
                  buttons.length) %
                buttons.length;
        buttons[next]?.focus();
      }}
    >
      <ToolButton
        icon="select"
        label={toolNames.select}
        pressed={e.tool === "select"}
        disabled={blocked}
        onClick={() => choose("select")}
      />
      <ToolButton
        icon="pen"
        label={toolNames.Ink}
        pressed={e.tool === "Ink"}
        disabled={blocked}
        onClick={() => choose("Ink")}
      />
      <ToolButton
        icon="note"
        label={toolNames.Text}
        pressed={e.tool === "Text"}
        disabled={blocked}
        onClick={() => choose("Text")}
      />
      <ToolButton
        icon="text"
        label={toolNames.FreeText}
        pressed={e.tool === "FreeText"}
        disabled={blocked}
        onClick={() => choose("FreeText")}
      />
      <ToolButton
        icon="image"
        label="Bild einfügen …"
        disabled={blocked}
        onClick={e.chooseImage}
      />
      <ToolButton
        icon="dimension"
        label={toolNames.dimension}
        pressed={e.tool === "dimension"}
        disabled={blocked}
        onClick={() => choose("dimension")}
      />
      <ToolButton
        icon="eraser"
        label={toolNames.erase}
        pressed={e.tool === "erase"}
        disabled={blocked}
        onClick={() => choose("erase")}
      />
      <ToolButton
        icon="marquee"
        label={toolNames.marquee}
        pressed={e.tool === "marquee"}
        disabled={blocked}
        onClick={() => choose("marquee")}
      />
      <ToolButton
        icon="textSelect"
        label={toolNames.pdfText}
        pressed={e.tool === "pdfText"}
        disabled={!ready || e.busy || e.formDirty}
        onClick={() => choose("pdfText")}
      />
      <ToolButton
        icon="settings"
        label="Werkzeugeigenschaften"
        disabled={
          blocked ||
          e.tool === "pdfText" ||
          e.tool === "select" ||
          e.tool === "marquee"
        }
        popoverTarget="tools-menu"
        onClick={e.closeContext}
      />
    </div>
  );
}
export function AnnotationToolbar({
  editor: e,
  ready,
}: {
  editor: AnnotationControls;
  ready: boolean;
}) {
  const blocked = !ready || e.busy || !!e.state.readOnly;
  return (
    <section
      id="tools-menu"
      popover="auto"
      className="compact-menu annotation-toolbar"
      aria-label="Werkzeugeigenschaften"
    >
      <MenuHeading target="tools-menu">
        {toolNames[e.tool]} · Eigenschaften
      </MenuHeading>
      {e.tool === "dimension" && (
        <DimensionSettings
          key={e.pageScale}
          editor={e}
          disabled={blocked || !e.pageScale}
        />
      )}
      {(e.tool === "dimension" ||
        e.tool === "Ink" ||
        e.tool === "Text" ||
        e.tool === "FreeText") && (
        <label>
          Farbe{" "}
          <input
            type="color"
            aria-label="Zeichenfarbe"
            value={e.tool === "FreeText" ? e.freeTextStyle.color : e.color}
            disabled={blocked}
            onChange={(ev) =>
              e.tool === "FreeText"
                ? e.setFreeTextStyle((style) => ({
                    ...style,
                    color: ev.target.value,
                  }))
                : e.setColor(ev.target.value)
            }
          />
        </label>
      )}
      {e.tool === "Ink" && (
        <label>
          Strich{" "}
          <input
            type="number"
            aria-label="Strichbreite"
            min="0.1"
            max="30"
            step="0.5"
            value={e.width}
            disabled={blocked}
            onChange={(ev) => e.setWidth(Number(ev.target.value))}
          />{" "}
          pt
        </label>
      )}
      {e.tool === "Text" && (
        <label>
          Text{" "}
          <input
            aria-label="Neuer Annotationstext"
            maxLength={10000}
            value={e.text}
            disabled={blocked}
            onChange={(ev) => e.setText(ev.target.value)}
          />
        </label>
      )}
      {e.tool === "FreeText" && (
        <>
          <label>
            Schrift{" "}
            <input
              type="number"
              aria-label="Neue Schriftgröße"
              min="6"
              max="96"
              value={e.freeTextStyle.fontSize}
              disabled={blocked}
              onChange={(ev) =>
                e.setFreeTextStyle((style) => ({
                  ...style,
                  fontSize: Number(ev.target.value),
                }))
              }
            />{" "}
            pt
          </label>
          <label>
            Hintergrund{" "}
            <input
              type="color"
              aria-label="Neue Textfeldhintergrundfarbe"
              value={e.freeTextStyle.backgroundColor}
              disabled={blocked || e.freeTextStyle.transparent}
              onChange={(ev) =>
                e.setFreeTextStyle((style) => ({
                  ...style,
                  backgroundColor: ev.target.value,
                }))
              }
            />
          </label>
          <label>
            Transparenter Hintergrund
            <input
              type="checkbox"
              aria-label="Neuer Textfeldhintergrund transparent"
              checked={e.freeTextStyle.transparent}
              disabled={blocked}
              onChange={(ev) =>
                e.setFreeTextStyle((style) => ({
                  ...style,
                  transparent: ev.target.checked,
                }))
              }
            />
          </label>
          <p className="small">
            Auf der PDF platzieren, dann den Text im Dialog eingeben.
          </p>
        </>
      )}
      {e.tool === "erase" && (
        <label>
          Radius{" "}
          <input
            type="number"
            aria-label="Radierer-Radius"
            min="0.1"
            max="500"
            value={e.radius}
            disabled={blocked}
            onChange={(ev) => e.setRadius(Number(ev.target.value))}
          />{" "}
          pt
        </label>
      )}
      <span className="edit-status">
        {e.state.readOnly ||
          (e.tool === "select"
            ? "Auf freier Fläche eine Box ziehen. Berührte Markierungen gemeinsam verschieben. Mit zwei Fingern die Ansicht bewegen."
            : "Werkzeug einstellen, Menü schließen und auf der PDF arbeiten.")}
      </span>
    </section>
  );
}
function annotationName(item: Annotation) {
  if (item.area) return "Fläche";
  return item.dimension
    ? "Bemassung"
    : (annotationLabels[item.type] ?? item.type);
}
function Properties({ item, e }: { item: Annotation; e: AnnotationControls }) {
  const originalBackground = item.backgroundColor ?? null;
  const [dimension, setDimension] = useState(item.dimension);
  const [contents, setContents] = useState(item.contents),
    [color, setColor] = useState(item.color),
    [width, setWidth] = useState(item.width),
    [fontSize, setFontSize] = useState(item.fontSize),
    [backgroundColor, setBackgroundColor] = useState(
      originalBackground ?? "#fff3a6",
    ),
    [transparent, setTransparent] = useState(originalBackground === null);
  return (
    <form
      className="properties"
      onSubmit={(ev) => {
        ev.preventDefault();
        const patch = {
          ...(dimension !== item.dimension ? { dimension } : {}),
          ...(contents !== item.contents ? { contents } : {}),
          ...(color !== item.color ? { color } : {}),
          ...(item.type === "Ink" && width !== item.width ? { width } : {}),
          ...(item.type === "FreeText" && fontSize !== item.fontSize
            ? { fontSize }
            : {}),
          ...(item.type === "FreeText" &&
          (transparent ? null : backgroundColor) !== originalBackground
            ? { backgroundColor: transparent ? null : backgroundColor }
            : {}),
        };
        void e.edit({ action: "update", page: item.page, id: item.id, patch });
      }}
    >
      <strong>{annotationName(item)}</strong>
      {!item.editable && (
        <p>Dieses Objekt bleibt erhalten und ist nicht bearbeitbar.</p>
      )}
      {item.area ? (
        <>
          <span>
            {item.contents} · {scaleLabel(item.area.scale)}
          </span>
          {item.editable && (
            <p className="small">
              Runde Griffe zum Verschieben ziehen. Am Plus einen Eckpunkt
              einfügen. Zum Entfernen einen Eckpunkt rechts anklicken oder lange
              drücken. Die Zahl lässt sich unabhängig von der Fläche
              verschieben.
            </p>
          )}
        </>
      ) : dimension ? (
        <>
          <span>
            {item.contents} · {scaleLabel(dimension.scale)}
          </span>
          <p className="small">
            Die runden Griffe ändern die Messpunkte. Der mittlere Griff versetzt
            die Masslinie. An der Linie ziehen verschiebt die ganze Bemassung.
          </p>
          {item.editable && (
            <DimensionFormat
              {...dimension}
              disabled={e.busy}
              change={(unit, swiss) => {
                setDimension({ ...dimension, unit, swiss });
                e.setFormDirty(true);
              }}
            />
          )}
        </>
      ) : (
        <label>
          Inhalt
          <textarea
            aria-label="Annotationsinhalt"
            disabled={!item.editable || e.busy}
            maxLength={10000}
            value={contents}
            onChange={(ev) => {
              setContents(ev.target.value);
              e.setFormDirty(true);
            }}
          />
        </label>
      )}
      {item.editable && (
        <>
          {item.type !== "Stamp" && (
            <label>
              {item.type === "FreeText" ? "Textfarbe" : "Farbe"}
              <input
                type="color"
                aria-label="Annotationsfarbe"
                disabled={e.busy}
                value={color}
                onChange={(ev) => {
                  setColor(ev.target.value);
                  e.setFormDirty(true);
                }}
              />
            </label>
          )}
          {item.type === "Stamp" && (
            <p className="small">
              Bild über die Eckgriffe proportional skalieren. „Inhalt“ dient als
              Kommentar zum Bild.
            </p>
          )}
          {item.type === "Ink" && (
            <label>
              Strichbreite
              <input
                type="number"
                aria-label="Annotationsstrichbreite"
                disabled={e.busy}
                min=".1"
                max="30"
                step=".5"
                value={width}
                onChange={(ev) => {
                  setWidth(Number(ev.target.value));
                  e.setFormDirty(true);
                }}
              />
            </label>
          )}
          {item.type === "FreeText" && (
            <>
              <label>
                Schriftgröße
                <input
                  type="number"
                  aria-label="Annotationsschriftgröße"
                  disabled={e.busy}
                  min="6"
                  max="96"
                  value={fontSize}
                  onChange={(ev) => {
                    setFontSize(Number(ev.target.value));
                    e.setFormDirty(true);
                  }}
                />
              </label>
              <label>
                Hintergrundfarbe
                <input
                  type="color"
                  aria-label="Annotationshintergrundfarbe"
                  disabled={e.busy || transparent}
                  value={backgroundColor}
                  onChange={(ev) => {
                    setBackgroundColor(ev.target.value);
                    e.setFormDirty(true);
                  }}
                />
              </label>
              <label className="properties-transparent">
                <input
                  type="checkbox"
                  aria-label="Annotationshintergrund transparent"
                  disabled={e.busy}
                  checked={transparent}
                  onChange={(ev) => {
                    setTransparent(ev.target.checked);
                    e.setFormDirty(true);
                  }}
                />
                Transparenter Hintergrund
              </label>
              {item.autoSize && (
                <p className="small">
                  {item.preferredHeight === undefined
                    ? "Die Feldgröße folgt Text und Schriftgröße automatisch."
                    : "Das Feld wächst bei Bedarf über die gewählte Höhe hinaus."}
                </p>
              )}
            </>
          )}
          <div>
            <button type="submit" disabled={e.busy || !e.formDirty}>
              Übernehmen
            </button>
            <button
              type="button"
              disabled={e.busy || !e.formDirty}
              onClick={() => {
                setDimension(item.dimension);
                setContents(item.contents);
                setColor(item.color);
                setWidth(item.width);
                setFontSize(item.fontSize);
                setBackgroundColor(originalBackground ?? "#fff3a6");
                setTransparent(originalBackground === null);
                e.setFormDirty(false);
              }}
            >
              Verwerfen
            </button>
          </div>
          <button
            type="button"
            disabled={e.busy || e.formDirty}
            onClick={() =>
              void e.edit({ action: "delete", page: item.page, id: item.id })
            }
          >
            Annotation löschen
          </button>
        </>
      )}
    </form>
  );
}
export function AnnotationPanel({
  editor: e,
  page,
}: {
  editor: AnnotationControls;
  page: number;
}) {
  const selected = e.items.find((a) => a.id === e.selected);
  return (
    <aside
      id="annotations-menu"
      popover="auto"
      className="compact-menu annotation-panel"
      aria-label="Annotationen"
    >
      <MenuHeading target="annotations-menu">
        Annotationen · Seite {page + 1}
      </MenuHeading>
      <p className="small">
        Änderungen als PDF herunterladen. Keine automatische Wiederherstellung.
      </p>
      {e.selection.length > 1 && (
        <div className="selection-summary">
          <strong>{e.selection.length} Markierungen ausgewählt</strong>
          <p className="small">
            An einer ausgewählten Markierung ziehen, um alle gemeinsam zu
            verschieben.
          </p>
          <button disabled={e.busy} onClick={() => e.setSelected(null)}>
            Auswahl aufheben
          </button>
        </div>
      )}
      <div className="annotation-list">
        {e.items.length === 0 ? (
          <p>Keine Annotationen auf dieser Seite.</p>
        ) : (
          e.items.map((a) => (
            <button
              key={a.id}
              disabled={e.busy || e.formDirty}
              aria-pressed={e.selection.includes(a.id)}
              onClick={() => {
                e.setSelected(a.id);
                e.setTool("select");
              }}
            >
              {annotationName(a)}
              {a.editable ? "" : " · geschützt"}
              <span>{a.contents || "Ohne Text"}</span>
            </button>
          ))
        )}
      </div>
      {selected && (
        <Properties key={JSON.stringify(selected)} item={selected} e={e} />
      )}
      {e.notice && <p>{e.notice}</p>}
    </aside>
  );
}

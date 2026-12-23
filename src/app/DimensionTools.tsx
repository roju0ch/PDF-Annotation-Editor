import { useState } from "react";
import {
  dimensionGeometry,
  scaleLabel,
  unitMM,
  validScale,
  type Direction,
  type Unit,
} from "../core/annotations/dimension";
import type { AnnotationControls } from "./useAnnotations";
import { Icon } from "./CompactMenu";

function decimal(value: string) {
  return /^(?:\d+([.,]\d*)?|[.,]\d+)$/.test(value.trim())
    ? Number(value.trim().replace(",", "."))
    : NaN;
}

export function DimensionFormat({
  unit,
  swiss,
  disabled,
  change,
}: {
  unit: Unit;
  swiss: boolean;
  disabled: boolean;
  change: (unit: Unit, swiss: boolean) => void;
}) {
  return (
    <>
      <label>
        Einheit
        <select
          aria-label="Einheit"
          disabled={disabled || swiss}
          value={unit}
          onChange={(event) => change(event.target.value as Unit, swiss)}
        >
          <option>mm</option>
          <option>cm</option>
          <option>m</option>
        </select>
      </label>
      <label>
        Schweizer Architekturschreibweise
        <input
          type="checkbox"
          checked={swiss}
          disabled={disabled}
          onChange={(event) => change(unit, event.target.checked)}
        />
      </label>
      {swiss && (
        <p className="small">
          Unter 1 m in cm, ab 1 m in m. Millimeter stehen hochgestellt, z. B.
          87⁵ und 2.70⁵.
        </p>
      )}
    </>
  );
}

export function DimensionSettings({
  editor: e,
  disabled,
}: {
  editor: AnnotationControls;
  disabled: boolean;
}) {
  const [ratio, setRatio] = useState(
    e.pageScale ? String(Number(e.pageScale.toPrecision(7))) : "",
  );
  const [length, setLength] = useState("");
  const [unit, setUnit] = useState<Unit>("m");
  const mm = decimal(length) * unitMM[unit];
  const scale = decimal(ratio);
  const referenceValid = mm > 0 && Number.isFinite(mm);
  const style = e.dimensionStyle;
  const axisLocked = disabled || !!e.draft?.measurePhase;
  const close = () => document.getElementById("tools-menu")?.hidePopover();
  return (
    <>
      <label>
        Modus
        <select
          aria-label="Modus"
          value={e.dimensionMode}
          disabled={disabled || !!e.draft}
          onChange={(event) =>
            e.setDimensionMode(event.target.value as typeof e.dimensionMode)
          }
        >
          <option value="single">Einzelmass</option>
          <option value="chain">Kette</option>
          <option value="area">Fläche</option>
        </select>
      </label>
      <form
        className="scale-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (validScale(scale)) {
            void e.changeScale(scale);
            close();
          }
        }}
      >
        <label>
          Massstab 1 :
          <input
            aria-label="Massstab"
            inputMode="decimal"
            list="scales"
            disabled={axisLocked}
            value={ratio}
            onChange={(event) => setRatio(event.target.value)}
          />
          <datalist id="scales">
            {[1, 10, 20, 50, 100, 200, 500, 1000].map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </label>
        <button disabled={axisLocked || !validScale(scale)}>Übernehmen</button>
      </form>
      {!validScale(scale) && (
        <p className="small">
          Massstab zwischen 0.001 und 10 000 000 eingeben.
        </p>
      )}
      <form
        className="calibration-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (referenceValid) {
            e.calibrateScale(mm);
            close();
          }
        }}
      >
        <div className="menu-row">
          <label>
            Referenzlänge
            <input
              inputMode="decimal"
              placeholder="z. B. 5.40"
              value={length}
              disabled={axisLocked}
              onChange={(event) => setLength(event.target.value)}
            />
          </label>
          <select
            aria-label="Referenzeinheit"
            disabled={axisLocked}
            value={unit}
            onChange={(event) => setUnit(event.target.value as Unit)}
          >
            <option>mm</option>
            <option>cm</option>
            <option>m</option>
          </select>
        </div>
        {length && !referenceValid && (
          <p role="alert">Eine positive Referenzlänge eingeben.</p>
        )}
        <button disabled={axisLocked || !referenceValid}>
          Über zwei Punkte kalibrieren
        </button>
      </form>
      <p className="small">
        Der Massstab gilt für neue Bemassungen auf dieser Seite. Bereits
        gesetzte Masse bleiben erhalten.
      </p>
      {e.dimensionMode === "area" ? (
        <p className="small">
          Eckpunkte der Reihe nach setzen. Am Startpunkt oder mit „Fertig“
          schliessen. Die Fläche wird in m² angezeigt.
        </p>
      ) : (
        <>
          <label>
            Messrichtung
            <select
              aria-label="Messrichtung"
              value={style.direction}
              disabled={axisLocked}
              onChange={(event) =>
                e.setDimensionStyle({
                  ...style,
                  direction: event.target.value as Direction,
                })
              }
            >
              <option value="parallel">Parallel zur Strecke</option>
              <option value="horizontal">Horizontal</option>
              <option value="vertical">Vertikal</option>
            </select>
          </label>
          <DimensionFormat
            {...style}
            disabled={disabled}
            change={(unit, swiss) =>
              e.setDimensionStyle({ ...style, unit, swiss })
            }
          />
        </>
      )}
    </>
  );
}

export function DimensionStatus({ editor: e }: { editor: AnnotationControls }) {
  const count = e.draft?.points.length ?? 0;
  const chain = e.dimensionMode === "chain" && e.referenceMM === null;
  const area = e.dimensionMode === "area" && e.referenceMM === null;
  const areaPreview = e.areaPreview;
  const areaError = areaPreview?.error;
  const placing = e.draft?.measurePhase === "offset";
  const preview =
    !chain &&
    e.dimensionPreviews[0] &&
    dimensionGeometry(e.dimensionPreviews[0]);
  let hint: string;
  if (e.referenceMM !== null)
    hint = count ? "Referenzende setzen" : "Referenzanfang setzen";
  else if (area)
    hint = count
      ? count + (count === 1 ? " Eckpunkt" : " Eckpunkte")
      : "Ersten Eckpunkt setzen";
  else if (placing) hint = "Gemeinsame Masslinie platzieren";
  else if (count < 2)
    hint = count ? "Zweiten Messpunkt setzen" : "Ersten Messpunkt setzen";
  else hint = chain ? count + " Punkte" : "Masslinie platzieren";
  return (
    <footer className="dimension-status">
      <button
        popoverTarget="tools-menu"
        disabled={e.busy || !e.pageScale}
        title="Massstab und Werkzeugeigenschaften"
      >
        {e.pageScale ? scaleLabel(e.pageScale) : "…"}
      </button>
      {!area && (
        <span className="dimension-mode">
          {e.referenceMM === null
            ? {
                parallel: "Parallel",
                horizontal: "Horizontal",
                vertical: "Vertikal",
              }[e.dimensionStyle.direction]
            : "Kalibrierung"}
          {" · "}
          {e.referenceMM !== null
            ? e.referenceMM / 1000 + " m"
            : e.dimensionStyle.swiss
              ? "Schweizer Schreibweise"
              : e.dimensionStyle.unit}
        </span>
      )}
      {preview && preview.mm > 0 && <strong>{preview.text}</strong>}
      {areaPreview && !areaError && areaPreview.geometry.points.length >= 3 && (
        <strong>{areaPreview.geometry.text}</strong>
      )}
      <span role="status" className={areaError ? "area-error" : undefined}>
        {area && !areaError && !e.notice && "Fläche · "}
        {chain && "Kette · "}
        {e.busy ? "Verarbeitung …" : e.notice || areaError || hint}
        {area && count >= 3 && !areaError && !e.notice && !e.busy && (
          <span className="dimension-mode">
            {" "}
            · Am Startpunkt oder mit Enter schliessen
          </span>
        )}
        {chain && count >= 2 && !placing && !e.notice && !e.busy && (
          <span className="dimension-mode">
            {" "}
            · Weiteren Punkt setzen oder mit Enter abschliessen
          </span>
        )}
      </span>
      {(area || chain) && !placing && (
        <>
          <button
            aria-label="Letzten Punkt zurücknehmen"
            title="Letzten Punkt zurücknehmen (Rücktaste)"
            disabled={!count || e.busy}
            onClick={e.undoPoint}
          >
            <Icon name="undo" />
          </button>
          <button
            className="finish-chain"
            title="Punkterfassung abschliessen (Enter)"
            disabled={count < (area ? 3 : 2) || e.busy}
            onClick={e.finishPoints}
          >
            Fertig
          </button>
        </>
      )}
      {e.state.dirty && <small>Ungesicherte Änderungen</small>}
      <button
        onClick={() => e.escape()}
        aria-label="Bemassung abbrechen"
        title="Abbrechen (Esc)"
      >
        ×
      </button>
    </footer>
  );
}

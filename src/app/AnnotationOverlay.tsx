import { DimensionOverlay } from "./DimensionOverlay";
import { AreaOverlay } from "./AreaOverlay";
import { dimensionGeometry } from "../core/annotations/dimension";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { rectCorners } from "../core/annotations/image";
import {
  intersectingAnnotations,
  selectionRect,
  selectionBounds,
} from "../core/annotations/selection";
import type { PdfRect } from "../core/annotations/model";
import { transform, type Point } from "../core/viewport";
import type { FreeTextFrame, PageInfo } from "../adapters/pdf/types";
import {
  resizedImageRect,
  type Draft,
  type AnnotationControls,
} from "./useAnnotations";

function useFreeTextFrame(
  draft: Draft | null,
  preview: AnnotationControls["previewFreeText"],
) {
  const start = draft?.points[0];
  const gesture = useRef<Point | undefined>(undefined);
  const running = useRef(Promise.resolve());
  const [completed, setCompleted] = useState<{
    start: Point;
    frame: FreeTextFrame;
  } | null>(null);
  useLayoutEffect(() => {
    gesture.current = start;
    return () => {
      gesture.current = undefined;
    };
  }, [start]);
  useEffect(() => {
    if (!draft || !start || draft.points.length < 2) {
      setCompleted(null);
      return;
    }
    let superseded = false;
    // Allow one in-flight frame to display while newer pointer samples coalesce.
    running.current = running.current
      .then(async () => {
        if (superseded) return;
        const frame = await preview(draft);
        if (frame && gesture.current === start) setCompleted({ start, frame });
      })
      .catch(() => {
        // Keep the last fitting frame. A failed drop reports the native layout error.
      });
    return () => {
      superseded = true;
    };
  }, [draft, start, preview]);
  return completed && completed.start === start ? completed.frame : null;
}
function PreviewCanvas({
  frame,
  info,
}: {
  frame: FreeTextFrame;
  info: PageInfo;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    ref
      .current!.getContext("2d")!
      .putImageData(
        new ImageData(frame.pixels, frame.width, frame.height),
        0,
        0,
      );
  }, [frame]);
  return (
    <foreignObject
      x={frame.box[0] - info.origin[0]}
      y={frame.box[1] - info.origin[1]}
      width={frame.box[2] - frame.box[0]}
      height={frame.box[3] - frame.box[1]}
    >
      <canvas
        ref={ref}
        width={frame.width}
        height={frame.height}
        style={{ width: "100%", height: "100%" }}
        data-testid="free-text-resize-preview"
      />
    </foreignObject>
  );
}
export function AnnotationOverlay({
  editor: e,
  info,
  page,
  scale,
}: {
  editor: AnnotationControls;
  info: PageInfo;
  page: number;
  scale: number;
}) {
  const display = (p: Point) => {
    const pt = transform(p, info.pdfToPage);
    return { x: pt.x - info.origin[0], y: pt.y - info.origin[1] };
  };
  const d = e.draft?.page === page ? e.draft : null;
  const textFrame = useFreeTextFrame(
    d?.kind === "resize" && d.annotation?.type === "FreeText" ? d : null,
    e.previewFreeText,
  );
  const resized =
    d?.kind === "resize"
      ? d.areaHandle && e.areaPreview
        ? e.areaPreview.geometry.rect
        : d.annotation!.dimension && e.dimensionPreviews[0]
          ? dimensionGeometry(e.dimensionPreviews[0]).rect
          : d.annotation!.type === "FreeText"
            ? (textFrame?.rect ?? d.annotation!.rect)
            : resizedImageRect(d)
      : null;
  const offset =
    d?.kind === "select"
      ? {
          x: d.points.at(-1)!.x - d.points[0].x,
          y: d.points.at(-1)!.y - d.points[0].y,
        }
      : { x: 0, y: 0 };
  const box = (rect: PdfRect, offset = { x: 0, y: 0 }) => {
    const corners = [
      [rect[0], rect[1]],
      [rect[2], rect[1]],
      [rect[2], rect[3]],
      [rect[0], rect[3]],
    ].map(([x, y]) => display({ x: x + offset.x, y: y + offset.y }));
    return {
      x: Math.min(...corners.map((p) => p.x)),
      y: Math.min(...corners.map((p) => p.y)),
      width:
        Math.max(...corners.map((p) => p.x)) -
        Math.min(...corners.map((p) => p.x)),
      height:
        Math.max(...corners.map((p) => p.y)) -
        Math.min(...corners.map((p) => p.y)),
    };
  };
  const marquee =
    d?.kind === "marquee" ? selectionRect(d.points[0], d.points.at(-1)!) : null;
  const selected = marquee
    ? intersectingAnnotations(e.items, page, marquee)
    : e.selection;
  const selectedItems = e.items.filter(
    (a) => a.page === page && selected.includes(a.id),
  );
  const groupBounds = selectionBounds(selectedItems, page, selected);
  return (
    <svg
      className="annotation-overlay"
      width={info.width}
      height={info.height}
      aria-hidden="true"
    >
      {textFrame && <PreviewCanvas frame={textFrame} info={info} />}
      {selectedItems.map((a) => (
        <rect
          key={a.id}
          data-testid="selection-outline"
          data-annotation-id={a.id}
          {...box(
            d?.kind === "resize" && d.annotation?.id === a.id
              ? resized!
              : a.rect,
            d?.kind === "select" && d.ids?.includes(a.id) ? offset : undefined,
          )}
          fill={a.area ? "none" : "#13857912"}
          stroke="#138579"
          strokeWidth={1.5 / scale}
          strokeDasharray={`${5 / scale} ${3 / scale}`}
        />
      ))}
      {selectedItems.length > 1 && groupBounds && (
        <rect
          data-testid="group-selection-outline"
          {...box(groupBounds, offset)}
          fill="none"
          stroke="#138579"
          strokeWidth={1 / scale}
          strokeDasharray={`${3 / scale} ${3 / scale}`}
        />
      )}
      {selectedItems.length === 1 &&
        (selectedItems[0].type === "Stamp" ||
          selectedItems[0].type === "FreeText") &&
        selectedItems[0].editable &&
        e.tool === "select" &&
        rectCorners(
          d?.kind === "resize" ? resized! : selectedItems[0].rect,
        ).map((p, i, corners) => {
          const q = display({ x: p.x + offset.x, y: p.y + offset.y });
          const fixed = corners[(i + 2) % 4];
          const opposite = display({
            x: fixed.x + offset.x,
            y: fixed.y + offset.y,
          });
          return (
            <circle
              key={i}
              data-testid={`${selectedItems[0].type === "Stamp" ? "image" : "free-text"}-resize-${i}`}
              cx={q.x}
              cy={q.y}
              r={6 / scale}
              pointerEvents="all"
              cursor={
                (q.x - opposite.x) * (q.y - opposite.y) > 0
                  ? "nwse-resize"
                  : "nesw-resize"
              }
              fill="white"
              stroke="#138579"
              strokeWidth={2 / scale}
            />
          );
        })}
      {(d?.measurePhase === "area" ||
        (e.tool === "select" &&
          selectedItems.length === 1 &&
          selectedItems[0].editable &&
          selectedItems[0].area)) && (
        <AreaOverlay
          preview={d ? e.areaPreview : null}
          fixed={d?.measurePhase === "area" ? d.points : []}
          selected={e.tool === "select" ? selectedItems[0]?.area : undefined}
          display={display}
          offset={offset}
          color={selectedItems[0]?.color ?? e.color}
          scale={scale}
        />
      )}
      {((d?.kind === "dimension" && d.measurePhase !== "area") ||
        (e.tool === "select" &&
          selectedItems.length === 1 &&
          selectedItems[0].editable &&
          selectedItems[0].dimension)) && (
        <DimensionOverlay
          draft={d}
          previews={d ? e.dimensionPreviews : []}
          selected={
            e.tool === "select" ? selectedItems[0]?.dimension : undefined
          }
          display={display}
          scale={scale}
          color={d?.annotation?.color ?? e.color}
          offset={offset}
        />
      )}
      {marquee && (
        <rect
          data-testid="selection-marquee"
          {...box(marquee)}
          fill="#13857920"
          stroke="#138579"
          strokeWidth={1 / scale}
        />
      )}
      {e.pendingInk
        .filter((item) => item.draft.page === page)
        .map((item) => (
          <polyline
            key={item.id}
            data-testid="pending-ink"
            points={item.draft.points
              .map((p) => {
                const q = display(p);
                return `${q.x},${q.y}`;
              })
              .join(" ")}
            fill="none"
            stroke={item.color}
            strokeWidth={item.width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      {d?.kind === "Ink" && (
        <polyline
          points={d.points
            .map((p) => {
              const q = display(p);
              return `${q.x},${q.y}`;
            })
            .join(" ")}
          fill="none"
          stroke={e.color}
          strokeWidth={e.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {d?.kind === "erase" && (
        <circle
          cx={display(d.points.at(-1)!).x}
          cy={display(d.points.at(-1)!).y}
          r={e.radius}
          fill="#ffffff80"
          stroke="#d22f32"
          strokeWidth={1 / scale}
        />
      )}
    </svg>
  );
}

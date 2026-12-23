import {
  areaGeometry,
  areaHandles,
  areaOpacity,
  type Area,
} from "../core/annotations/area";
import { shift } from "../core/annotations/dimension";
import type { Point } from "../core/viewport";
import type { AnnotationControls } from "./useAnnotations";

export function AreaOverlay({
  preview,
  selected,
  fixed,
  display,
  offset,
  scale,
  color,
}: {
  preview: AnnotationControls["areaPreview"];
  selected?: Area;
  fixed: Point[];
  display: (point: Point) => Point;
  offset: Point;
  scale: number;
  color: string;
}) {
  const g = preview?.geometry ?? (selected && areaGeometry(selected));
  if (!g) return null;
  const px = 1 / scale;
  const at = (p: Point) => display(shift(p, offset));
  const path = (points: Point[]) =>
    points
      .map((p) => {
        const q = at(p);
        return q.x + "," + q.y;
      })
      .join(" ");
  const { points } = g;
  const invalid = !!preview?.error;
  const stroke = invalid ? "#ad2816" : color;
  const origin = at(g.origin);
  const next = at(shift(g.origin, g.tangent));
  const angle =
    (Math.atan2(next.y - origin.y, next.x - origin.x) * 180) / Math.PI;
  const handles = selected
    ? areaHandles(points, scale * selected.userUnit)
    : fixed.map((point, index) => ({ kind: "vertex", point, index }));
  const showPreview = !!preview || offset.x !== 0 || offset.y !== 0;
  return (
    <g data-testid={showPreview ? "area-preview" : "area-selection"}>
      {showPreview && (
        <>
          <polyline
            points={path(points)}
            stroke={stroke}
            strokeWidth={Math.max(1, 1.5 * px)}
            strokeLinejoin="round"
            fill={stroke}
            fillOpacity={invalid || selected ? 0 : areaOpacity}
          />
          {points.length >= 3 && (
            <polyline
              points={path([points.at(-1)!, points[0]])}
              stroke={stroke}
              strokeWidth={Math.max(1, 1.5 * px)}
              strokeDasharray={selected ? undefined : 4 * px}
            />
          )}
        </>
      )}
      {points.length >= 3 && !invalid && (
        <>
          <polygon
            points={path(g.label)}
            data-testid="area-label"
            fill={showPreview ? "white" : "none"}
            stroke={selected ? "#138579" : "none"}
            strokeWidth={px}
            strokeDasharray={3 * px}
            pointerEvents={selected ? "all" : "none"}
            cursor="move"
          />
          {showPreview && (
            <text
              x={origin.x}
              y={origin.y}
              fontSize={11}
              fontWeight="bold"
              fill="#1e1e1e"
              fontFamily="Helvetica, Arial, sans-serif"
              transform={`rotate(${angle} ${origin.x} ${origin.y})`}
            >
              {g.text}
            </text>
          )}
        </>
      )}
      {handles.map(({ point, index, kind }) => {
        const { x, y } = at(point);
        const start = !selected && index === 0;
        return kind === "insert" ? (
          <g
            key={"insert" + index}
            transform={`translate(${x} ${y}) scale(${px})`}
            data-testid={"area-insert-" + index}
            pointerEvents="all"
            cursor="crosshair"
          >
            <rect
              x={-7}
              y={-7}
              width={14}
              height={14}
              rx={3}
              fill="#138579"
              stroke="white"
            />
            <path d="M-4 0H4M0-4V4" stroke="white" strokeWidth={2} />
          </g>
        ) : (
          <circle
            key={index}
            data-testid={"area-vertex-" + index}
            cx={x}
            cy={y}
            r={(start ? 8 : selected ? 6 : 4) * px}
            stroke={start ? "white" : "#138579"}
            strokeWidth={2 * px}
            fill={start ? "#138579" : "white"}
            cursor={selected ? "move" : "pointer"}
            pointerEvents={selected || start ? "all" : "none"}
          />
        );
      })}
    </g>
  );
}

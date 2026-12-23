import {
  dimensionGeometry,
  dimensionHandles,
  shift,
  type Dimension,
} from "../core/annotations/dimension";
import type { Point } from "../core/viewport";
import type { Draft } from "./useAnnotations";

export function DimensionOverlay({
  draft,
  previews,
  selected,
  display,
  scale,
  color,
  offset,
}: {
  draft: Draft | null;
  previews: Dimension[];
  selected?: Dimension;
  display: (point: Point) => Point;
  scale: number;
  color: string;
  offset: Point;
}) {
  const points = draft?.kind === "dimension" ? draft.points : [];
  const handles = selected ? dimensionHandles(previews[0] ?? selected) : points;
  const geometry = previews.map(dimensionGeometry).filter((g) => g.mm > 0);
  const xy = (point: Point) => {
    const p = display(point);
    return p.x + "," + p.y;
  };
  return (
    <>
      {geometry.map((g, i) => {
        const anchor = display(g.origin);
        const next = display(shift(g.origin, g.tangent));
        const angle =
          (Math.atan2(next.y - anchor.y, next.x - anchor.x) * 180) / Math.PI;
        return (
          <g key={i} data-testid="dimension-preview" fill={color}>
            <path
              d={g.segments
                .map(([p, q]) => "M" + xy(p) + "L" + xy(q))
                .join(" ")}
              strokeWidth={Math.max(0.8, 1 / scale)}
              stroke={color}
            />
            <polygon points={g.label.map(xy).join(" ")} fill="white" />
            <text
              x={anchor.x}
              y={anchor.y}
              fontSize={10}
              fontFamily="Helvetica, Arial, sans-serif"
              transform={
                "rotate(" + angle + " " + anchor.x + " " + anchor.y + ")"
              }
            >
              {g.base}
              {g.raised >= 0 && (
                <tspan dy="-3" fontSize={7}>
                  {g.raised}
                </tspan>
              )}
            </text>
          </g>
        );
      })}
      {!geometry.length && points.length > 0 && draft?.cursor && (
        <polyline
          points={xy(points[0]) + " " + xy(draft.cursor)}
          fill="none"
          stroke="#138579"
          strokeWidth={2 / scale}
          strokeDasharray={4 / scale}
        />
      )}
      {handles.map((point, i) => {
        const p = display(shift(point, offset));
        const r = (selected ? 6 : 4) / scale;
        const offsetHandle = selected && i === 2;
        const style = {
          fill: offsetHandle ? "#138579" : "white",
          stroke: offsetHandle ? "white" : "#138579",
          strokeWidth: 2 / scale,
          "data-testid": "dimension-handle-" + i,
        };
        return offsetHandle ? (
          <rect
            key={i}
            x={p.x - r}
            y={p.y - r}
            width={r * 2}
            height={r * 2}
            {...style}
            pointerEvents="all"
            cursor="move"
          />
        ) : (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={r}
            {...style}
            pointerEvents={selected ? "all" : "none"}
            cursor="crosshair"
          />
        );
      })}
    </>
  );
}

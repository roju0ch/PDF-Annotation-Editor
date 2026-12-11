export type Point = { x: number; y: number };
export type View = Point & { scale: number };
export type Matrix = [number, number, number, number, number, number];
export const MIN_SCALE = 0.05;
export const MAX_SCALE = 12;
const PAGE_MARGIN = 24;
export const toScreen = (p: Point, v: View): Point => ({
  x: p.x * v.scale + v.x,
  y: p.y * v.scale + v.y,
});
export const toWorld = (p: Point, v: View): Point => ({
  x: (p.x - v.x) / v.scale,
  y: (p.y - v.y) / v.scale,
});
export function zoomAt(v: View, anchor: Point, factor: number): View {
  const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.scale * factor));
  const p = toWorld(anchor, v);
  return { scale, x: anchor.x - p.x * scale, y: anchor.y - p.y * scale };
}
/** Scale from the last user-selected view, so aspect-ratio changes and zoom
 * limits are reversible even when the OS reports many intermediate sizes. */
export function resizeView(reference: View, before: Point, after: Point): View {
  const center = toWorld({ x: before.x / 2, y: before.y / 2 }, reference);
  const scale = Math.max(
    MIN_SCALE,
    Math.min(
      MAX_SCALE,
      reference.scale * Math.min(after.x / before.x, after.y / before.y),
    ),
  );
  return {
    scale,
    x: after.x / 2 - center.x * scale,
    y: after.y / 2 - center.y * scale,
  };
}

/** The user's last view selection is independent of subsequent stage sizes. */
export type ViewSetting =
  | { mode: "free"; box: Point; view: View }
  | { mode: "page" | "width"; width: number; height: number; top: number };

export function viewForBox(setting: ViewSetting, box: Point): View {
  if (setting.mode === "free") {
    return setting.box.x === box.x && setting.box.y === box.y
      ? setting.view
      : resizeView(setting.view, setting.box, box);
  }
  const view = fit(
    setting.width,
    setting.height,
    box,
    setting.mode === "width",
  );
  return { ...view, y: view.y - setting.top * view.scale };
}

export function transform(p: Point, m: Matrix): Point {
  return {
    x: p.x * m[0] + p.y * m[2] + m[4],
    y: p.x * m[1] + p.y * m[3] + m[5],
  };
}
export function inverse(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m,
    det = a * d - b * c;
  if (Math.abs(det) < 1e-12) throw new Error("Singuläre Transformation");
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
}
export function fit(
  width: number,
  height: number,
  box: Point,
  onlyWidth = false,
): View {
  const scale = Math.max(
    MIN_SCALE,
    Math.min(
      MAX_SCALE,
      (box.x - 2 * PAGE_MARGIN) / width,
      onlyWidth ? MAX_SCALE : (box.y - 2 * PAGE_MARGIN) / height,
    ),
  );
  return {
    scale,
    x: (box.x - width * scale) / 2,
    y: onlyWidth ? PAGE_MARGIN : (box.y - height * scale) / 2,
  };
}
export function wheelPixels(delta: number, mode: number, viewportSize: number) {
  return delta * (mode === 1 ? 16 : mode === 2 ? viewportSize : 1);
}

export function scrollLimits(
  size: number,
  viewportSize: number,
  firstSize = size,
  lastSize = size,
) {
  return {
    start: Math.max(PAGE_MARGIN, (viewportSize - firstSize) / 2),
    end:
      viewportSize -
      size -
      Math.max(PAGE_MARGIN, (viewportSize - lastSize) / 2),
  };
}

export function scrollAxis(
  position: number,
  delta: number,
  { start, end }: ReturnType<typeof scrollLimits>,
) {
  // Pointer panning and cursor zoom can leave the view outside these limits.
  // Scrolling can move back towards the document without snapping to it.
  return Math.max(
    Math.min(position, end),
    Math.min(Math.max(position, start), position - delta),
  );
}

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type RefObject,
} from "react";
import { fit, resizeFittedView, type Point, type View } from "../core/viewport";

type Sheet = { width: number; height: number };
type PageFit = { sheet: Sheet; widthOnly: boolean; box: Point };
type Frame = { box: Point; view: View; pageFit?: PageFit };

// Keep the view at the last user action as the reference. Dragging a window
// through a zoom limit and back must not accumulate rounding or lose zoom.
function viewInBox({ view, box, pageFit }: Frame): View {
  if (!pageFit) return view;
  const { sheet, widthOnly, box: before } = pageFit;
  if (before.x === box.x && (widthOnly || before.y === box.y)) return view;
  return resizeFittedView(
    view,
    fit(sheet.width, sheet.height, before, widthOnly),
    fit(sheet.width, sheet.height, box, widthOnly),
  );
}

export function usePdfViewport(
  stage: RefObject<HTMLDivElement | null>,
  desktop: boolean,
) {
  const [frame, setFrame] = useState<Frame>({
    box: { x: 800, y: 600 },
    view: { x: 24, y: 24, scale: 1 },
  });
  const view = useMemo(() => viewInBox(frame), [frame]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      setFrame((f) =>
        f.box.x === width && f.box.y === height
          ? f
          : { ...f, box: { x: width, y: height } },
      );
    });
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, [stage]);

  const updateView = useCallback((change: (v: View) => View) => {
    setFrame((f) => ({
      ...f,
      view: change(viewInBox(f)),
      pageFit: f.pageFit && { ...f.pageFit, box: f.box },
    }));
  }, []);
  const fitSheet = useCallback(
    (sheet: Sheet, top: number, widthOnly?: boolean, available?: Point) => {
      setFrame((f) => {
        const box = available ?? f.box;
        const fitWidth = widthOnly ?? f.pageFit?.widthOnly ?? desktop;
        const fitted = fit(sheet.width, sheet.height, box, fitWidth);
        return {
          box,
          view: { ...fitted, y: fitted.y - top * fitted.scale },
          pageFit: desktop ? { sheet, widthOnly: fitWidth, box } : undefined,
        };
      });
    },
    [desktop],
  );
  return { box: frame.box, view, updateView, fitSheet };
}

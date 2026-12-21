import type { CSSProperties, ReactNode } from "react";
import type { View } from "../core/viewport";

export function PdfWorld({
  view,
  settled,
  snapRatio,
  children,
}: {
  view: View;
  settled?: View;
  snapRatio?: number;
  children: ReactNode;
}) {
  // WebKitGTK and WKWebView can magnify the old layer even after tiles refresh.
  // At rest, move the zoom into layout and avoid resampling the new tiles at
  // fractional pixel offsets. Keep the view itself precise for the next gesture.
  const layoutScale = settled?.scale ?? 1;
  const atRest = settled === view;
  const position = (value: number) =>
    atRest && snapRatio ? Math.round(value * snapRatio) / snapRatio : value;
  return (
    <div
      className="world"
      data-testid="world"
      style={{
        transform: `translate(${position(view.x)}px, ${position(view.y)}px) scale(${view.scale / layoutScale})`,
        willChange: atRest ? "auto" : undefined,
      }}
    >
      {settled ? (
        <div
          style={
            {
              position: "relative",
              zoom: layoutScale,
              "--pdf-layout-scale": layoutScale,
              "--pdf-inverse-layout-scale": 1 / layoutScale,
            } as CSSProperties
          }
        >
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

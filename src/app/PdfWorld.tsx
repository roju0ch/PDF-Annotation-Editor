import type { CSSProperties, ReactNode } from "react";
import type { View } from "../core/viewport";

export function PdfWorld({
  view,
  settled,
  children,
}: {
  view: View;
  settled?: View;
  children: ReactNode;
}) {
  // WKWebView can keep magnifying a composited layer after its tiles refresh.
  // Commit the resting scale to layout once the gesture has finished.
  const layoutScale = settled?.scale ?? 1;
  return (
    <div
      className="world"
      data-testid="world"
      style={{
        transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale / layoutScale})`,
        willChange: settled === view ? "auto" : undefined,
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

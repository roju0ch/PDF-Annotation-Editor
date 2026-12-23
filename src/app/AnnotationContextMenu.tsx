import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { safeViewport } from "../adapters/platform/safeArea";
import type { AnnotationContext, AnnotationControls } from "./useAnnotations";

export function AnnotationContextMenu({
  editor,
  context,
  stage,
}: {
  editor: AnnotationControls;
  context: AnnotationContext;
  stage: RefObject<HTMLDivElement | null>;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const { closeContext } = editor;
  useLayoutEffect(() => {
    const el = menu.current!;
    const bounds = el.getBoundingClientRect();
    const safe = safeViewport();
    el.style.left = `${Math.max(safe.left + 8, Math.min(context.screen.x, safe.right - bounds.width - 8))}px`;
    el.style.top = `${Math.max(safe.top + 8, Math.min(context.screen.y, safe.bottom - bounds.height - 8))}px`;
    el.querySelector<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)',
    )?.focus({ preventScroll: true });
  }, [context]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) closeContext();
    };
    const blur = () => closeContext();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", blur);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", blur);
      window.removeEventListener("blur", blur);
    };
  }, [closeContext]);
  const activate = (action: () => void, focusStage = true) => {
    action();
    closeContext();
    if (focusStage) stage.current?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={menu}
      className="annotation-context-menu"
      role="menu"
      aria-label="Annotationsaktionen"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (!["ArrowDown", "ArrowUp", "Home", "End", "Tab"].includes(e.key))
          return;
        if (e.key === "Tab") {
          closeContext();
          return;
        }
        e.preventDefault();
        const buttons = [
          ...menu.current!.querySelectorAll<HTMLButtonElement>(
            '[role="menuitem"]:not(:disabled)',
          ),
        ];
        const index = buttons.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? buttons.length - 1
              : (index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                buttons.length;
        buttons[next]?.focus();
      }}
    >
      {context.mode === "selection" ? (
        <>
          {editor.removeAreaVertex && (
            <button
              role="menuitem"
              disabled={editor.busy}
              onClick={() => activate(editor.removeAreaVertex!)}
            >
              Eckpunkt entfernen
            </button>
          )}
          {editor.canEditContext && (
            <button
              role="menuitem"
              onClick={() => activate(editor.editContext, false)}
            >
              Bearbeiten
            </button>
          )}
          <button
            role="menuitem"
            disabled={editor.busy || editor.selection.length === 0}
            onClick={() => activate(() => void editor.copySelection())}
          >
            Kopieren <kbd>Strg+C</kbd>
          </button>
          <button
            role="menuitem"
            disabled={editor.busy || editor.selection.length === 0}
            onClick={() => activate(() => void editor.copySelection(true))}
          >
            Ausschneiden <kbd>Strg+X</kbd>
          </button>
          <button
            role="menuitem"
            disabled={editor.busy || editor.selection.length === 0}
            onClick={() => activate(() => void editor.deleteSelection())}
          >
            Löschen
          </button>
        </>
      ) : (
        <>
          <button
            role="menuitem"
            disabled={editor.busy || !editor.hasClipboard}
            onClick={() => activate(() => void editor.paste())}
          >
            Einfügen <kbd>Strg+V</kbd>
          </button>
          <button
            role="menuitem"
            disabled={editor.busy}
            onClick={() => activate(editor.pasteImage)}
          >
            Bild aus Zwischenablage
          </button>
          <button
            role="menuitem"
            disabled={editor.busy}
            onClick={() => activate(editor.chooseImage)}
          >
            Bild einfügen …
          </button>
          <button
            role="menuitem"
            disabled={
              editor.busy ||
              !editor.items.some((a) => a.editable && a.page === context.page)
            }
            onClick={() => activate(editor.selectAll)}
          >
            Alle Kommentare markieren <kbd>Strg+A</kbd>
          </button>
        </>
      )}
      <button role="menuitem" onClick={() => activate(closeContext)}>
        Schließen
      </button>
    </div>
  );
}

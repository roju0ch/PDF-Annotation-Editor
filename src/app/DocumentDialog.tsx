import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

type PendingDecision = {
  promise: Promise<boolean>;
  resolve: (discard: boolean) => void;
  focus: HTMLElement | null;
};
export type DocumentDiscardAction = "open" | "close" | "close-document";

/** A shared app modal also works in WebViews without JavaScript confirm UI. */
export function useDocumentDiscardDialog(
  returnFocus: RefObject<HTMLDivElement | null>,
) {
  const pending = useRef<PendingDecision | null>(null);
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<DocumentDiscardAction>("open");
  const request = useCallback((nextAction: DocumentDiscardAction = "open") => {
    if (pending.current) return pending.current.promise;
    let resolve!: (discard: boolean) => void;
    const promise = new Promise<boolean>((answer) => {
      resolve = answer;
    });
    pending.current = {
      promise,
      resolve,
      focus:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
    };
    setAction(nextAction);
    setOpen(true);
    return promise;
  }, []);
  const decide = useCallback((discard: boolean) => {
    const decision = pending.current;
    if (!decision) return;
    pending.current = null;
    setOpen(false);
    decision.resolve(discard);
  }, []);
  const focusTarget = useCallback(
    () => pending.current?.focus ?? returnFocus.current,
    [returnFocus],
  );
  useEffect(
    () => () => {
      const decision = pending.current;
      pending.current = null;
      // An unmounted importer must never leave a native queue request hanging.
      decision?.resolve(false);
    },
    [],
  );
  return {
    request,
    dialog: open && (
      <DocumentDialog
        title="Ungesicherte Änderungen"
        description={
          action === "close"
            ? "Ungesicherte Änderungen verwerfen und dieses Fenster schließen?"
            : action === "close-document"
              ? "Ungesicherte Änderungen verwerfen und dieses Dokument schließen?"
              : "Ungesicherte Änderungen verwerfen und eine andere PDF öffnen?"
        }
        onCancel={() => decide(false)}
        focusTarget={focusTarget}
        returnFocus={returnFocus}
      >
        <div className="document-discard-actions">
          <button type="button" onClick={() => decide(false)}>
            Abbrechen
          </button>
          <button type="button" onClick={() => decide(true)}>
            {action === "open"
              ? "Verwerfen und öffnen"
              : "Verwerfen und schließen"}
          </button>
        </div>
      </DocumentDialog>
    ),
  };
}

export function DocumentDialog({
  title,
  description,
  children,
  onCancel,
  focusTarget,
  returnFocus,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
  onCancel: () => void;
  focusTarget?: () => HTMLElement | null;
  returnFocus: RefObject<HTMLDivElement | null>;
}) {
  const element = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useLayoutEffect(() => {
    const dialog = element.current!;
    const previous = focusTarget?.();
    const fallback = returnFocus.current;
    dialog.showModal();
    dialog
      .querySelector<HTMLElement>("input:enabled, button:enabled")
      ?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      // The importer releases its edit lock in the promise continuation. Wait
      // until then before focusing a temporarily disabled underlying text field.
      requestAnimationFrame(() => {
        const target =
          previous?.isConnected && !previous.matches(":disabled")
            ? previous
            : fallback;
        if (target?.isConnected) target.focus({ preventScroll: true });
      });
    };
  }, [focusTarget, returnFocus]);
  return (
    <dialog
      ref={element}
      className="document-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-modal="true"
      onKeyDown={(event) => {
        // In particular Escape must not cancel an underlying text-comment
        // draft, and editor shortcuts must not operate behind this modal.
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        } else if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "s"
        ) {
          event.preventDefault();
        } else if (event.key === "Tab") {
          const controls = [
            ...event.currentTarget.querySelectorAll<HTMLElement>(
              'input:enabled, button:enabled, [tabindex="0"]',
            ),
          ];
          const index = controls.indexOf(document.activeElement as HTMLElement);
          event.preventDefault();
          controls[
            (index + (event.shiftKey ? -1 : 1) + controls.length) %
              controls.length
          ]?.focus();
        }
      }}
      onPaste={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClose={onCancel}
    >
      <h2 id={titleId}>{title}</h2>
      <p id={descriptionId}>{description}</p>
      {children}
    </dialog>
  );
}

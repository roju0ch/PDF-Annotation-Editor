import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useId,
  type ReactNode,
} from "react";

import { safeViewport } from "../adapters/platform/safeArea";

export const openMenuSelector =
  ".compact-menu:popover-open, .annotation-context-menu";
export const openControlSelector = `dialog[open], ${openMenuSelector}`;

function dismissMenu(target: string) {
  document.getElementById(target)?.hidePopover();
  document
    .querySelector<HTMLButtonElement>(
      `header button[popovertarget="${target}"]`,
    )
    ?.focus();
}
/** One Escape dispatcher: active editor dialog, then menu, then editor tool. */
export function useMenuKeyboard(onEscape: (event: KeyboardEvent) => boolean) {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      )
        return;
      if (document.querySelector(".free-text-dialog[open]")) {
        if (onEscape(event)) event.preventDefault();
        return;
      }
      // Firefox can move focus to the document when a form button becomes
      // disabled. Handle Escape even when focus is no longer inside the menu.
      const menu = document.querySelector<HTMLElement>(
        ".compact-menu:popover-open",
      );
      if (menu) {
        event.preventDefault();
        dismissMenu(menu.id);
        return;
      }
      if (onEscape(event)) event.preventDefault();
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [onEscape]);
}
const paths = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  pages: "M8 3h12v15H8V3ZM4 7v14h12",
  textSelect: "M4 5h12v3M4 8V5m6 0v14m-4 0h8m3-7 2 1 2-1m-2 1v7m-2 1 2-1 2 1",
  select: "m4 3 6 18 3-8 8-3L4 3Z",
  marquee: "M3 8V4h4m3 0h4m3 0h4v4m0 3v2m0 3v4h-4m-3 0h-4m-3 0H3v-4m0-3v-2",
  note: "M4 3h16v12l-6 6H4V3Zm10 18v-7h6M8 7h8M8 11h5",
  text: "M3 4h18v16H3V4Zm5 4h8M12 8v8M10 16h4",
  image: "M3 4h18v16H3V4Zm0 12 6-6 5 5 3-3 4 4M16 8h.01",
  dimension: "M4 4v16M20 4v16M2 10h20M1 13l6-6m10 6 6-6M9 16h6",
  eraser: "m3 15 11-11 7 7-10 10H9l-6-6Zm5-5 7 7M11 21h10",
  settings: "M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6",
  open: "M3 7h6l2-3h10v16H3V7Zm0 4h18",
  pen: "m4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01",
  undo: "m8 4-5 5 5 5M3 9h11a7 7 0 0 1 0 14",
  redo: "m16 4 5 5-5 5M21 9H10a7 7 0 0 0 0 14",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  chevron: "m7 10 5 5 5-5",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function MenuHeading({
  target,
  children,
}: {
  target: string;
  children: ReactNode;
}) {
  return (
    <div className="menu-heading">
      <h2>{children}</h2>
      <button
        type="button"
        onClick={() => dismissMenu(target)}
        aria-label="Menü schließen"
        title="Schließen"
      >
        ×
      </button>
    </div>
  );
}

export function ToolButton({
  icon,
  label,
  pressed,
  disabled,
  onClick,
  popoverTarget,
}: {
  icon: keyof typeof paths;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  popoverTarget?: string;
}) {
  const [visible, setVisible] = useState(false);
  const button = useRef<HTMLButtonElement>(null),
    tip = useRef<HTMLSpanElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (!visible) return;
    const position = () => {
      const anchor = button.current!.getBoundingClientRect(),
        el = tip.current!;
      const bounds = el.getBoundingClientRect();
      const safe = safeViewport();
      el.style.left = `${Math.max(safe.left + 8, Math.min(anchor.x + anchor.width / 2 - bounds.width / 2, safe.right - bounds.width - 8))}px`;
      el.style.top = `${Math.max(safe.top + 8, Math.min(anchor.bottom + 6, safe.bottom - bounds.height - 8))}px`;
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [visible]);
  return (
    <button
      ref={button}
      className="icon-button tool-button"
      aria-label={label}
      aria-pressed={pressed}
      aria-describedby={visible ? id : undefined}
      disabled={disabled}
      popoverTarget={popoverTarget}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch") setVisible(true);
      }}
      onPointerLeave={() => {
        if (!button.current?.matches(":focus-visible")) setVisible(false);
      }}
      onFocus={() => {
        if (button.current?.matches(":focus-visible")) setVisible(true);
      }}
      onBlur={() => setVisible(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && visible) {
          setVisible(false);
        }
      }}
      onClick={() => {
        setVisible(false);
        onClick?.();
      }}
    >
      <Icon name={icon} />
      {visible && (
        <span ref={tip} id={id} role="tooltip" className="tool-tooltip">
          {label}
        </span>
      )}
    </button>
  );
}

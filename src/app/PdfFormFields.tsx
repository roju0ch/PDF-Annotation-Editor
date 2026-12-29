import { useRef } from "react";
import type { PageInfo } from "../adapters/pdf/types";
import type { FieldChange, FormWidget } from "../core/annotations/model";

type Props = {
  fields: FormWidget[];
  page: number;
  info: PageInfo;
  pending: FieldChange | null;
  change: (command: FieldChange) => void;
  reveal: (rect: DOMRect) => void;
};
export function PdfFormFields({
  fields,
  page,
  info,
  pending,
  change,
  reveal,
}: Props) {
  const session = useRef(0);
  // While waiting for the worker, update the whole radio group together.
  // Two controlled inputs with the same name cannot both remain checked.
  const pendingGroup =
    pending && fields.find((f) => f.id === pending.widget)?.group;
  return fields.map((field) => {
    const [x, y, r, b] = field.bounds;
    const rotation = (((info.rotation - field.rotation) % 360) + 360) % 360;
    const sideways = rotation === 90 || rotation === 270;
    const width = sideways ? b - y : r - x,
      height = sideways ? r - x : b - y;
    const style = {
      left: (x + r - width) / 2 - info.origin[0],
      top: (y + b - height) / 2 - info.origin[1],
      width,
      height,
      transform: `rotate(${rotation}deg)`,
      fontSize: Math.min(13, Math.max(6, height * 0.65)),
    };
    if (field.kind === "unsupported") {
      return (
        <span
          key={field.id}
          className="pdf-field unavailable"
          title={field.label + " · " + field.reason}
          style={style}
          aria-label={field.label + " · " + field.reason}
          role="note"
        />
      );
    }
    const input = (value: string) =>
      change({
        action: "set-field",
        page,
        widget: field.id,
        value,
        session: field.kind === "text" ? session.current : undefined,
      });
    const props = {
      className: "pdf-field",
      style,
      "aria-label":
        field.kind === "radiobutton"
          ? field.label + " · " + field.on
          : field.label,
      title: field.label,
      autoComplete: "off",
      spellCheck: false,
      onFocus: (e: React.FocusEvent<HTMLElement>) => {
        session.current = performance.now();
        reveal(e.currentTarget.getBoundingClientRect());
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === "Escape") {
          e.currentTarget.blur();
          e.preventDefault();
        }
        if (e.key === "Tab") {
          const fields = Array.from(
            document.querySelectorAll<HTMLElement>(
              ".pdf-field:not(.unavailable)",
            ),
          );
          const next =
            fields[fields.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)];
          if (next) {
            e.preventDefault();
            next.focus({ preventScroll: true });
          }
        }
        if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "s")
          e.stopPropagation();
      },
    };
    const value =
      pending && pendingGroup === field.group ? pending.value : field.value;
    if (field.kind === "text") {
      const text = {
        ...props,
        value,
        maxLength: field.maxLength,
        onChange: (
          e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
        ) => input(e.currentTarget.value),
      };
      return field.multiline ? (
        <textarea key={field.id} {...text} />
      ) : (
        <input key={field.id} type="text" {...text} />
      );
    }
    if ("options" in field)
      return (
        <select
          key={field.id}
          {...props}
          value={value}
          size={
            field.kind === "listbox"
              ? Math.min(6, Math.max(2, field.options.length))
              : 1
          }
          onChange={(e) => input(e.currentTarget.value)}
        >
          {!field.options.some((o) => o.value === value) && (
            <option value={value} disabled>
              {value}
            </option>
          )}
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    return (
      <input
        key={field.id}
        {...props}
        type={field.kind === "checkbox" ? "checkbox" : "radio"}
        name={
          field.kind === "radiobutton" ? "pdf-radio-" + field.group : undefined
        }
        checked={value === field.on}
        onChange={(e) => input(e.currentTarget.checked ? field.on : "Off")}
      />
    );
  });
}

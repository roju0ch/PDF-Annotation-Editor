import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type KeyboardEvent,
} from "react";
import type { Quad } from "mupdf";
import type { PdfClient } from "../adapters/pdf/client";
import { normalizeSearchText, searchBatchSize } from "../adapters/pdf/search";
import type { PageInfo, TextMatch } from "../adapters/pdf/types";

type Hit = TextMatch & { page: number };
export type SearchMark = { page: number; quads: Quad[] };

export function PdfSearchPanel({
  client,
  pages,
  textRevision,
  field,
  onMark,
  onClose,
  blocked,
}: {
  client: RefObject<PdfClient | null>;
  pages: PageInfo[];
  textRevision: number;
  field: RefObject<HTMLInputElement | null>;
  onMark: (mark: SearchMark | null) => void;
  onClose: () => void;
  blocked: boolean;
}) {
  const [query, setQuery] = useState("");
  const needle = normalizeSearchText(query);
  const [hits, setHits] = useState<Hit[]>([]);
  const [choice, setChoice] = useState<{ index: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const loadMore = useRef<() => void>(() => {});
  const locating = useRef(Promise.resolve());
  const activeRow = useRef<HTMLLIElement>(null);
  const hit = choice && hits[choice.index];
  const showMark = useEffectEvent((mark: SearchMark | null) => {
    if (!mark || !blocked) onMark(mark);
  });

  useLayoutEffect(() => field.current?.focus(), [field]);

  useLayoutEffect(() => {
    setHits([]);
    setChoice(null);
    setError("");
    setMore(false);
    const worker = client.current;
    setPending(Boolean(needle && worker));
    if (!needle || !worker) return;
    let cancelled = false;
    let page = 0,
      offset = 0,
      count = 0;
    let running = false;
    const current = () => !cancelled && client.current === worker;
    const read = async () => {
      if (running || !current()) return;
      running = true;
      setPending(true);
      setMore(false);
      let remaining = searchBatchSize;
      try {
        while (page < pages.length && remaining > 0) {
          const info = pages[page];
          const reply = await worker.request({
            type: "search-text",
            page,
            pageId: info.id,
            rotation: info.rotation,
            query: needle,
            offset,
            limit: remaining,
          });
          if (!current() || reply.stale) return;
          const batch = reply.textMatches!.map((match) => ({ ...match, page }));
          if (batch.length) {
            count += batch.length;
            remaining -= batch.length;
            setHits((previous) => previous.concat(batch));
          }
          offset = reply.nextOffset ?? 0;
          if (reply.nextOffset === undefined) page++;
        }
        setMore(page < pages.length);
        // A Down press at the end can request the first hit of the next batch.
        // If the remaining pages are empty, continue at the first result.
        setChoice((selected) =>
          selected && selected.index >= count ? { index: 0 } : selected,
        );
      } catch (failure) {
        if (current())
          setError(
            failure instanceof Error
              ? failure.message
              : "PDF-Suche fehlgeschlagen.",
          );
      } finally {
        running = false;
        if (current()) setPending(false);
      }
    };
    loadMore.current = () => void read();
    const timer = window.setTimeout(loadMore.current, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      loadMore.current = () => {};
    };
  }, [client, needle, pages, textRevision]);

  useLayoutEffect(() => {
    showMark(null);
    if (!hit) return;
    const worker = client.current;
    const info = pages[hit.page];
    if (!worker || !info) return;
    let cancelled = false;
    activeRow.current?.scrollIntoView({ block: "nearest" });
    // Holding an arrow key can select several rows while a complex page is
    // being read. Only send the latest outstanding selection to the worker.
    locating.current = locating.current
      .then(async () => {
        if (cancelled) return;
        const reply = await worker.request({
          type: "locate-match",
          page: hit.page,
          pageId: info.id,
          rotation: info.rotation,
          start: hit.start,
          end: hit.end,
        });
        if (!cancelled && worker === client.current && reply.matchQuads?.length)
          showMark({ page: hit.page, quads: reply.matchQuads });
      })
      .catch((failure: unknown) => {
        if (!cancelled && worker === client.current)
          setError(
            failure instanceof Error
              ? failure.message
              : "Fundstelle konnte nicht angezeigt werden.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [choice, client, hit, pages]);

  function navigate(event: KeyboardEvent) {
    if (
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!hits.length || blocked) return;
    event.preventDefault();
    const forward = event.key === "ArrowDown";
    const index = (choice?.index ?? (forward ? -1 : 0)) + (forward ? 1 : -1);
    if (index >= hits.length && (more || pending)) {
      setChoice({ index: hits.length });
      if (more) loadMore.current();
    } else setChoice({ index: (index + hits.length) % hits.length });
  }

  let status = hits.length
    ? `${hits.length} Treffer${more ? " geladen" : ""}`
    : "";
  if (pending) status = [status, "Suche läuft …"].filter(Boolean).join(" · ");
  else if (needle && !hits.length) status = "Keine Treffer";
  return (
    <aside
      id="pdf-search"
      className="pdf-search"
      aria-label="PDF durchsuchen"
      onKeyDown={navigate}
    >
      <div className="menu-heading">
        <h2>PDF durchsuchen</h2>
        <button type="button" aria-label="Suche schließen" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        ref={field}
        type="search"
        role="combobox"
        aria-label="Suchbegriff"
        aria-controls="pdf-search-results"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-activedescendant={hit ? `pdf-hit-${choice!.index}` : undefined}
        placeholder="Suchbegriff eingeben"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p role="status" className="pdf-search-status">
        {error || status}
      </p>
      <ol id="pdf-search-results" role="listbox" aria-label="Suchergebnisse">
        {hits.map((item, index) => (
          <li
            key={index}
            id={`pdf-hit-${index}`}
            role="option"
            aria-selected={choice?.index === index}
            ref={choice?.index === index ? activeRow : undefined}
            aria-disabled={blocked || undefined}
            onClick={() => {
              if (blocked) return;
              field.current?.focus({ preventScroll: true });
              setChoice({ index });
            }}
          >
            <span className="pdf-search-page">Seite {item.page + 1}</span>
            <span>
              {item.before}
              <mark>{item.text}</mark>
              {item.after}
            </span>
          </li>
        ))}
      </ol>
      {more && (
        <button
          type="button"
          onClick={() => {
            field.current?.focus({ preventScroll: true });
            loadMore.current();
          }}
        >
          Weitere Treffer laden
        </button>
      )}
    </aside>
  );
}

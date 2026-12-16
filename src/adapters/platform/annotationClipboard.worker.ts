import { checkSnapshot } from "../../core/annotations/clipboard";
import type { AnnotationClipboard } from "../../core/annotations/model";

// One authority per app URL and storage partition. No per-tab snapshot caches,
// wall clocks, broadcasts of PDF data or persistent records.
const tabs = new Set<MessagePort>();
let sequence = 0;
let current: {
  ticket: number;
  bytes: AnnotationClipboard;
  marked: boolean;
} | null = null;

self.addEventListener("connect", (event) => {
  const [tab] = (event as MessageEvent).ports;
  tabs.add(tab);
  let ticket = 0;
  tab.onmessage = ({ data, ports }) => {
    if (data === "close") {
      tabs.delete(tab);
      tab.close();
      if (!tabs.size) current = null;
      return;
    }
    const [reply] = ports;
    if (!reply) return;
    try {
      switch (data?.action) {
        case "begin":
          // Order by the start of Copy, even when encoding a large group is slow.
          ticket = ++sequence;
          reply.postMessage(ticket);
          break;
        case "write":
          if (
            !ticket ||
            data.ticket !== ticket ||
            ticket <= (current?.ticket ?? 0) ||
            typeof data.marked !== "boolean"
          )
            throw new Error();
          checkSnapshot(data.bytes);
          current = { ticket, bytes: data.bytes, marked: data.marked };
          ticket = 0;
          reply.postMessage(true);
          for (const peer of tabs) peer.postMessage("available");
          break;
        case "read":
          reply.postMessage(
            data.image && current?.marked ? null : (current?.bytes ?? null),
          );
          break;
        default:
          throw new Error();
      }
    } catch {
      reply.postMessage(false);
    } finally {
      reply.close();
    }
  };
  tab.postMessage(current ? "available" : "ready");
});

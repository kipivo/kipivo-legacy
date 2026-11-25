const maxFrame = 2 * 1024 * 1024;
const idleMs = 35_000;

export async function readEventStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal | undefined,
  onData: (data: string) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let data = "";
  let skipLf = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const cancel = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (!signal?.aborted) {
      timer = setTimeout(() => {
        timedOut = true;
        cancel();
      }, idleMs);
      const next = await reader.read();
      clearTimeout(timer);
      if (timedOut) throw new Error("The local runner event stream timed out.");
      if (next.done || signal?.aborted) return;
      const text = decoder.decode(next.value, { stream: true });
      if (!text) continue;
      pending += skipLf && text.startsWith("\n") ? text.slice(1) : text;
      skipLf = false;
      let offset = 0;
      const lines = /\r\n|[\r\n]/g;
      for (const match of pending.matchAll(lines)) {
        const line = pending.slice(offset, match.index);
        offset = match.index + match[0].length;
        skipLf = offset === pending.length && match[0] === "\r";
        if (!line && data) {
          onData(data.slice(0, -1));
          data = "";
        } else if (line.startsWith("data:")) {
          const value = line.slice(5);
          data += `${value.startsWith(" ") ? value.slice(1) : value}\n`;
        } else if (line === "data") {
          data += "\n";
        }
        if (data.length > maxFrame) throw new Error("Runner event frame exceeds the size limit.");
      }
      pending = pending.slice(offset);
      if (pending.length > maxFrame) throw new Error("Runner event line exceeds the size limit.");
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

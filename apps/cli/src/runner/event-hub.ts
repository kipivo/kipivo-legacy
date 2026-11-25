import type { RunnerStreamEvent, RunSummary } from "@kipivo/runtime/runs";

const bufferBytes = 2 * 1024 * 1024;
const maxSubscribers = 32;
const heartbeatMs = 15_000;

export function createEventHub() {
  const encoder = new TextEncoder();
  const subscribers = new Set<{
    send(frame: Uint8Array): void;
    close(): void;
  }>();
  const encode = (event: RunnerStreamEvent) => encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
  const heartbeat = encoder.encode(": heartbeat\n\n");
  let timer: ReturnType<typeof setInterval> | undefined;

  function subscribe(runs: RunSummary[], signal: AbortSignal) {
    if (subscribers.size >= maxSubscribers) return null;
    let cancel: (() => void) | undefined;
    return new ReadableStream<Uint8Array>(
      {
        start(controller) {
          let closed = false;
          function remove() {
            if (closed) return false;
            closed = true;
            subscribers.delete(subscriber);
            signal.removeEventListener("abort", subscriber.close);
            if (!subscribers.size) {
              clearInterval(timer);
              timer = undefined;
            }
            return true;
          }
          const subscriber = {
            send(frame: Uint8Array) {
              if (closed) return;
              try {
                if ((controller.desiredSize ?? 0) < frame.byteLength) {
                  throw new Error("Runner event subscriber fell behind.");
                }
                controller.enqueue(frame);
              } catch (error) {
                remove();
                try {
                  controller.error(error);
                } catch {
                  // The stream may already have ended.
                }
              }
            },
            close() {
              if (!remove()) return;
              try {
                controller.close();
              } catch {
                // The stream may already have ended.
              }
            },
          };
          cancel = remove;
          if (signal.aborted) {
            subscriber.close();
            return;
          }
          subscribers.add(subscriber);
          signal.addEventListener("abort", subscriber.close, { once: true });
          if (timer === undefined) {
            timer = setInterval(() => {
              for (const current of subscribers) current.send(heartbeat);
            }, heartbeatMs);
            timer.unref?.();
          }
          subscriber.send(encode({ type: "snapshot", runs }));
        },
        cancel() {
          cancel?.();
        },
      },
      { highWaterMark: bufferBytes, size: (frame) => frame?.byteLength ?? 0 },
    );
  }

  return {
    subscribe,
    publish(event: RunnerStreamEvent) {
      if (!subscribers.size) return;
      const frame = encode(event);
      for (const subscriber of subscribers) subscriber.send(frame);
    },
    close() {
      for (const subscriber of subscribers) subscriber.close();
    },
  };
}

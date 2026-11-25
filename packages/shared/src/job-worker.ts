export function startJobWorker(
  run: (signal: AbortSignal) => Promise<void>,
  { intervalMs, onError }: { intervalMs: number; onError?: () => void },
) {
  const shutdown = new AbortController();
  let requested = false;
  let active: Promise<void> | undefined;

  function wake() {
    if (shutdown.signal.aborted) return;
    requested = true;
    if (active) return;
    active = Promise.resolve()
      .then(async () => {
        while (requested && !shutdown.signal.aborted) {
          requested = false;
          try {
            await run(shutdown.signal);
          } catch {
            onError?.();
          }
        }
      })
      .finally(() => {
        active = undefined;
        if (requested) wake();
      });
  }

  const timer = setInterval(wake, intervalMs);
  timer.unref?.();
  wake();

  return {
    wake,
    async close() {
      clearInterval(timer);
      shutdown.abort();
      await active;
    },
  };
}

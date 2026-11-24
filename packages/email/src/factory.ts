export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export function createEmailSender(load: () => Promise<{ apiKey: string; from: string } | null>) {
  const pending = new Set<Promise<void>>();
  const shutdown = new AbortController();
  let closing: Promise<void> | undefined;

  async function send(message: EmailMessage) {
    // Read the active settings for each delivery so key rotations take effect immediately.
    const settings = await load();
    if (!settings || shutdown.signal.aborted) return;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: settings.from, ...message }),
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(10_000)]),
    });
    if (!response.ok) throw new Error(`Auth mail delivery failed (${response.status}).`);
  }

  async function drain() {
    if (!pending.size) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all(pending),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            shutdown.abort();
            console.error("Timed out waiting for authentication email delivery.");
            resolve();
          }, 15_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    enqueue(message: EmailMessage) {
      if (closing) return;
      const task = send(message)
        .catch(() => console.error("Authentication email delivery failed."))
        .finally(() => pending.delete(task));
      pending.add(task);
    },
    close: () => (closing ??= drain()),
  };
}

import { afterEach, expect, it, vi } from "vitest";
import { createEmailSender } from "./factory";

const message = {
  to: "person@example.com",
  subject: "Sign in",
  text: "Test message",
  html: "<p>Test message</p>",
};
const settings = { apiKey: "test-key", from: "sender@example.com" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("accepts mail immediately and waits for active deliveries before closing", async () => {
  let finish!: (response: Response) => void;
  const request = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const fetch = vi.fn((_url: string, _init?: RequestInit) => request);
  vi.stubGlobal("fetch", fetch);
  const load = vi.fn(async () => settings);
  const sender = createEmailSender(load);
  sender.enqueue(message);
  const closed = vi.fn();
  const closing = sender.close().then(closed);
  sender.enqueue(message);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    from: settings.from,
    ...message,
  });
  expect(closed).not.toHaveBeenCalled();
  finish(new Response(null, { status: 202 }));
  await closing;
  expect(load).toHaveBeenCalledOnce();
});

it("bounds shutdown even if loading the settings stalls and skips a late delivery", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  let resume!: (value: typeof settings) => void;
  const delayed = new Promise<typeof settings>((resolve) => {
    resume = resolve;
  });
  const sender = createEmailSender(() => delayed);
  sender.enqueue(message);
  const closing = sender.close();
  await vi.advanceTimersByTimeAsync(15_000);
  await closing;
  resume(settings);
  await delayed;
  expect(fetch).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledOnce();
});

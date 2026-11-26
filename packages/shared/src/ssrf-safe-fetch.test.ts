import { describe, expect, it, vi } from "vitest";
import {
  SsrfBlockedError,
  assertSafeOutboundUrl,
  isPrivateOrReservedIp,
  ssrfSafeFetch,
} from "./ssrf-safe-fetch";

describe("ssrf-safe-fetch", () => {
  it("identifies private, loopback, metadata, and IPv4-mapped IPv6 addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.5.4",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:7f00:1",
    ]) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(true);
    }

    for (const ip of [
      "93.184.216.34",
      "1.1.1.1",
      "8.8.8.8",
      "2606:2800:220:1:248:1893:25c8:1946",
    ]) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(false);
    }
  });

  it("blocks disallowed schemes, credentials, localhost, and DNS resolving to private IPs", async () => {
    const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const privateLookup = async () => [{ address: "169.254.169.254", family: 4 }];

    await expect(
      assertSafeOutboundUrl("http://example.com", { lookup: publicLookup }),
    ).rejects.toThrow(SsrfBlockedError);
    await expect(
      assertSafeOutboundUrl("https://user:pass@example.com", { lookup: publicLookup }),
    ).rejects.toThrow(SsrfBlockedError);
    await expect(
      assertSafeOutboundUrl("https://localhost/hook", { lookup: publicLookup }),
    ).rejects.toThrow(SsrfBlockedError);
    await expect(
      assertSafeOutboundUrl("https://metadata.internal/latest", { lookup: privateLookup }),
    ).rejects.toThrow(SsrfBlockedError);

    const safe = await assertSafeOutboundUrl("https://hooks.example.com/events", {
      lookup: publicLookup,
    });
    expect(safe.href).toBe("https://hooks.example.com/events");
  });

  it("validates every redirect hop and blocks redirects to internal hosts", async () => {
    const lookup = vi.fn(async (hostname: string) => {
      if (hostname === "public.example.com") return [{ address: "93.184.216.34", family: 4 }];
      if (hostname === "final.example.com") return [{ address: "1.1.1.1", family: 4 }];
      return [{ address: "10.0.0.5", family: 4 }];
    });

    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("public.example.com/evil")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://internal.corp/secret" },
        });
      }
      if (url.includes("public.example.com/ok")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://final.example.com/done" },
        });
      }
      return new Response("ok", { status: 200 });
    });

    await expect(
      ssrfSafeFetch("https://public.example.com/evil", { lookup, fetchImpl }),
    ).rejects.toThrow(SsrfBlockedError);

    const response = await ssrfSafeFetch("https://public.example.com/ok", { lookup, fetchImpl });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });
});

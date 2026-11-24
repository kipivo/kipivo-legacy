import { expect, it, vi } from "vitest";
import { createApiKeyService } from "./api-keys";

it("rejects expired JWTs and JWTs issued for another Kipivo origin", async () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const ownerId = "owner";
  const id = "88472589-b574-4652-b4c5-fc28410a599e";
  const repository = {
    list: vi.fn(),
    insert: vi.fn(),
    revoke: vi.fn(),
    findActiveByDigest: vi.fn(async () => ({ id, ownerId, expiresAt: new Date("2026-02-01") })),
    isActive: vi.fn(async () => true),
  };
  const secret = "jwt-test-fixture-secret";
  const service = createApiKeyService(repository, { baseURL: "https://app.example", secret });
  const other = createApiKeyService(repository, { baseURL: "https://other.example", secret });

  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(now);
    const issued = await service.exchange(`ApiKey kp_${"A".repeat(43)}`);
    expect(issued?.expires_in).toBe(300);
    const authorization = `Bearer ${issued!.access_token}`;
    expect(await service.getActorId(authorization)).toBe(ownerId);
    expect(await other.getActorId(authorization)).toBeUndefined();
    vi.setSystemTime(now.getTime() + 300_000);
    expect(await service.getActorId(authorization)).toBeUndefined();
    expect(repository.isActive).toHaveBeenCalledExactlyOnceWith(ownerId, id);
  } finally {
    vi.useRealTimers();
  }
});

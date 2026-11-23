import { createHmac, timingSafeEqual } from "node:crypto";
import { APIError } from "better-auth/api";

const maxPayloadSize = 64 * 1024;

export async function readHmacSha256Payload(
  body: ReadableStream<Uint8Array> | null,
  signature: string,
  secret: string,
) {
  if (!body || !/^[a-f0-9]{64}$/.test(signature)) throw new APIError("UNAUTHORIZED");

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  const hmac = createHmac("sha256", secret);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxPayloadSize) {
        // The request may be cloned, so cancellation need not wait for the other branch.
        void reader.cancel().catch(() => undefined);
        throw new APIError("PAYLOAD_TOO_LARGE");
      }
      chunks.push(value);
      hmac.update(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (!timingSafeEqual(hmac.digest(), Buffer.from(signature, "hex")))
    throw new APIError("UNAUTHORIZED");
  return Buffer.concat(chunks, size);
}

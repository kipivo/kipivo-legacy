import { AwsClient } from "aws4fetch";
import { type ObjectStorageOptions, validateStorageOptions } from "./env";

const requestTimeoutMs = 30_000;
const defaultSignedLifetime = 300;
const maxSignedLifetime = 604_800;

type ObjectMethod = "GET" | "HEAD" | "PUT" | "DELETE";
type RequestOptions = { signal?: AbortSignal };
type WriteOptions = RequestOptions & { contentType?: string };
type PresignOptions = { expiresIn?: number };

export interface ObjectMetadata {
  size: number | null;
  contentType: string | null;
  etag: string | null;
  lastModified: string | null;
}

export interface SignedObjectRequest<Method extends "GET" | "PUT"> {
  method: Method;
  url: string;
  headers: Record<string, string>;
}

export class ObjectStorageError extends Error {
  constructor(
    readonly method: ObjectMethod,
    readonly status: number,
    readonly code?: string,
  ) {
    super(`[S3] ${method} returned HTTP ${status}${code ? ` (${code})` : ""}.`);
    this.name = "ObjectStorageError";
  }
}

function objectPath(key: string) {
  const segments = key.split("/");
  if (
    /[:\\?#\p{Cc}]/u.test(key) ||
    segments.some((segment) => !segment.trim() || segment === "." || segment === "..")
  ) {
    throw new Error("S3 object key must be a non-empty relative path without dot segments.");
  }
  return `kipivo/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function objectMetadata(headers: Headers): ObjectMetadata {
  const length = headers.get("content-length");
  const size = length !== null && /^\d+$/.test(length) ? Number(length) : NaN;
  return {
    size: Number.isSafeInteger(size) ? size : null,
    contentType: headers.get("content-type"),
    etag: headers.get("etag"),
    lastModified: headers.get("last-modified"),
  };
}

function objectHeaders(contentType?: string): Record<string, string> {
  return contentType === undefined ? {} : { "content-type": contentType };
}

export function createObjectStorage(options: ObjectStorageOptions) {
  const { bucket, region, accessKeyId, secretAccessKey } = options;
  const url = validateStorageOptions(options);
  const client = new AwsClient({ service: "s3", region, accessKeyId, secretAccessKey });
  const shutdown = new AbortController();
  const baseUrl = `${url.href.replace(/\/$/, "")}/${bucket}`;

  async function request(
    method: ObjectMethod,
    key: string,
    options: WriteOptions & { body?: Uint8Array<ArrayBuffer> } = {},
  ): Promise<Response | null> {
    const signals = [shutdown.signal, AbortSignal.timeout(requestTimeoutMs)];
    if (options.signal) signals.push(options.signal);
    const signal = AbortSignal.any(signals);
    signal.throwIfAborted();
    const signed = await client.sign(`${baseUrl}/${objectPath(key)}`, {
      method,
      body: options.body,
      headers: objectHeaders(options.contentType),
    });
    const response = await fetch(signed, { signal, redirect: "manual" });
    const accepted =
      method === "DELETE" ? response.status === 200 || response.status === 204 : response.ok;
    if (accepted && method === "GET") return response;
    if (method === "GET" && response.status === 404) {
      const xml = await response.text();
      if (/<Code>\s*NoSuchBucket\s*<\/Code>/.test(xml)) {
        throw new ObjectStorageError(method, response.status, "NoSuchBucket");
      }
      return null;
    }

    await response.body?.cancel().catch(() => {});
    if (accepted) return response;
    if (method === "HEAD" && response.status === 404) return null;

    throw new ObjectStorageError(method, response.status);
  }

  async function presign<Method extends "GET" | "PUT">(
    method: Method,
    key: string,
    expiresIn = defaultSignedLifetime,
    contentType?: string,
  ): Promise<SignedObjectRequest<Method>> {
    shutdown.signal.throwIfAborted();
    if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > maxSignedLifetime) {
      throw new RangeError(
        `S3 signed URL lifetime must be between 1 and ${maxSignedLifetime} seconds.`,
      );
    }
    const objectUrl = new URL(`${baseUrl}/${objectPath(key)}`);
    objectUrl.searchParams.set("X-Amz-Expires", String(expiresIn));
    const headers = objectHeaders(contentType);
    const signed = await client.sign(objectUrl, {
      method,
      headers,
      aws: { signQuery: true, allHeaders: true },
    });
    shutdown.signal.throwIfAborted();
    return { method, url: signed.url, headers };
  }

  return {
    async read(key: string, options?: RequestOptions): Promise<Uint8Array | null> {
      const response = await request("GET", key, options);
      return response ? new Uint8Array(await response.arrayBuffer()) : null;
    },
    async readStream(key: string, options?: RequestOptions) {
      const response = await request("GET", key, options);
      if (!response) return null;
      const body =
        response.body ??
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.close();
          },
        });
      return { body, metadata: objectMetadata(response.headers) };
    },
    async stat(key: string, options?: RequestOptions): Promise<ObjectMetadata | null> {
      const response = await request("HEAD", key, options);
      return response ? objectMetadata(response.headers) : null;
    },
    async write(key: string, data: Uint8Array, options?: WriteOptions): Promise<void> {
      const body =
        data.buffer instanceof ArrayBuffer
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
      await request("PUT", key, { ...options, body });
    },
    async delete(key: string, options?: RequestOptions): Promise<void> {
      await request("DELETE", key, options);
    },
    presignRead(key: string, { expiresIn }: PresignOptions = {}) {
      return presign("GET", key, expiresIn);
    },
    presignWrite(
      key: string,
      { expiresIn, contentType }: PresignOptions & { contentType?: string } = {},
    ) {
      return presign("PUT", key, expiresIn, contentType);
    },
    async dispose(): Promise<void> {
      shutdown.abort();
    },
  };
}

export type ObjectStorage = ReturnType<typeof createObjectStorage>;

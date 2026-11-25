import { fileId, fileName, maxFileBytes } from "@kipivo/account/files";
import { SessionReadError } from "@kipivo/auth/session";
import { FileQuotaExceededError, FileStorageError, type FileSpace } from "@kipivo/core/files";
import type { LoggerEnv } from "@kipivo/logger/hono";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { forwardAuthHeaders, isTrustedOrigin } from "../http/auth";
import { createSessionLimit } from "../http/session-limit";
import type { AppServices } from "../runtime/services";

const binary = "application/octet-stream";
const unavailable = { error: "File storage is unavailable." };
const tooLarge = { error: "Each file must be 25 MiB or smaller." };

function mediaType(header: string | null) {
  return header?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function attachment(name: string) {
  const ascii = name.replace(/[^a-zA-Z0-9_. -]/g, "_");
  const utf8 = encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

type FileEnv = LoggerEnv & {
  Variables: {
    fileOwner: string;
    files: FileSpace;
    uploadName: string;
  };
};

async function withStorageError(
  context: Context<FileEnv>,
  action: () => Promise<Response>,
): Promise<Response> {
  try {
    return await action();
  } catch (cause) {
    if (cause instanceof FileQuotaExceededError) {
      return context.json({ code: "FILE_QUOTA_EXCEEDED", error: cause.message }, 409);
    }
    if (cause instanceof FileStorageError) {
      context.var.log.error(cause);
      return context.json(unavailable, 503);
    }
    throw cause;
  }
}

export function createFileContentRoutes({
  authentication,
  procedures,
  rateLimit,
  trustProxy,
}: AppServices) {
  const routes = new Hono<FileEnv>();
  const files = procedures?.files;
  const limitFiles = createSessionLimit(trustProxy, { bucket: "files", store: rateLimit });

  const authorize = createMiddleware<FileEnv>(async (context, next) => {
    const { method, raw } = context.req;
    context.header("Cache-Control", "no-store");
    if (!authentication || !files) return context.json(unavailable, 503);
    const outgoing = new Headers();
    let owner: string | undefined;
    try {
      await limitFiles(raw, outgoing);
      owner = await authentication.identify(raw.headers, outgoing).getActorId();
    } catch (cause) {
      if (!(cause instanceof SessionReadError)) throw cause;
      if (cause.status === 429) {
        forwardAuthHeaders(outgoing, context);
        return context.json({ error: "Too many requests." }, 429);
      }
      if (cause.status !== 401 && cause.status !== 403) throw cause;
    } finally {
      forwardAuthHeaders(outgoing, context);
    }
    if (!owner) return context.json({ error: "Sign in to continue." }, 401);
    if (method === "POST" && !isTrustedOrigin(authentication.trustedOrigins, raw.headers)) {
      return context.json({ error: "A trusted request Origin is required." }, 403);
    }
    context.set("fileOwner", owner);
    context.set("files", files);
    await next();
  });

  const validateUpload = createMiddleware<FileEnv>(async (context, next) => {
    if (mediaType(context.req.raw.headers.get("content-type")) !== binary) {
      return context.json({ error: "Send the file as application/octet-stream." }, 415);
    }
    const name = fileName.safeParse(context.req.query("name"));
    if (!name.success) return context.json({ error: "Enter a valid file name." }, 400);
    context.set("uploadName", name.data);
    await next();
  });

  routes.post(
    "/",
    authorize,
    validateUpload,
    bodyLimit({ maxSize: maxFileBytes, onError: (context) => context.json(tooLarge, 413) }),
    (context) =>
      withStorageError(context, async () => {
        const { files, fileOwner, uploadName } = context.var;
        const request = context.req.raw;
        const data = new Uint8Array(await request.arrayBuffer());
        if (data.byteLength > maxFileBytes) return context.json(tooLarge, 413);
        const created = await files.upload(fileOwner, uploadName, data, request.signal);
        return context.json(created, 201, {
          Location: `/api/v1/files/${created.id}/content`,
        });
      }),
  );

  routes.get(
    "/:id/content",
    (context, next) =>
      context.req.method === "HEAD" ? context.body(null, 405, { Allow: "GET" }) : next(),
    authorize,
    (context) =>
      withStorageError(context, async () => {
        const { files, fileOwner } = context.var;
        const id = fileId.safeParse(context.req.param("id"));
        if (!id.success) return context.json({ error: "File not found." }, 404);
        const file = await files.download(fileOwner, id.data, context.req.raw.signal);
        if (!file) return context.json({ error: "File not found." }, 404);
        return context.newResponse(file.body, 200, {
          "Content-Type": binary,
          "Content-Length": String(file.size),
          "Content-Disposition": attachment(file.name),
        });
      }),
  );

  return routes;
}

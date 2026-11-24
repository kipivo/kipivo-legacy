import { fileId } from "@kipivo/account/files";
import { mcpScopes } from "@kipivo/auth/oauth-scopes";
import { SessionReadError } from "@kipivo/auth/session";
import type { LoggerEnv } from "@kipivo/logger/hono";
import { Hono } from "hono";
import { createSessionLimit } from "../http/session-limit";
import type { AppServices } from "../runtime/services";

const supportedProtocolVersion = "2025-03-26";
const maxTextReadBytes = 256 * 1024;
const stages = new Set(["todo", "active", "done"] as const);
const readBoard = [mcpScopes.boardRead];
const writeBoard = [mcpScopes.boardRead, mcpScopes.boardWrite];
const readFiles = [mcpScopes.filesRead];
const toolScopes = new Map<string, readonly string[]>([
  ["board_get", readBoard],
  ["board_add_task", writeBoard],
  ["board_update_task", writeBoard],
  ["board_remove_task", writeBoard],
  ["files_list", readFiles],
  ["files_read_text", readFiles],
]);
const resourceScopes = new Map<string, readonly string[]>([
  ["kipivo://board", readBoard],
  ["kipivo://files", readFiles],
]);

type TaskStage = "todo" | "active" | "done";

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonRpcRequest(value: unknown): JsonRpcRequest | null {
  if (!isRecord(value)) return null;
  if (value.jsonrpc !== "2.0") return null;
  if (typeof value.method !== "string" || value.method.length === 0) return null;
  const id = value.id;
  if (id !== undefined && id !== null && typeof id !== "string" && typeof id !== "number") {
    return null;
  }
  const params = value.params;
  if (params !== undefined && !isRecord(params)) return null;
  return {
    jsonrpc: "2.0",
    ...(id !== undefined ? { id } : {}),
    method: value.method,
    ...(params !== undefined ? { params } : {}),
  };
}

function parseStage(value: unknown): TaskStage | null {
  return typeof value === "string" && stages.has(value as TaskStage) ? (value as TaskStage) : null;
}

function parseAddTaskInput(
  value: unknown,
): { title: string; note?: string; stage?: TaskStage } | null {
  if (!isRecord(value) || typeof value.title !== "string") return null;
  const title = value.title.trim();
  if (!title || title.length > 140 || title.includes("\u0000")) return null;
  let note: string | undefined;
  if (value.note !== undefined) {
    if (
      typeof value.note !== "string" ||
      value.note.length > 2000 ||
      value.note.includes("\u0000")
    ) {
      return null;
    }
    note = value.note;
  }
  let stage: TaskStage | undefined;
  if (value.stage !== undefined) {
    const parsed = parseStage(value.stage);
    if (!parsed) return null;
    stage = parsed;
  }
  return { title, ...(note !== undefined ? { note } : {}), ...(stage ? { stage } : {}) };
}

function parseUpdateTaskInput(
  value: unknown,
): { id: string; title?: string; note?: string; stage?: TaskStage } | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || value.id.length > 128) {
    return null;
  }
  let title: string | undefined;
  if (value.title !== undefined) {
    if (typeof value.title !== "string") return null;
    const trimmed = value.title.trim();
    if (!trimmed || trimmed.length > 140 || trimmed.includes("\u0000")) return null;
    title = trimmed;
  }
  let note: string | undefined;
  if (value.note !== undefined) {
    if (
      typeof value.note !== "string" ||
      value.note.length > 2000 ||
      value.note.includes("\u0000")
    ) {
      return null;
    }
    note = value.note;
  }
  let stage: TaskStage | undefined;
  if (value.stage !== undefined) {
    const parsed = parseStage(value.stage);
    if (!parsed) return null;
    stage = parsed;
  }
  return {
    id: value.id,
    ...(title !== undefined ? { title } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(stage ? { stage } : {}),
  };
}

function parseRemoveTaskInput(value: unknown): { id: string } | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || value.id.length > 128) {
    return null;
  }
  return { id: value.id };
}

function parseReadFileInput(value: unknown): { id: string } | null {
  if (!isRecord(value)) return null;
  const parsed = fileId.safeParse(value.id);
  return parsed.success ? { id: parsed.data } : null;
}

function rpcResult(id: string | number | null, result: unknown) {
  return { jsonrpc: "2.0" as const, id, result };
}

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: "2.0" as const, id, error: { code, message } };
}

function toolText(value: unknown, isError = false) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

async function readStreamText(stream: ReadableStream<Uint8Array>, maxBytes: number) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

export function createMcpRoutes({
  authentication,
  procedures,
  rateLimit,
  trustProxy,
}: AppServices) {
  const routes = new Hono<LoggerEnv>();
  const limitMcp = createSessionLimit(trustProxy, { bucket: "mcp", store: rateLimit });

  routes.get("/", (context) => {
    context.header("Allow", "POST");
    return context.text("Method Not Allowed", 405);
  });

  routes.post("/", async (context) => {
    context.header("Cache-Control", "no-store");
    if (!authentication?.verifyOAuthRequest || !procedures?.board) {
      return context.json({ error: "MCP server is unavailable." }, 503);
    }

    const outgoing = new Headers();
    try {
      await limitMcp(context.req.raw, outgoing);
    } catch (error) {
      if (error instanceof SessionReadError && error.status === 429) {
        const retryAfter = outgoing.get("retry-after");
        if (retryAfter) context.header("Retry-After", retryAfter);
        return context.json({ error: "Too many requests." }, 429);
      }
      throw error;
    }

    const verified = await authentication.verifyOAuthRequest(context.req.raw);
    if (!verified.ok) {
      context.header("WWW-Authenticate", verified.wwwAuthenticate);
      return context.json(
        { error: verified.status === 403 ? "Forbidden" : "Unauthorized" },
        verified.status,
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await context.req.json();
    } catch {
      return context.json(rpcError(null, -32700, "Parse error"), 400);
    }

    const parsed = parseJsonRpcRequest(rawBody);
    if (!parsed) {
      return context.json(rpcError(null, -32600, "Invalid Request"), 400);
    }

    const { id = null, method, params = {} } = parsed;
    const isNotification = parsed.id === undefined;
    if (isNotification && method.startsWith("notifications/")) {
      return context.body(null, 202);
    }

    const userId = verified.userId;
    const board = procedures.board;
    const files = procedures.files;
    const granted = new Set(verified.scopes);
    const canAccess = (required: readonly string[] | undefined) =>
      required?.every((scope) => granted.has(scope));
    const missingScopes = (required: readonly string[] = []) =>
      required.filter((scope) => !granted.has(scope));
    const required =
      method === "tools/call" && typeof params.name === "string"
        ? toolScopes.get(params.name)
        : method === "resources/read" && typeof params.uri === "string"
          ? resourceScopes.get(params.uri)
          : undefined;
    const missing = missingScopes(required);
    if (missing.length) {
      context.header(
        "WWW-Authenticate",
        `Bearer error="insufficient_scope", scope="${missing.join(" ")}"`,
      );
      return context.json(rpcError(id, -32000, `insufficient_scope: ${missing.join(" ")}`), 403);
    }

    switch (method) {
      case "initialize": {
        const requestedVersion =
          typeof params.protocolVersion === "string"
            ? params.protocolVersion
            : supportedProtocolVersion;
        return context.json(
          rpcResult(id, {
            protocolVersion:
              requestedVersion === "2024-11-05" || requestedVersion === supportedProtocolVersion
                ? requestedVersion
                : supportedProtocolVersion,
            capabilities: {
              tools: {},
              resources: {},
            },
            serverInfo: {
              name: "kipivo",
              version: "0.1.0",
            },
          }),
        );
      }

      case "ping":
        return context.json(rpcResult(id, {}));

      case "tools/list": {
        const tools: Array<{
          name: string;
          description: string;
          inputSchema: Record<string, unknown>;
        }> = [
          {
            name: "board_get",
            description: "Read the authenticated user's personal task board.",
            inputSchema: { type: "object", properties: {}, additionalProperties: false },
          },
          {
            name: "board_add_task",
            description: "Add a new task to the user's personal task board.",
            inputSchema: {
              type: "object",
              properties: {
                title: { type: "string", description: "Task title (1-140 characters)." },
                note: { type: "string", description: "Optional task note." },
                stage: { type: "string", enum: ["todo", "active", "done"] },
              },
              required: ["title"],
              additionalProperties: false,
            },
          },
          {
            name: "board_update_task",
            description: "Update a task's title, note, or stage on the personal board.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID." },
                title: { type: "string" },
                note: { type: "string" },
                stage: { type: "string", enum: ["todo", "active", "done"] },
              },
              required: ["id"],
              additionalProperties: false,
            },
          },
          {
            name: "board_remove_task",
            description: "Remove a task by ID from the personal board.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID to remove." },
              },
              required: ["id"],
              additionalProperties: false,
            },
          },
        ];

        if (files) {
          tools.push(
            {
              name: "files_list",
              description: "List uploaded files in the user's personal file space.",
              inputSchema: { type: "object", properties: {}, additionalProperties: false },
            },
            {
              name: "files_read_text",
              description: "Read a UTF-8 text file (up to 256 KiB) from the personal file space.",
              inputSchema: {
                type: "object",
                properties: {
                  id: { type: "string", description: "File UUID." },
                },
                required: ["id"],
                additionalProperties: false,
              },
            },
          );
        }

        return context.json(
          rpcResult(id, { tools: tools.filter(({ name }) => canAccess(toolScopes.get(name))) }),
        );
      }

      case "tools/call": {
        const name = typeof params.name === "string" ? params.name : "";
        const args =
          params.arguments && typeof params.arguments === "object" ? params.arguments : {};

        if (name === "board_get") {
          const current = await board.get(userId, userId);
          if (current.status !== "ok") {
            return context.json(rpcResult(id, toolText("Forbidden", true)));
          }
          return context.json(rpcResult(id, toolText(current.value)));
        }

        if (name === "board_add_task") {
          const input = parseAddTaskInput(args);
          if (!input) {
            return context.json(rpcResult(id, toolText("Invalid task input.", true)));
          }
          const current = await board.get(userId, userId);
          if (current.status !== "ok") {
            return context.json(rpcResult(id, toolText("Forbidden", true)));
          }
          const nextTask = {
            id: crypto.randomUUID(),
            title: input.title,
            note: input.note ?? "",
            stage: input.stage ?? ("todo" as const),
          };
          const saved = await board.save(userId, userId, {
            revision: current.value.revision,
            tasks: [...current.value.tasks, nextTask],
          });
          if (saved.status !== "ok") {
            return context.json(
              rpcResult(id, toolText("Board revision conflict; retry the operation.", true)),
            );
          }
          return context.json(rpcResult(id, toolText({ task: nextTask, board: saved.value })));
        }

        if (name === "board_update_task") {
          const input = parseUpdateTaskInput(args);
          if (!input) {
            return context.json(rpcResult(id, toolText("Invalid task update input.", true)));
          }
          const current = await board.get(userId, userId);
          if (current.status !== "ok") {
            return context.json(rpcResult(id, toolText("Forbidden", true)));
          }
          const exists = current.value.tasks.some((item) => item.id === input.id);
          if (!exists) {
            return context.json(rpcResult(id, toolText("Task not found.", true)));
          }
          const tasks = current.value.tasks.map((item) =>
            item.id === input.id
              ? {
                  ...item,
                  ...(input.title !== undefined ? { title: input.title } : {}),
                  ...(input.note !== undefined ? { note: input.note } : {}),
                  ...(input.stage !== undefined ? { stage: input.stage } : {}),
                }
              : item,
          );
          const saved = await board.save(userId, userId, {
            revision: current.value.revision,
            tasks,
          });
          if (saved.status !== "ok") {
            return context.json(
              rpcResult(id, toolText("Board revision conflict; retry the operation.", true)),
            );
          }
          return context.json(rpcResult(id, toolText(saved.value)));
        }

        if (name === "board_remove_task") {
          const input = parseRemoveTaskInput(args);
          if (!input) {
            return context.json(rpcResult(id, toolText("Invalid task ID.", true)));
          }
          const current = await board.get(userId, userId);
          if (current.status !== "ok") {
            return context.json(rpcResult(id, toolText("Forbidden", true)));
          }
          const tasks = current.value.tasks.filter((item) => item.id !== input.id);
          if (tasks.length === current.value.tasks.length) {
            return context.json(rpcResult(id, toolText("Task not found.", true)));
          }
          const saved = await board.save(userId, userId, {
            revision: current.value.revision,
            tasks,
          });
          if (saved.status !== "ok") {
            return context.json(
              rpcResult(id, toolText("Board revision conflict; retry the operation.", true)),
            );
          }
          return context.json(rpcResult(id, toolText(saved.value)));
        }

        if (name === "files_list") {
          if (!files) {
            return context.json(rpcResult(id, toolText("File storage is not configured.", true)));
          }
          const list = await files.list(userId);
          return context.json(rpcResult(id, toolText(list)));
        }

        if (name === "files_read_text") {
          if (!files) {
            return context.json(rpcResult(id, toolText("File storage is not configured.", true)));
          }
          const input = parseReadFileInput(args);
          if (!input) {
            return context.json(rpcResult(id, toolText("Invalid file ID.", true)));
          }
          const file = await files.download(userId, input.id, context.req.raw.signal);
          if (!file) {
            return context.json(rpcResult(id, toolText("File not found.", true)));
          }
          if (file.size > maxTextReadBytes) {
            await file.body.cancel();
            return context.json(
              rpcResult(id, toolText("File exceeds the 256 KiB text read limit.", true)),
            );
          }
          const content = await readStreamText(file.body, maxTextReadBytes);
          if (content === null) {
            return context.json(
              rpcResult(id, toolText("File exceeds the 256 KiB text read limit.", true)),
            );
          }
          return context.json(rpcResult(id, toolText({ id: input.id, name: file.name, content })));
        }

        return context.json(rpcError(id, -32601, `Unknown tool: ${name}`));
      }

      case "resources/list": {
        const resources = [
          {
            uri: "kipivo://board",
            name: "Personal task board",
            mimeType: "application/json",
            description: "The authenticated user's personal task board.",
          },
          ...(files
            ? [
                {
                  uri: "kipivo://files",
                  name: "Personal file space",
                  mimeType: "application/json",
                  description: "List of uploaded files in the user's personal file space.",
                },
              ]
            : []),
        ];
        return context.json(
          rpcResult(id, {
            resources: resources.filter(({ uri }) => canAccess(resourceScopes.get(uri))),
          }),
        );
      }

      case "resources/read": {
        const uri = typeof params.uri === "string" ? params.uri : "";
        if (uri === "kipivo://board") {
          const current = await board.get(userId, userId);
          if (current.status !== "ok") {
            return context.json(rpcError(id, -32000, "Forbidden"));
          }
          return context.json(
            rpcResult(id, {
              contents: [
                {
                  uri,
                  mimeType: "application/json",
                  text: JSON.stringify(current.value, null, 2),
                },
              ],
            }),
          );
        }
        if (uri === "kipivo://files" && files) {
          const list = await files.list(userId);
          return context.json(
            rpcResult(id, {
              contents: [
                {
                  uri,
                  mimeType: "application/json",
                  text: JSON.stringify(list, null, 2),
                },
              ],
            }),
          );
        }
        return context.json(rpcError(id, -32602, `Unknown resource URI: ${uri}`));
      }

      default:
        return context.json(rpcError(id, -32601, `Method not found: ${method}`));
    }
  });

  return routes;
}

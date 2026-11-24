import { configureLogger } from "@kipivo/logger";
import type { ProcedureServices } from "@kipivo/orpc";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { Authentication } from "../runtime/services";

const origin = "https://app.example";
const userId = "mcp-user-1";
const fileUuid = "11111111-1111-4111-8111-111111111111";
const bigFileUuid = "22222222-2222-4222-8222-222222222222";

function mcpRequest(body: unknown, token?: string) {
  return new Request(new URL("/mcp", origin), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function createBoardStub() {
  let revision = 1;
  let tasks: Array<{ id: string; title: string; note: string; stage: "todo" | "active" | "done" }> =
    [];

  return {
    get: vi.fn(async () => ({
      status: "ok" as const,
      value: { revision, tasks: [...tasks] },
    })),
    save: vi.fn(
      async (
        _actorId: string,
        _ownerId: string,
        input: {
          revision: number;
          tasks: Array<{
            id: string;
            title: string;
            note: string;
            stage: "todo" | "active" | "done";
          }>;
        },
      ) => {
        if (input.revision !== revision) {
          return { status: "conflict" as const };
        }
        revision += 1;
        tasks = input.tasks;
        return {
          status: "ok" as const,
          value: { revision, tasks: [...tasks] },
        };
      },
    ),
  };
}

function createFilesStub() {
  return {
    list: vi.fn(async () => [
      {
        id: fileUuid,
        name: "notes.md",
        size: 13,
        createdAt: "2026-11-24T00:00:00.000Z",
      },
    ]),
    download: vi.fn(async (_ownerId: string, id: string) => {
      if (id === fileUuid) {
        return {
          name: "notes.md",
          size: 13,
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("Hello Kipivo!"));
              controller.close();
            },
          }),
        };
      }
      if (id === bigFileUuid) {
        return {
          name: "huge.txt",
          size: 300 * 1024,
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(300 * 1024));
              controller.close();
            },
          }),
        };
      }
      return null;
    }),
  };
}

function createMcpApp(options?: {
  withAuth?: boolean;
  withFiles?: boolean;
  scopes?: readonly string[];
  verifyOAuthRequest?: Authentication["verifyOAuthRequest"];
}) {
  const board = createBoardStub();
  const files = options?.withFiles === false ? undefined : createFilesStub();
  const verifyOAuthRequest: Authentication["verifyOAuthRequest"] =
    options?.verifyOAuthRequest ??
    (async (request) => {
      const auth = request.headers.get("authorization");
      if (auth === "Bearer valid-token") {
        const scopes = options?.scopes ?? ["openid", "board:read", "board:write", "files:read"];
        return { ok: true, userId, scopes: [...scopes] };
      }
      return {
        ok: false,
        status: 401,
        wwwAuthenticate: `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      };
    });

  const authentication: Authentication | undefined =
    options?.withAuth === false
      ? undefined
      : {
          handle: vi.fn(async () => new Response(null, { status: 404 })),
          identify: vi.fn(() => ({
            readSession: async () => null,
            getActorId: async () => undefined,
          })),
          verifyOAuthRequest,
          trustedOrigins: [origin],
          cookiePrefix: "kipivo",
        };

  const procedures = {
    board,
    ...(files ? { files } : {}),
  } as unknown as ProcedureServices;

  return {
    app: createApp({ authentication, procedures }),
    board,
    files,
  };
}

describe("MCP server routes (/mcp)", () => {
  beforeAll(async () => {
    await configureLogger("api");
  });

  it("rejects GET /mcp with 405 Method Not Allowed", async () => {
    const { app } = createMcpApp();
    const response = await app.fetch(new Request(new URL("/mcp", origin), { method: "GET" }));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  it("returns 503 when OAuth verifier is not configured", async () => {
    const { app } = createMcpApp({ withAuth: false });
    const response = await app.fetch(
      mcpRequest({ jsonrpc: "2.0", id: 1, method: "ping" }, "valid-token"),
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns 401 with RFC 9728 WWW-Authenticate when Bearer token is missing or invalid", async () => {
    const { app } = createMcpApp();
    const response = await app.fetch(mcpRequest({ jsonrpc: "2.0", id: 1, method: "ping" }));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns JSON-RPC parse and invalid request errors", async () => {
    const { app } = createMcpApp();
    const parseErr = await app.fetch(mcpRequest("{not-json", "valid-token"));
    expect(parseErr.status).toBe(400);
    expect(await parseErr.json()).toMatchObject({ error: { code: -32700 } });

    const invalidErr = await app.fetch(
      mcpRequest({ jsonrpc: "1.0", method: "ping" }, "valid-token"),
    );
    expect(invalidErr.status).toBe(400);
    expect(await invalidErr.json()).toMatchObject({ error: { code: -32600 } });
  });

  it("handles initialize, notifications/initialized, and ping", async () => {
    const { app } = createMcpApp();
    const init = await app.fetch(
      mcpRequest(
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
        "valid-token",
      ),
    );
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "kipivo" },
      },
    });

    const notified = await app.fetch(
      mcpRequest({ jsonrpc: "2.0", method: "notifications/initialized" }, "valid-token"),
    );
    expect(notified.status).toBe(202);

    const pong = await app.fetch(
      mcpRequest({ jsonrpc: "2.0", id: "p-1", method: "ping" }, "valid-token"),
    );
    expect(pong.status).toBe(200);
    expect(await pong.json()).toEqual({ jsonrpc: "2.0", id: "p-1", result: {} });
  });

  it.each([
    { scopes: ["openid"], tools: [], resources: [] },
    { scopes: ["board:read"], tools: ["board_get"], resources: ["kipivo://board"] },
    { scopes: ["board:write"], tools: [], resources: [] },
    {
      scopes: ["board:read", "board:write"],
      tools: ["board_get", "board_add_task", "board_update_task", "board_remove_task"],
      resources: ["kipivo://board"],
    },
    {
      scopes: ["files:read"],
      tools: ["files_list", "files_read_text"],
      resources: ["kipivo://files"],
    },
  ])("advertises only operations granted to $scopes", async ({ scopes, tools, resources }) => {
    const { app } = createMcpApp({ scopes });
    const call = (method: string) =>
      app.fetch(mcpRequest({ jsonrpc: "2.0", id: 1, method }, "valid-token"));
    const toolList = (await (await call("tools/list")).json()) as {
      result: { tools: { name: string }[] };
    };
    const resourceList = (await (await call("resources/list")).json()) as {
      result: { resources: { uri: string }[] };
    };
    expect(toolList.result.tools.map(({ name }) => name)).toEqual(tools);
    expect(resourceList.result.resources.map(({ uri }) => uri)).toEqual(resources);
  });

  it.each([
    { method: "tools/call", params: { name: "board_get" }, scope: "board:read" },
    { method: "tools/call", params: { name: "board_add_task" }, scope: "board:read board:write" },
    {
      method: "tools/call",
      params: { name: "board_update_task" },
      scope: "board:read board:write",
    },
    {
      method: "tools/call",
      params: { name: "board_remove_task" },
      scope: "board:read board:write",
    },
    { method: "tools/call", params: { name: "files_list" }, scope: "files:read" },
    { method: "tools/call", params: { name: "files_read_text" }, scope: "files:read" },
    { method: "resources/read", params: { uri: "kipivo://board" }, scope: "board:read" },
    { method: "resources/read", params: { uri: "kipivo://files" }, scope: "files:read" },
  ])("rejects direct legacy calls to $params", async ({ method, params, scope }) => {
    const { app, board, files } = createMcpApp({ scopes: ["openid", "profile"] });
    const response = await app.fetch(
      mcpRequest({ jsonrpc: "2.0", id: 1, method, params }, "valid-token"),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer error="insufficient_scope", scope="${scope}"`,
    );
    expect(await response.json()).toMatchObject({
      error: { message: `insufficient_scope: ${scope}` },
    });
    expect(board.get).not.toHaveBeenCalled();
    expect(files?.list).not.toHaveBeenCalled();
    expect(files?.download).not.toHaveBeenCalled();
  });

  it("lists and invokes board tools end-to-end", async () => {
    const { app } = createMcpApp();

    const list = await app.fetch(
      mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "valid-token"),
    );
    const listBody = (await list.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listBody.result.tools.map((tool) => tool.name)).toEqual([
      "board_get",
      "board_add_task",
      "board_update_task",
      "board_remove_task",
      "files_list",
      "files_read_text",
    ]);

    const added = await app.fetch(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "board_add_task",
            arguments: { title: "Ship MCP", note: "Stateless HTTP", stage: "active" },
          },
        },
        "valid-token",
      ),
    );
    const addedPayload = (await added.json()) as {
      result: { content: Array<{ text: string }> };
    };
    const parsedAdded = JSON.parse(addedPayload.result.content[0]!.text) as {
      task: { id: string; title: string; stage: string };
      board: { revision: number; tasks: Array<{ id: string }> };
    };
    expect(parsedAdded.task.title).toBe("Ship MCP");
    expect(parsedAdded.board.revision).toBe(2);

    const updated = await app.fetch(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "board_update_task",
            arguments: { id: parsedAdded.task.id, stage: "done" },
          },
        },
        "valid-token",
      ),
    );
    const updatedPayload = (await updated.json()) as {
      result: { content: Array<{ text: string }> };
    };
    expect(JSON.parse(updatedPayload.result.content[0]!.text).tasks[0].stage).toBe("done");

    const removed = await app.fetch(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "board_remove_task",
            arguments: { id: parsedAdded.task.id },
          },
        },
        "valid-token",
      ),
    );
    const removedPayload = (await removed.json()) as {
      result: { content: Array<{ text: string }> };
    };
    expect(JSON.parse(removedPayload.result.content[0]!.text).tasks).toEqual([]);
  });

  it("lists and reads text files and rejects files larger than 256 KiB", async () => {
    const { app } = createMcpApp({ scopes: ["files:read"] });

    const list = await app.fetch(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "files_list", arguments: {} },
        },
        "valid-token",
      ),
    );
    const listBody = (await list.json()) as { result: { content: Array<{ text: string }> } };
    expect(JSON.parse(listBody.result.content[0]!.text)).toHaveLength(1);

    const read = await app.fetch(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "files_read_text", arguments: { id: fileUuid } },
        },
        "valid-token",
      ),
    );
    const readBody = (await read.json()) as { result: { content: Array<{ text: string }> } };
    expect(JSON.parse(readBody.result.content[0]!.text)).toEqual({
      id: fileUuid,
      name: "notes.md",
      content: "Hello Kipivo!",
    });

    const tooBig = await app.fetch(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "files_read_text", arguments: { id: bigFileUuid } },
        },
        "valid-token",
      ),
    );
    const tooBigBody = (await tooBig.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(tooBigBody.result.isError).toBe(true);
    expect(tooBigBody.result.content[0]!.text).toContain("256 KiB");
  });

  it("lists and reads MCP resources and rejects unknown URIs", async () => {
    const { app } = createMcpApp();

    const list = await app.fetch(
      mcpRequest({ jsonrpc: "2.0", id: 1, method: "resources/list" }, "valid-token"),
    );
    const listBody = (await list.json()) as { result: { resources: Array<{ uri: string }> } };
    expect(listBody.result.resources.map((resource) => resource.uri)).toEqual([
      "kipivo://board",
      "kipivo://files",
    ]);

    const boardRes = await app.fetch(
      mcpRequest(
        { jsonrpc: "2.0", id: 2, method: "resources/read", params: { uri: "kipivo://board" } },
        "valid-token",
      ),
    );
    const boardBody = (await boardRes.json()) as {
      result: { contents: Array<{ uri: string; text: string }> };
    };
    expect(boardBody.result.contents[0]!.uri).toBe("kipivo://board");
    expect(JSON.parse(boardBody.result.contents[0]!.text)).toMatchObject({ revision: 1 });

    const filesRes = await app.fetch(
      mcpRequest(
        { jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "kipivo://files" } },
        "valid-token",
      ),
    );
    const filesBody = (await filesRes.json()) as {
      result: { contents: Array<{ uri: string; text: string }> };
    };
    expect(filesBody.result.contents[0]!.uri).toBe("kipivo://files");
    expect(JSON.parse(filesBody.result.contents[0]!.text)).toHaveLength(1);

    const unknownRes = await app.fetch(
      mcpRequest(
        { jsonrpc: "2.0", id: 4, method: "resources/read", params: { uri: "kipivo://unknown" } },
        "valid-token",
      ),
    );
    expect(await unknownRes.json()).toMatchObject({ error: { code: -32602 } });
  });
});

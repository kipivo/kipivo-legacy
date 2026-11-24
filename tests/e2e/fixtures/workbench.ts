import type { createApiClient } from "@kipivo/orpc/client";
import type { Page } from "@playwright/test";

type ApiClient = ReturnType<typeof createApiClient>;
type Board = Awaited<ReturnType<ApiClient["accounts"]["board"]["get"]>>;

export async function mockPersonalBoard(page: Page, tasks: Board["tasks"] = []) {
  const user = { id: "board-account", name: "Board Member", email: "board@example.test" };
  const session = {
    user,
    session: { id: "board-session", expiresAt: "2099-01-01T00:00:00.000Z" },
    account: { ...user, role: "member", permissions: [], settings: { menuLabel: "name" } },
  };
  const state = { board: { revision: 1, tasks: [...tasks] } };

  await page.route("**/rpc/setup/get", (route) =>
    route.fulfill({ json: { json: { open: false } } }),
  );
  await page.route("**/rpc/auth/session/get", (route) =>
    route.fulfill({ json: { json: session } }),
  );
  await page.route("**/api/auth/organization/list", (route) => route.fulfill({ json: [] }));
  await page.route("**/rpc/accounts/board/get", (route) =>
    route.fulfill({ json: { json: state.board } }),
  );
  await page.route("**/rpc/accounts/board/watch", (route) => {
    const { json } = route.request().postDataJSON() as { json: { revision: number } };
    return route.fulfill({
      json: { json: { changed: json.revision !== state.board.revision, retryAfterMs: 15_000 } },
    });
  });
  await page.route("**/rpc/accounts/board/update", (route) => {
    const { json } = route.request().postDataJSON() as { json: Board };
    if (json.revision !== state.board.revision) {
      return route.fulfill({
        status: 409,
        json: { json: { defined: true, code: "CONFLICT", status: 409, message: "Conflict" } },
      });
    }
    state.board = { revision: state.board.revision + 1, tasks: json.tasks };
    return route.fulfill({ json: { json: state.board } });
  });

  return { accountId: user.id, state };
}

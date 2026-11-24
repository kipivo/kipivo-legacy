import { expect, test } from "bun:test";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { resolve } from "node:path";
import { staticClient } from "fumadocs-core/search/client/orama-static";
import { createServer as createViteServer } from "vite";

const root = resolve(import.meta.dirname, "..");
const titlesByLocale = {
  en: { "design-guide": "Design guide", "workspace-guide": "Workspace guide" },
  "zh-CN": {
    "local-runner": "本地运行器",
    "design-guide": "设计指南",
    "workspace-guide": "工作区指南",
  },
};

test("guide search returns destinations in the selected language", async () => {
  const vite = await createViteServer({
    root,
    server: { middlewareMode: true, watch: null, ws: false },
  });
  const server = createHttpServer(vite.middlewares);
  try {
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP address");
    const origin = `http://127.0.0.1:${address.port}`;
    for (const [locale, titles] of Object.entries(titlesByLocale)) {
      const base = locale === "en" ? "/docs" : `/docs/${locale}`;
      const search = staticClient({ from: `${origin}/docs/search.json`, locale });
      const destinations = new Set<string>();
      const expectedTitles = new Map(
        Object.entries(titles).map(([slug, title]) => [`${base}/${slug}`, title]),
      );
      for (const [path, title] of expectedTitles) {
        const results = await search.search(title);
        expect(results).toContainEqual(
          expect.objectContaining({ type: "page", url: path, content: title }),
        );
        for (const { url } of results) {
          const destination = new URL(url, origin);
          expect(destination.origin).toBe(origin);
          expect(destination.pathname.startsWith(`${base}/`) || destination.pathname === base).toBe(
            true,
          );
          if (locale === "en") expect(destination.pathname).not.toMatch(/^\/docs\/zh-CN(?:\/|$)/);
          destinations.add(destination.pathname);
        }
      }
      await Promise.all(
        [...destinations].map(async (path) => {
          const response = await fetch(new URL(path, origin), {
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
          });
          expect(response.status, path).toBe(200);
          const html = await response.text();
          expect(html, path).toMatch(new RegExp(`<html\\b[^>]*lang="${locale}"`));
          const title = expectedTitles.get(path);
          if (title) expect(html, path).toMatch(new RegExp(`<h1\\b[^>]*>${title}</h1>`));
        }),
      );
    }
  } finally {
    try {
      await new Promise<void>((done) => server.close(() => done()));
    } finally {
      await vite.close();
    }
  }
}, 20_000);

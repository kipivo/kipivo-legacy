import { expect } from "@playwright/test";
import { test } from "../../fixtures/local-runs";

test("Web theme applies across pages and follows the system when selected", async ({
  page,
  localWeb,
}) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const startViewTransition = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const root = document.documentElement;
      const transition = startViewTransition(update);
      root.dataset.testThemeReveal = "requested";
      void transition.ready.then(
        () => {
          root.dataset.testThemeReveal = getComputedStyle(
            root,
            "::view-transition-image-pair(root)",
          ).animationName;
          const mask = getComputedStyle(root, "::view-transition-old(root)").maskImage;
          const origin = mask.match(/radial-gradient\(circle at ([\d.]+)px ([\d.]+)px/);
          if (origin) {
            root.dataset.testRevealOrigin = `${Math.round(Number(origin[1]))},${Math.round(Number(origin[2]))}`;
          }
          const sparks = getComputedStyle(root, "::view-transition-new(root)");
          const sparkPosition = sparks.maskPosition.split(", ").at(-1);
          if (sparkPosition && sparks.maskImage.includes("url(")) {
            root.dataset.testSparkOrigin = sparkPosition
              .split(" ")
              .map((length) => Math.round(Number.parseFloat(length)))
              .join(",");
          }
        },
        () => {},
      );
      return transition;
    };
  });
  await page.goto(localWeb.origin);
  const html = page.locator("html");
  const themeColor = page.locator('meta[name="theme-color"]');
  const group = page.getByRole("group", { name: "Theme", exact: true });
  const theme = (name: string) => group.getByRole("radio", { name, exact: true });

  await expect(group).toHaveCount(1);
  await expect(page.getByRole("banner").getByRole("group", { name: "Theme" })).toBeVisible();
  await expect(html).toHaveCSS("color-scheme", "dark");
  const dark = theme("Dark");
  await expect(dark).toBeEnabled();
  await expect(dark).toBeChecked();
  const systemCenter = await theme("System").evaluate((option) => {
    const { x, y, width, height } = option.getBoundingClientRect();
    return `${Math.round(x + width / 2)},${Math.round(y + height / 2)}`;
  });
  await dark.press("ArrowRight");
  await expect(theme("System")).toBeFocused();
  await expect(theme("System")).toBeChecked();
  await expect(html).toHaveCSS("color-scheme", "light");
  await expect(html).toHaveAttribute("data-test-theme-reveal", "theme-reveal");
  await expect(html).toHaveAttribute("data-test-reveal-origin", systemCenter);
  await expect(html).toHaveAttribute("data-test-spark-origin", systemCenter);
  await expect(html).not.toHaveAttribute("data-theme-transition", "");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveCSS("color-scheme", "dark");

  await page.getByRole("link", { name: "Local runs" }).click();
  await expect(page.getByRole("heading", { name: "Local runs" })).toBeVisible();
  const toggle = page.getByRole("button", { name: /^Switch to (light|dark) theme$/ });
  await expect(toggle).toHaveAccessibleName("Switch to light theme");
  await expect(toggle).toBeEnabled();
  await toggle.press("Enter");
  await expect(html).toHaveCSS("color-scheme", "light");
  await expect(toggle).toHaveAccessibleName("Switch to dark theme");
  await expect(html).not.toHaveAttribute("data-theme-transition", "");
  const point = await toggle.evaluate((item) => {
    const { x, y } = item.getBoundingClientRect();
    return { x: Math.ceil(x) + 3, y: Math.ceil(y) + 5 };
  });
  await page.mouse.click(point.x, point.y);
  await expect(html).toHaveCSS("color-scheme", "dark");
  await expect(html).toHaveAttribute("data-test-spark-origin", `${point.x},${point.y}`);
  await expect(html).toHaveAttribute("data-test-reveal-origin", `${point.x},${point.y}`);
  await toggle.click();
  await expect(html).toHaveCSS("color-scheme", "light");
  await page.reload();
  await expect(toggle).toHaveAccessibleName("Switch to dark theme");
  await expect(themeColor).toHaveAttribute("content", "#fcf9f7");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await toggle.click();
  await expect(html).toHaveCSS("color-scheme", "dark");
  await expect(html).not.toHaveAttribute("data-test-theme-reveal", /.+/);

  await page.goto(localWeb.origin);
  await theme("System").click();
  await expect(theme("System")).toBeChecked();
  await page.getByRole("link", { name: "Local runs" }).click();
  await expect(toggle).toHaveAccessibleName("Switch to light theme");
  await expect(toggle).toBeEnabled();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(toggle).toHaveAccessibleName("Switch to dark theme");
  await page.route("**/*", (route) =>
    route.request().resourceType() === "script" ? route.abort() : route.continue(),
  );
  await page.reload();
  await expect(toggle).toBeDisabled();
  await expect(html).toHaveCSS("color-scheme", "light");
  await expect(themeColor).toHaveAttribute("content", "#fcf9f7");
});

test("home has a header and auth pages have standalone theme controls", async ({
  page,
  localWeb,
}) => {
  // Keep setup visible without a database: an unavailable session is not a signed-out one.
  await page.route("**/rpc/auth/session/get", (route) => route.fulfill({ status: 503 }));
  await page.goto(localWeb.origin);
  const header = page.locator("header");
  const main = page.getByRole("main");
  const signIn = header.getByRole("link", { name: "Sign in" });
  await expect(main.getByRole("heading", { level: 1, name: "From spark to done." })).toBeVisible();
  await expect(header).toHaveCount(1);
  await expect(main).toHaveCount(1);
  await expect(main.locator("header")).toHaveCount(0);
  await expect(page.getByRole("banner")).toBeVisible();
  await signIn.click();
  await expect(main.getByRole("heading", { name: "Sign in to Kipivo" })).toBeVisible();
  await expect(header).toHaveCount(0);
  await expect(main).toHaveCount(1);
  const theme = main.getByRole("group", { name: "Theme", exact: true });
  await theme.getByRole("radio", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");

  await page.goto(`${localWeb.origin}/setup`);
  await expect(main.getByRole("heading", { name: "Administrator setup" })).toBeVisible();
  await expect(main).toHaveCount(1);
  await expect(header).toHaveCount(0);
  await expect(theme.getByRole("radio", { name: "Light", exact: true })).toBeChecked();
});

test("home and auth illustrations play once and respect reduced motion", async ({
  page,
  localWeb,
}) => {
  for (const path of ["/", "/sign-in", "/sign-up"]) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${localWeb.origin}${path}`);
    const art = page.locator("figure").filter({ has: page.locator("picture") });
    const image = art.locator("img");
    const currentFrame = () =>
      image.evaluate((img: HTMLImageElement) =>
        img.naturalWidth && img.currentSrc ? new URL(img.currentSrc).hash : null,
      );
    await expect(image).toBeVisible();
    await expect(image).toHaveJSProperty("fetchPriority", path === "/" ? "high" : "auto");
    await expect(art.locator("figcaption, button")).toHaveCount(0);
    await expect.poll(currentFrame).toBe(path === "/" ? "#hero" : "#intro");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(currentFrame).toBe("");
  }
});

test("mobile account entry and password visibility preserve the sign-in destination", async ({
  page,
  localWeb,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(localWeb.origin);
  await expect(page.locator("figure img")).toBeVisible();
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.goto(`${localWeb.origin}/sign-in?next=/settings`);
  await expect(page.getByText("Sign in to change your settings.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "System", exact: true })).toBeEnabled();
  await expect(page.getByRole("complementary", { name: "About Kipivo" })).toBeHidden();
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("visibility-test");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("visibility-test");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === "/sign-up" && url.searchParams.get("next") === "/settings",
  );
});

for (const width of [1600, 360, 320]) {
  test(`home and auth layouts fit without horizontal overflow at ${width}px`, async ({
    page,
    localWeb,
  }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.route("**/rpc/auth/session/get", (route) => route.fulfill({ status: 503 }));
    await page.route("**/api/auth/email-methods", (route) =>
      route.fulfill({ json: { enabled: true } }),
    );

    const header = page.getByRole("banner");
    const main = page.getByRole("main");
    const brand = header.getByRole("link", { name: "Kipivo", exact: true });
    const theme = header.getByRole("group", { name: "Theme", exact: true });
    const menu = header.getByRole("button", { name: "Open navigation" });
    const desktop = width === 1600;

    async function expectNoHorizontalOverflow() {
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const root = document.documentElement;
              const availableWidth = Math.min(root.offsetWidth, root.clientWidth);
              return root.scrollWidth - availableWidth;
            }),
          { message: `Page has no horizontal overflow at ${width}px` },
        )
        .toBeLessThanOrEqual(1);
    }

    await test.step("/", async () => {
      await page.goto(localWeb.origin);
      await expect(
        main.getByRole("heading", { level: 1, name: "From spark to done.", exact: true }),
      ).toBeVisible();
      await expect(brand).toBeInViewport();
      await expect(header.getByRole("link", { name: "Sign in", exact: true })).toBeInViewport();
      if (desktop) {
        await expect(theme).toBeInViewport();
        await expect(header.getByRole("link", { name: "GitHub", exact: true })).toBeInViewport();
        await expect(menu).toBeHidden();
      } else {
        await expect(menu).toBeInViewport();
        await expect(header.getByRole("link", { name: "GitHub", exact: true })).toBeHidden();
      }
      await expectNoHorizontalOverflow();
    });

    const authPages = [
      ["/sign-in", "Sign in to Kipivo", true],
      ["/sign-up", "Create your account", true],
      ["/forgot-password", "Forgot your password?", false],
    ] as const;
    for (const [path, title, branded] of authPages) {
      await test.step(path, async () => {
        await page.goto(`${localWeb.origin}${path}`);
        await expect(header).toHaveCount(0);
        await expect(
          main.getByRole("heading", { level: 1, name: title, exact: true }),
        ).toBeVisible();
        await expect(main.getByRole("group", { name: "Theme", exact: true })).toBeInViewport();
        await expect(main.locator("form")).toBeVisible();
        if (branded) {
          const panel = page.getByRole("complementary", { name: "About Kipivo" });
          if (desktop) await expect(panel).toBeVisible();
          else await expect(panel).toBeHidden();
        }
        await expectNoHorizontalOverflow();
      });
    }
  });
}

test.describe("touchscreen homepage", () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

  test("hero links keep full touch targets on a narrow phone", async ({ page, localWeb }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(localWeb.origin);
    const hero = page.getByRole("region", { name: "From spark to done." });
    for (const name of ["Sign in to workbench", "Explore a sample run", "Create an account"]) {
      const link = hero.getByRole("link", { name, exact: true });
      await expect(link).toBeInViewport({ ratio: 1 });
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("the brand and navigation remain usable beside a long account label", async ({
    page,
    localWeb,
  }) => {
    const user = { id: "member", name: "Board Member", email: "long-account-label@example.test" };
    await page.route("**/rpc/auth/session/get", (route) =>
      route.fulfill({
        json: {
          json: {
            user,
            session: { id: "session" },
            account: { ...user, role: "member", permissions: [], settings: { menuLabel: "email" } },
          },
        },
      }),
    );
    await page.goto(localWeb.origin);
    const header = page.getByRole("banner");
    await expect(header.getByRole("button", { name: "Account menu" })).toBeVisible();
    await header.getByRole("link", { name: "Kipivo", exact: true }).tap({ trial: true });

    await header.getByRole("button", { name: "Open navigation" }).tap();
    await page.getByRole("dialog").getByRole("link", { name: "Example run" }).tap();
    await expect(page).toHaveURL((url) => url.hash === "#example");
  });
});

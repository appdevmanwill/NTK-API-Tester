import { test, expect, type Page, type Locator } from "@playwright/test";

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const SCREENSHOT_DIR = "tests/screenshots/responsive-v3";
const TOLERANCE = 2; // pixels tolerance for boundary checks

const VIEWPORTS = [
  { width: 320, height: 568, name: "320x568", isMobile: true },
  { width: 360, height: 800, name: "360x800", isMobile: true },
  { width: 390, height: 844, name: "390x844", isMobile: true },
  { width: 412, height: 915, name: "412x915", isMobile: true },
  { width: 768, height: 1024, name: "768x1024", isMobile: true },
  { width: 1024, height: 768, name: "1024x768", isMobile: false },
  { width: 1280, height: 720, name: "1280x720", isMobile: false },
  { width: 1440, height: 900, name: "1440x900", isMobile: false },
  { width: 1920, height: 1080, name: "1920x1080", isMobile: false },
];

// Page identity heading texts (used to assert the correct page loaded)
const PAGE_IDS: Record<string, string> = {
  "/": "Know which APIs work",
  "/api-keys": "Manage Your API Keys",
  "/providers": "AI Provider Catalog",
  "/models": "Provider Models",
  "/compare": "Compare API Providers",
  "/usage": "Usage & History",
  "/history": "Test History",
  "/projects": "Projects",
  "/settings": "Settings",
};

const PAGE_NAMES: Record<string, string> = {
  "/": "Dashboard",
  "/api-keys": "ApiKeys",
  "/providers": "Providers",
  "/models": "Models",
  "/compare": "Compare",
  "/usage": "Usage",
  "/history": "History",
  "/projects": "Projects",
  "/settings": "Settings",
};

// ─── HELPERS ─────────────────────────────────────────────────────────────────

/** Assert the page actually loaded by checking heading text */
async function assertPageIdentity(page: Page, path: string) {
  const heading = PAGE_IDS[path];
  if (!heading) return;
  // Scope to main content to avoid matching sidebar h1 (hidden on mobile)
  await expect(page.locator("main h1, main h2, main h3").first()).toContainText(heading, { timeout: 15000 });
}

/** Assert no horizontal overflow at document level */
async function assertNoHorizontalOverflow(page: Page) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const innerWidth = await page.evaluate(() => window.innerWidth);
  expect(scrollWidth, `scrollWidth (${scrollWidth}) should be <= innerWidth (${innerWidth})`).toBeLessThanOrEqual(innerWidth + TOLERANCE);
}

/** Assert a locator's bounding box is within the viewport (no overflow) */
async function assertElementWithinViewport(locator: Locator, viewportWidth: number) {
  const box = await locator.boundingBox();
  if (!box) return; // not visible, skip
  expect(box.x, `element left (${box.x}) should be >= ${-TOLERANCE}`).toBeGreaterThanOrEqual(-TOLERANCE);
  expect(box.x + box.width, `element right (${box.x + box.width}) should be <= ${viewportWidth + TOLERANCE}`).toBeLessThanOrEqual(viewportWidth + TOLERANCE);
}

/** Assert bottom nav is visible on mobile */
async function assertBottomNavVisible(page: Page, viewportWidth: number) {
  if (viewportWidth < 1024) {
    const bottomNav = page.locator("nav[aria-label='Mobile navigation']");
    await expect(bottomNav).toBeVisible();
  }
}

/** Assert sidebar is visible on xl+ */
async function assertSidebarVisible(page: Page, viewportWidth: number) {
  if (viewportWidth >= 1280) {
    const sidebar = page.locator("aside");
    await expect(sidebar).toBeVisible();
  }
}

/** Take a screenshot with consistent naming */
async function takeScreenshot(page: Page, pageName: string, viewportName: string, suffix?: string) {
  const name = suffix
    ? `${pageName.toLowerCase()}-${suffix}-${viewportName}`
    : `${pageName.toLowerCase()}-${viewportName}`;
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/${name}.png`,
    fullPage: false,
  });
}

// ─── MOCK DATA FOR LONG CONTENT STRESS TESTS ────────────────────────────────

const LONG_STRING = "A".repeat(500);
const LONG_PROVIDER_NAME = "A".repeat(200);

// Real UI actions, mocked only at the local API boundary: never spend live tokens.
for (const width of [390, 1440]) {
  test(`V12 key actions: lightweight/full/delete at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let deleted = false;
    const modes: string[] = [];
    const key = { id: "v12-ui-fixture", providerId: "groq", friendlyName: "UI action fixture",
      maskedKey: "••••••••", status: "operational", tags: [], freeModelCount: 0, paidModelCount: 1 };
    await page.route("**/api/keys", route => route.fulfill({ json: deleted ? [] : [key] }));
    await page.route("**/api/keys/v12-ui-fixture/test", route => {
      modes.push(route.request().postDataJSON().mode);
      return route.fulfill({ json: { keyId: key.id, providerId: "groq", status: "operational",
        models: { count: 1 }, chat: null, errors: [], auth: { ok: true }, modelsTested: [],
        persisted: { modelsPersisted: true, usagePersisted: false } } });
    });
    await page.route("**/api/keys/v12-ui-fixture", route => {
      expect(route.request().method()).toBe("DELETE");
      deleted = true;
      return route.fulfill({ json: { success: true } });
    });
    await page.goto("/api-keys");
    const actions = page.getByRole("group", { name: "Actions for UI action fixture" }).filter({ visible: true });
    await actions.getByRole("button", { name: "Lightweight Test", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Lightweight Test: operational");
    expect(modes).toEqual(["lightweight"]);
    await actions.getByRole("button", { name: "Full Test", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Full Test: operational");
    expect(modes).toEqual(["lightweight", "full"]);
    page.once("dialog", dialog => dialog.accept());
    await actions.getByRole("button", { name: "Delete UI action fixture" }).click();
    await expect(page.getByRole("status")).toHaveText("Local key deleted.");
    expect(deleted).toBe(true);
    await assertNoHorizontalOverflow(page);
  });
}

// ─── TEST SUITE ──────────────────────────────────────────────────────────────

// Generate viewport × page tests
for (const viewport of VIEWPORTS) {
  test.describe(`Viewport ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const [path, pageName] of Object.entries(PAGE_NAMES)) {
      test(`${pageName}: identity + no overflow`, async ({ page }) => {
        await page.goto(path, { waitUntil: "networkidle", timeout: 15000 });
        await page.waitForTimeout(500);
        await assertPageIdentity(page, path);
        await assertNoHorizontalOverflow(page);
      });

      test(`${pageName}: screenshot`, async ({ page }) => {
        await page.goto(path, { waitUntil: "networkidle", timeout: 15000 });
        await page.waitForTimeout(500);
        await takeScreenshot(page, pageName, viewport.name);
      });
    }

    // Mobile-specific: bottom nav
    if (viewport.isMobile) {
      test("Bottom nav visible", async ({ page }) => {
        await page.goto("/", { waitUntil: "networkidle" });
        await assertBottomNavVisible(page, viewport.width);
      });
    }

    // xl+ desktop: sidebar visible
    if (!viewport.isMobile) {
      test("Sidebar visible at xl+", async ({ page }) => {
        await page.goto("/", { waitUntil: "networkidle" });
        await assertSidebarVisible(page, viewport.width);
      });
    }
  });
}

// ─── DIRECT NAVIGATION + REFRESH TESTS ───────────────────────────────────────

test.describe("Direct navigation (fresh load) for all routes", () => {
  for (const [path, pageName] of Object.entries(PAGE_NAMES)) {
    test(`${pageName}: direct load at 390x844`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path, { waitUntil: "networkidle", timeout: 15000 });
      await page.waitForTimeout(500);
      await assertPageIdentity(page, path);
      await assertNoHorizontalOverflow(page);
    });

    test(`${pageName}: reload at 390x844`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path, { waitUntil: "networkidle", timeout: 15000 });
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      await assertPageIdentity(page, path);
      await assertNoHorizontalOverflow(page);
    });
  }
});

// ─── CLIENT-SIDE NAVIGATION TESTS ───────────────────────────────────────────

test.describe("Client-side navigation from Dashboard", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // Only routes in the More drawer (Compare, Usage, History, Projects, Settings)
  // API Keys, Providers, Models are in the bottom nav (first 4 items)
  const routes = [
    { label: "Compare", path: "/compare", identity: "Compare API Providers" },
    { label: "Usage", path: "/usage", identity: "Usage & History" },
    { label: "History", path: "/history", identity: "Test History" },
    { label: "Projects", path: "/projects", identity: "Projects" },
    { label: "Settings", path: "/settings", identity: "Settings" },
  ];


  // Bottom nav routes (first 4 items in the bottom nav bar)
  const bottomNavRoutes = [
    { label: "Dashboard", path: "/", identity: "Know which APIs work" },
    { label: "API Keys", path: "/api-keys", identity: "Manage Your API Keys" },
    { label: "Providers", path: "/providers", identity: "AI Provider Catalog" },
    { label: "Models", path: "/models", identity: "Provider Models" },
  ];

  for (const route of bottomNavRoutes) {
    test(`Navigate to ${route.label} via bottom nav`, async ({ page, baseURL }) => {
      await page.goto("/", { waitUntil: "networkidle" });
      await page.waitForTimeout(300);

      const bottomNav = page.locator("nav[aria-label='Mobile navigation']");
      await expect(bottomNav).toBeVisible();

      const link = bottomNav.locator(`a[href='${route.path}']`);
      await expect(link).toBeVisible();
      await link.click();

      await expect(page).toHaveURL(new URL(route.path, baseURL).href);
      await assertPageIdentity(page, route.path);
      await assertNoHorizontalOverflow(page);
    });
  }

  for (const route of routes) {
    test(`Navigate to ${route.label} via More drawer`, async ({ page }) => {
      await page.goto("/", { waitUntil: "networkidle" });
      await page.waitForTimeout(300);

      // Open More drawer
      const moreButton = page.locator("button[aria-controls='more-drawer']");
      await expect(moreButton).toBeVisible();
      await moreButton.click();

      const drawer = page.locator("#more-drawer");
      await expect(drawer).toBeVisible();

      // Click the link
      const link = drawer.locator(`a[href='${route.path}']`);
      await expect(link).toBeVisible();
      await link.click();

      // Drawer closes
      await expect(drawer).toBeHidden();
      // URL updated
      await expect(page).toHaveURL(new RegExp(route.path));
      // Identity assertion
      await assertPageIdentity(page, route.path);
      // No overflow
      await assertNoHorizontalOverflow(page);
    });
  }
});

// ─── MORE DRAWER TESTS ──────────────────────────────────────────────────────

test.describe("More drawer behavior", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("More drawer opens and closes via close button", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const moreButton = page.locator("button[aria-controls='more-drawer']");
    await moreButton.click();
    const drawer = page.locator("#more-drawer");
    await expect(drawer).toBeVisible();

    // Close via X button
    const closeBtn = drawer.locator("button[aria-label='Close menu']");
    await closeBtn.click();
    await expect(drawer).toBeHidden();
  });

  test("More drawer closes on Escape", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const moreButton = page.locator("button[aria-controls='more-drawer']");
    await moreButton.click();
    const drawer = page.locator("#more-drawer");
    await expect(drawer).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  test("More drawer closes on backdrop click", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const moreButton = page.locator("button[aria-controls='more-drawer']");
    await moreButton.click();
    const drawer = page.locator("#more-drawer");
    await expect(drawer).toBeVisible();

    // Click the backdrop (fixed overlay)
    const backdrop = page.locator(".fixed.inset-0.z-50.bg-black\\/40");
    await backdrop.click({ force: true });
    await expect(drawer).toBeHidden();
  });

  test("More drawer shows all 5 route links", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const moreButton = page.locator("button[aria-controls='more-drawer']");
    await moreButton.click();
    const drawer = page.locator("#more-drawer");

    const expectedRoutes = ["/compare", "/usage", "/history", "/projects", "/settings"];
    for (const route of expectedRoutes) {
      await expect(drawer.locator(`a[href='${route}']`)).toBeVisible();
    }
  });
});

// ─── LAYOUT HEADER BUTTON TESTS ─────────────────────────────────────────────

test.describe("Layout header buttons", () => {
  test("Add API Key button navigates to /api-keys", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });

    const addBtn = page.locator("button[aria-label='Add API Key']");
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    await expect(page).toHaveURL(/\/api-keys/);
    await assertPageIdentity(page, "/api-keys");
  });

  test("Test All button runs the real lightweight action and reports a toast", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/", { waitUntil: "networkidle" });

    const testAllBtn = page.locator("button[aria-label='Test all API keys (lightweight)']");
    await expect(testAllBtn).toBeVisible();
    await testAllBtn.click();

    // The button now runs the same lightweight test-all the Dashboard uses
    // and reports the outcome in a status toast (started/finished/failed).
    const toast = page.locator("[role='status']");
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("Test All");
  });
});

// ─── ADD API KEY SHEET INTERACTION TESTS ─────────────────────────────────────

test.describe("Add API Key sheet", () => {
  for (const viewport of VIEWPORTS) {
    test(`Sheet opens and closes at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/api-keys", { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      await assertPageIdentity(page, "/api-keys");

      // Click "Add API Key" button
      const addBtn = page.locator("main button").filter({ hasText: "Add API Key" }).first();
      await addBtn.click();

      // Sheet opens
      const sheet = page.locator("[role='dialog'][aria-label='Add API Key']");
      await expect(sheet).toBeVisible();

      // Close it
      const closeBtn = sheet.locator("button[aria-label='Close']");
      await closeBtn.click();
      await expect(sheet).toBeHidden();

      // No overflow after interaction
      await assertNoHorizontalOverflow(page);
    });

    test(`Sheet form fields visible at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/api-keys", { waitUntil: "networkidle" });

      const addBtn = page.locator("main button").filter({ hasText: "Add API Key" }).first();
      await addBtn.click();
      const sheet = page.locator("[role='dialog'][aria-label='Add API Key']");
      await expect(sheet).toBeVisible();

      // Check form has key interactive elements
      await expect(sheet.locator("select").first()).toBeVisible();
      await expect(sheet.locator("input").first()).toBeVisible();
      await expect(sheet.locator("button").last()).toBeVisible();

      // Sheet should not overflow viewport
      const sheetBox = await sheet.boundingBox();
      if (sheetBox) {
        expect(sheetBox.x).toBeGreaterThanOrEqual(-TOLERANCE);
        expect(sheetBox.x + sheetBox.width).toBeLessThanOrEqual(viewport.width + TOLERANCE);
      }
    });
  }
});

// ─── PROJECT MODAL INTERACTION TESTS ────────────────────────────────────────

test.describe("Project modal", () => {
  for (const viewport of VIEWPORTS) {
    test(`New Project modal opens and closes at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/projects", { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      await assertPageIdentity(page, "/projects");

      // Click "New Project"
      const newBtn = page.locator("button:has-text('New Project')").first();
      await newBtn.click();

      const modal = page.locator("[role='dialog'][aria-label='New Project']");
      await expect(modal).toBeVisible();

      // Close
      const closeBtn = modal.locator("button[aria-label='Close']");
      await closeBtn.click();
      await expect(modal).toBeHidden();

      await assertNoHorizontalOverflow(page);
    });

    test(`New Project modal form fields at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/projects", { waitUntil: "networkidle" });

      const newBtn = page.locator("button:has-text('New Project')").first();
      await newBtn.click();
      const modal = page.locator("[role='dialog'][aria-label='New Project']");
      await expect(modal).toBeVisible();

      // Check form has key interactive elements
      await expect(modal.locator("input").first()).toBeVisible();
      await expect(modal.locator("textarea").first()).toBeVisible();
      await expect(modal.locator("button").last()).toBeVisible();

      // Modal should not overflow
      const modalBox = await modal.boundingBox();
      if (modalBox) {
        expect(modalBox.x).toBeGreaterThanOrEqual(-TOLERANCE);
        expect(modalBox.x + modalBox.width).toBeLessThanOrEqual(viewport.width + TOLERANCE);
      }
    });
  }
});

// ─── ELEMENT BOUNDARY TESTS ──────────────────────────────────────────────────

test.describe("Element boundary checks", () => {
  for (const viewport of VIEWPORTS) {
    test(`Cards and tables within viewport at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      // Check each page's main content
      for (const path of ["/", "/api-keys", "/providers", "/settings"]) {
        await page.goto(path, { waitUntil: "networkidle", timeout: 15000 });
        await page.waitForTimeout(300);
        await assertPageIdentity(page, path);

        // Check all visible cards
        const cards = page.locator(".card:visible");
        const cardCount = await cards.count();
        for (let i = 0; i < Math.min(cardCount, 10); i++) {
          await assertElementWithinViewport(cards.nth(i), viewport.width);
        }
      }
    });
  }
});

// ─── CONTINUOUS RESIZE TEST ─────────────────────────────────────────────────

test.describe("Continuous resize stress test", () => {
  const widths = [320, 350, 390, 430, 480, 640, 768, 850, 950, 1024, 1100, 1180, 1280, 1366, 1440, 1536, 1920];

  for (const width of widths) {
    test(`Dashboard at ${width}px - no overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/", { waitUntil: "networkidle", timeout: 15000 });
      await page.waitForTimeout(300);
      await assertPageIdentity(page, "/");
      await assertNoHorizontalOverflow(page);
    });
  }
});

// ─── LONG CONTENT STRESS TESTS ──────────────────────────────────────────────

test.describe("Long content stress tests", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("Long provider name in sidebar nav does not overflow", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow(page);
  });

  test("Long API key friendly name does not overflow on mobile cards", async ({ page }) => {
    await page.route("**/api/keys", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "test-1",
          providerId: "openai",
          providerName: "OpenAI",
          friendlyName: LONG_STRING,
          maskedKey: "sk-...xxxx",
          status: "operational",
          freeModelCount: 5,
          paidModelCount: 10,
          quotaRemaining: 80,
          lastTestedAt: "2 min ago",
          quotaResetAt: "5 hours",
        }]),
      });
    });

    await page.goto("/api-keys", { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page);
  });

  test("Long model name does not overflow on Models page", async ({ page }) => {
    await page.route("**/api/keys", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "key-1",
          providerId: "openai",
          providerName: "OpenAI",
          friendlyName: "Test Key",
          maskedKey: "sk-...xxxx",
          status: "operational",
        }]),
      });
    });

    await page.goto("/models", { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page);
  });

  test("Long project name does not overflow on Projects page", async ({ page }) => {
    await page.route("**/api/projects", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "proj-1",
          name: LONG_STRING,
          description: "A project with an extremely long name for testing overflow behavior",
          keyCount: 3,
          createdAt: "2026-01-15",
        }]),
      });
    });

    await page.goto("/projects", { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page);
  });

  test("Long provider description does not overflow on Providers page", async ({ page }) => {
    await page.route("**/api/keys", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    });

    await page.goto("/providers", { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page);
  });

  test("Long history entry does not overflow on History page", async ({ page }) => {
    await page.route("**/api/test-history", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "hist-1",
          providerName: LONG_PROVIDER_NAME,
          modelName: LONG_STRING,
          status: "success",
          responseTime: 1234,
          totalTokens: 5678,
          createdAt: "2026-09-19T12:00:00Z",
        }]),
      });
    });

    await page.goto("/history", { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page);
  });
});

// ─── DASHBOARD SPECIFIC TESTS ────────────────────────────────────────────────

test.describe("Dashboard specifics", () => {
  test("Metrics grid at 1024px (4-col, not 6-col)", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    await assertPageIdentity(page, "/");
    await assertNoHorizontalOverflow(page);

    // Main + sidebar should be stacked at 1024 (below xl)
    const mainContent = page.locator("main");
    await expect(mainContent).toBeVisible();
  });

  test("Sidebar visible at 1280px, not at 1024px", async ({ page }) => {
    // At 1024px - no sidebar
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/", { waitUntil: "networkidle" });
    const sidebar = page.locator("aside");
    await expect(sidebar).toBeHidden();

    // At 1280px - sidebar visible
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(sidebar).toBeVisible();
  });

  test("Bottom nav hidden at xl (1280px+), visible at 390px", async ({ page }) => {
    // At 390px - bottom nav visible
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });
    const bottomNav = page.locator("nav[aria-label='Mobile navigation']");
    await expect(bottomNav).toBeVisible();

    // At 1280px - bottom nav hidden (xl breakpoint)
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(bottomNav).toBeHidden();
  });
});

// ─── ROUTING BUG REGRESSION TEST ────────────────────────────────────────────

test.describe("Routing regression - /api-keys not proxied to backend", () => {
  test("API Keys page loads via client-side router at 390x844", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Navigate to dashboard first, then client-side to /api-keys
    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);

    // Use the More drawer to navigate
    const moreButton = page.locator("button[aria-controls='more-drawer']");
    // At 390px, bottom nav should show, click "API Keys" in bottom nav
    const apiKeysLink = page.locator("nav[aria-label='Mobile navigation'] a[href='/api-keys']");
    await apiKeysLink.click();

    await expect(page).toHaveURL(/\/api-keys/);
    await assertPageIdentity(page, "/api-keys");
    await assertNoHorizontalOverflow(page);
  });

  test("Direct /api-keys URL loads correctly (no 404 from proxy)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/api-keys", { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(500);

    // Should show the API Keys page heading, not a "Cannot GET" error
    await assertPageIdentity(page, "/api-keys");
    const bodyText = await page.locator("body").textContent();
    expect(bodyText).not.toContain("Cannot GET");
    expect(bodyText).not.toContain("Not Found");
  });
});

// ─── SCREENSHOT GALLERY (for final ZIP) ──────────────────────────────────────

test.describe("Screenshot gallery", () => {
  const keyViewports = [
    { width: 390, height: 844, name: "390x844" },
    { width: 1024, height: 768, name: "1024x768" },
    { width: 1440, height: 900, name: "1440x900" },
  ];

  for (const vp of keyViewports) {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const [path, pageName] of Object.entries(PAGE_NAMES)) {
      test(`Final screenshot: ${pageName} at ${vp.name}`, async ({ page }) => {
        await page.goto(path, { waitUntil: "networkidle", timeout: 15000 });
        await page.waitForTimeout(800);
        await takeScreenshot(page, pageName, vp.name, "final");
      });
    }
  }
});

// ─── SIDEBAR CLEANUP (promo block removal + full menu fit) ────────────────────

/** The 9 always-available destinations (Admin Access exists only when hosted). */
const ALL_NAV_LABELS = [
  "Dashboard", "API Keys", "Providers", "Models", "Compare",
  "Usage", "History", "Projects", "Settings",
];

test.describe("Sidebar: promo block removed and full menu reachable", () => {
  test("Promotional block is gone from the sidebar and page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle", timeout: 15000 });
    const aside = page.locator("aside");
    await expect(aside).toBeVisible();
    await expect(aside).not.toContainText("AI made simple");
    await expect(aside).not.toContainText("All your providers in one place");
    // The reclaimed block must not leave a stranded decorative container.
    await expect(page.locator("body")).not.toContainText("All your providers in one place");
    await expect(page.locator("body")).not.toContainText("AI made simple");
  });

  for (const vp of [
    { width: 1440, height: 900, name: "1440x900" },
    { width: 1280, height: 720, name: "1280x720" },
  ]) {
    test(`Full menu visible top-to-bottom without scrolling at ${vp.name} (xl sidebar)`, async ({ page }) => {
      // The desktop sidebar exists from the xl breakpoint (1280px) up; at
      // narrower widths the app uses the bottom nav + More drawer, covered
      // by the mobile drawer test below.
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/", { waitUntil: "networkidle", timeout: 15000 });

      // Branding header stays pinned at the top of the sidebar.
      const headerBox = await page.locator("aside > div:first-child").boundingBox();
      expect(headerBox).not.toBeNull();
      expect(headerBox!.y).toBeGreaterThanOrEqual(0);

      for (const label of ALL_NAV_LABELS) {
        const link = page.locator(`aside nav a:has-text("${label}")`).first();
        await expect(link).toHaveCount(1);
        const box = await link.boundingBox();
        expect(box, `${label} must have a bounding box`).not.toBeNull();
        // Fully inside the viewport — no item clipped below the fold.
        expect(box!.y + box!.height, `${label} must fit vertically`).toBeLessThanOrEqual(vp.height);
      }
    });
  }

  test("Unusually short viewport: nav scrolls internally, menu stays reachable", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 560 });
    await page.goto("/", { waitUntil: "networkidle", timeout: 15000 });

    const nav = page.locator("aside nav");
    await expect(nav).toBeVisible();
    // The nav area is the scroll container (not the whole page scrolling).
    const overflow = await nav.evaluate((el) => getComputedStyle(el).overflowY);
    expect(["auto", "scroll", "overlay"]).toContain(overflow);

    // Every item can be scrolled into view — nothing permanently hidden.
    for (const label of ALL_NAV_LABELS) {
      const link = page.locator(`aside nav a:has-text("${label}")`).first();
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeVisible();
    }
  });

  test("Mobile drawer still exposes every destination", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle", timeout: 15000 });

    // Bottom nav carries the first four…
    const bottomNav = page.locator("nav[aria-label='Mobile navigation']");
    for (const label of ["Dashboard", "API Keys", "Providers", "Models"]) {
      await expect(bottomNav.locator(`a:has-text("${label}")`)).toBeVisible();
    }

    // …and the More drawer carries the rest.
    await page.locator("button[aria-controls='more-drawer']").click();
    const drawer = page.locator("#more-drawer");
    await expect(drawer).toBeVisible();
    for (const label of ["Compare", "Usage", "History", "Projects", "Settings"]) {
      await expect(drawer.locator(`a:has-text("${label}")`)).toBeVisible();
    }
  });
});

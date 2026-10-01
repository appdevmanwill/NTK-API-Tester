/**
 * V11 focused browser QA: security-related UI behavior on the API Keys page.
 * Run with the app running (npm run dev). Exits non-zero on failure.
 */
import { chromium } from "@playwright/test";

const BASE = "http://localhost:5173";
const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

try {
  // 1. All nine pages still load with correct identity headings.
  const pageIds = {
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
  for (const [path, heading] of Object.entries(pageIds)) {
    await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 20000 });
    const main = page.locator("main h1, main h2, main h3").first();
    const text = await main.textContent({ timeout: 15000 }).catch(() => "");
    record(`page ${path} shows "${heading}"`, text.includes(heading), text.trim().slice(0, 60));
  }

  // 2. Add API Key sheet: fixed provider must NOT offer a base URL field.
  await page.goto(BASE + "/api-keys", { waitUntil: "networkidle" });
  // Scope to main: the Layout header has a separate quick-action button.
  await page.locator("main").getByRole("button", { name: /Add API Key/ }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add API Key" });
  await sheet.waitFor({ timeout: 10000 });

  // OpenAI selected by default: no Base URL field, no credential-redirect surface.
  const providerSelect = sheet.locator("select").first();
  await providerSelect.selectOption("openai");
  const openaiBaseLabel = await sheet.getByText("Base URL").count();
  record("openai (fixed endpoint): Base URL field hidden", openaiBaseLabel === 0, `count=${openaiBaseLabel}`);

  // 3. custom-openai: field required + explicit credential-destination notice
  //    once a valid URL is entered.
  await providerSelect.selectOption("custom-openai");
  const requiredLabel = await sheet.getByText("Base URL (Required)").count();
  record("custom-openai: base URL labeled Required", requiredLabel === 1);
  const missingError = await sheet.getByText("A base URL is required", { exact: false }).count();
  record("custom-openai: empty URL shows required error", missingError >= 1);
  await sheet.getByPlaceholder(/api\.your-endpoint\.com/).fill("https://api.my-relay.example.com/v1");
  await page.waitForTimeout(200);
  const notice = sheet.getByText("The API key will be sent to this endpoint for authentication and requests", { exact: false });
  record("custom-openai: credential-destination notice visible", (await notice.count()) === 1);

  // Invalid scheme rejected client-side; save disabled.
  const urlInput = sheet.getByPlaceholder(/api\.your-endpoint\.com/);
  await urlInput.fill("javascript:alert(1)");
  await page.waitForTimeout(200);
  const schemeError = await sheet.getByText(/not allowed/i).count();
  record("custom-openai: javascript: scheme rejected with visible error", schemeError >= 1);

  // Remote http rejected; loopback http accepted.
  await urlInput.fill("http://remote.example.com/v1");
  await page.waitForTimeout(200);
  record("custom-openai: remote http rejected", (await sheet.getByText(/HTTPS is only allowed|must use https/i).count()) >= 1);
  await urlInput.fill("http://127.0.0.1:9999/v1");
  await page.waitForTimeout(200);
  const loopbackError = await sheet.getByRole("alert").count();
  record("custom-openai: loopback http accepted", loopbackError === 0, `alerts=${loopbackError}`);

  await page.keyboard.press("Escape");
} catch (e) {
  record("unexpected error during UI check", false, String(e).slice(0, 200));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length > 0 ? 1 : 0);

import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");
const screenshotDir = path.join(webRoot, "screenshots");
const server = spawn(process.execPath, [path.join(webRoot, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", "5175"], {
  cwd: webRoot,
  stdio: "ignore",
});
let browser;

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch("http://127.0.0.1:5175/");
      if (response.ok) return;
    } catch {
      await delay(200);
    }
  }
  throw new Error("Vite did not start on port 5175");
}

async function openPage(page, postHandler) {
  await page.route("**/api/orders", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { success: true, data: [] } });
    } else {
      await postHandler(route);
    }
  });
  await page.goto("http://127.0.0.1:5175/");
  await page.getByRole("heading", { name: "Create an order" }).waitFor();
  await page.getByRole("textbox", { name: "Customer name", exact: true }).fill("Maya Patel");
  await page.getByRole("textbox", { name: "Product" }).fill("Desk lamp");
}

try {
  await waitForServer();
  browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1050 } });

  const invalidPage = await context.newPage();
  await openPage(invalidPage, async (route) => route.fulfill({ status: 201, json: {} }));
  await invalidPage.getByRole("textbox", { name: "Delivery note" }).fill("x".repeat(201));
  await invalidPage.getByRole("button", { name: "Save order" }).click();
  await invalidPage.getByText("Delivery note must be 200 characters or fewer.", { exact: true }).waitFor();
  await invalidPage.screenshot({ path: path.join(screenshotDir, "day11-invalid-note.png"), fullPage: true });

  const savingPage = await context.newPage();
  await openPage(savingPage, async (route) => {
    await delay(1800);
    await route.fulfill({ status: 201, json: { id: "ORD-SAVE", customer: "Maya Patel", product: "Desk lamp", status: "Pending" } });
  });
  await savingPage.getByRole("textbox", { name: "Delivery note" }).fill("Call on arrival");
  await savingPage.getByRole("button", { name: "Save order" }).click();
  await savingPage.getByText("Saving order...").waitFor();
  await savingPage.screenshot({ path: path.join(screenshotDir, "day11-saving.png"), fullPage: true });
  await savingPage.getByText("Order saved.").waitFor();

  const retryPage = await context.newPage();
  let postCount = 0;
  await openPage(retryPage, async (route) => {
    postCount += 1;
    if (postCount === 1) {
      await route.fulfill({ status: 503, json: { error: "Service temporarily unavailable" } });
    } else {
      await route.fulfill({ status: 201, json: { id: "ORD-RETRY", customer: "Maya Patel", product: "Desk lamp", status: "Pending" } });
    }
  });
  await retryPage.getByRole("textbox", { name: "Delivery note" }).fill("Ring the bell twice");
  await retryPage.getByRole("button", { name: "Save order" }).click();
  await retryPage.getByText(/Your values are still here/).waitFor();
  await retryPage.screenshot({ path: path.join(screenshotDir, "day11-failed-preserved.png"), fullPage: true });
  await retryPage.getByRole("button", { name: "Try Again" }).click();
  await retryPage.getByText("Order saved.").waitFor();
  await retryPage.screenshot({ path: path.join(screenshotDir, "day11-success.png"), fullPage: true });
  console.log("Captured four Day 11 delivery-note screenshots.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}

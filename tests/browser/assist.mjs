import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { renderToStaticMarkup } from "react-dom/server";
import { EXAMPLE_REGISTRY } from "../../packages/docs/dist/examples-bundle.js";

if (!process.argv.includes("--isolated")) {
  execFileSync("dbus-run-session", ["--", process.execPath, fileURLToPath(import.meta.url), "--isolated"], {
    env: { ...process.env, GSETTINGS_BACKEND: "memory", VUI_ASSIST_SESSION: "isolated" }, timeout: 60000, stdio: "inherit"
  });
  process.exit(0);
}

const activate = operation => execFileSync("/usr/bin/python3", [
  "-I", fileURLToPath(new URL("quality/assist.py", import.meta.url)), operation
], { timeout: 15000, stdio: "inherit" });
activate("enable");
const example = EXAMPLE_REGISTRY.find(item => item.id === "account-settings-form");
const html = "<!doctype html>" + renderToStaticMarkup(example.render()) +
  '<script type="module" src="/account.mjs"></script>';
const script = readFileSync("packages/docs/src/site/account.mjs");
const server = createServer(({ url }, response) => {
  if (url === "/account.mjs") response.writeHead(200, { "Content-Type": "text/javascript" }).end(script);
  else response.writeHead(200, { "Content-Type": "text/html" }).end(html);
});
await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
let browser;
try {
  const executablePath = ["/usr/bin/google-chrome", "/usr/bin/chromium", chromium.executablePath()].find(existsSync);
  browser = await chromium.launch({ executablePath, args: ["--force-renderer-accessibility=complete"] });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  const consent = page.locator("#account-consent");
  await consent.focus();
  assert.equal(await consent.isChecked(), false);
  activate("activate");
  await page.getByRole("status").filter({ hasText: /sharing enabled/ }).waitFor();
  assert.equal(await consent.isChecked(), true);
  activate("read");
  console.log("AT-SPI passed in Chromium", browser.version(), "with four controls, two actions and status text");
} finally {
  await browser?.close();
  server.close();
}

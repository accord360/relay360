import { chromium, expect } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../landing/dist/", import.meta.url);
const files = await readdir(root, { recursive: true });
for (const file of files) {
  expect(file).toMatch(
    /^(index\.html|favicon(-dark)?\.svg|assets(\/[\w.-]+\.(js|css|woff2))?)$/,
  );
  if (file.endsWith(".js")) {
    const source = await readFile(new URL(file, root), "utf8");
    expect(source).not.toMatch(
      /\/auth\/|\/api\/|\/dashboard|fixture@relay360\.test|Load local example|Local preview|4521[34]/,
    );
  }
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [width, locale, scheme] of [
    [1440, "en", "light"],
    [320, "hi", "dark"],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 880 },
      colorScheme: scheme,
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    const origin = "https://relay360cloud.com";
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1) || "index.html";
      if (
        url.origin !== origin ||
        !files.includes(file) ||
        route.request().method() !== "GET"
      ) {
        errors.push(url.href);
        return route.abort();
      }
      return route.fulfill({ path: fileURLToPath(new URL(file, root)) });
    });
    await page.goto(origin);
    await page.locator(".a360-header-language select").selectOption(locale);
    await expect(page.locator(".landing-cta")).toHaveText(
      locale === "hi" ? "रुचि दर्ज करें" : "Register interest",
    );
    await expect(page.locator(".landing-cta")).toHaveAttribute(
      "href",
      "https://accord360cloud.com/interest?product=Relay360",
    );
    await expect(page.locator(".relay-brand img")).toHaveAttribute(
      "src",
      scheme === "dark" ? "/favicon-dark.svg" : "/favicon.svg",
    );
    await page.locator(".a360-theme-trigger").click();
    await page.getByRole("switch").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator(".relay-brand img")).toHaveAttribute(
      "src",
      scheme === "light" ? "/favicon-dark.svg" : "/favicon.svg",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(errors).toEqual([]);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log("Static landing checks passed.");

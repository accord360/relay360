import { expect, test } from "@playwright/test";

test("published shared language and appearance controls follow the host locale through portals", async ({
  page,
}) => {
  await page.goto("/");
  const language = page
    .locator('[data-slot="language-switcher"]')
    .getByRole("combobox");
  await expect(language.locator("option")).toHaveText(["English", "हिन्दी"]);
  await expect(language).toHaveValue("en");
  await language.selectOption("hi");
  await expect(page.locator(".relay-landing")).toHaveAttribute("lang", "hi");
  await page.getByRole("button", { name: "दिखावट", exact: true }).click();
  const popover = page.locator(".a360-theme-popover");
  await expect(popover).toHaveAttribute("lang", "hi");
  await expect(
    popover.getByRole("combobox", { name: "मुख्य रंग", exact: true }),
  ).toBeVisible();
  await popover.getByRole("switch", { name: "डार्क मोड", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".relay-landing")).toHaveAttribute(
    "data-accord-theme",
    "dark",
  );
  await expect(
    page.getByRole("button", { name: "दिखावट", exact: true }),
  ).toBeFocused();
  await language.selectOption("en");
  await expect(page.locator(".relay-landing")).toHaveAttribute("lang", "en");
  await expect(page.locator(".relay-landing")).toHaveAttribute(
    "data-accord-theme",
    "dark",
  );
});

test("system artwork, saved appearance and reduced motion follow user preferences", async ({
  page,
}) => {
  await page.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  await page.goto("/");
  const logo = page.locator(".relay-brand img");
  const icon = page.locator('link[rel="icon"]');
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("switch", { name: "Dark mode" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(logo).toHaveAttribute("src", "/favicon-dark.svg");
  await page
    .getByRole("button", { name: "Use system appearance" })
    .press("Enter");
  await expect(icon).toHaveAttribute("href", "/favicon.svg");
  await page.reload();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(icon).toHaveAttribute("href", "/favicon-dark.svg");
  await expect(logo).toHaveAttribute("src", "/favicon-dark.svg");
  const packet = page.locator(".a360-product-art g").last();
  const transform = () =>
    packet.evaluate((el) => getComputedStyle(el).transform);
  const before = await transform();
  await expect.poll(transform).not.toBe(before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(packet).toHaveCSS("transform", "matrix(1, 0, 0, 1, 30, 150)");
  await page.waitForTimeout(300);
  expect(await transform()).toBe("matrix(1, 0, 0, 1, 30, 150)");
});

test("compact header leaves room for the selected language", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");
  const language = page.locator(".a360-header-language select");
  for (const locale of ["en", "hi"]) {
    await language.selectOption(locale);
    expect(
      await language.evaluate((el) => el.clientWidth),
    ).toBeGreaterThanOrEqual(96);
  }
});

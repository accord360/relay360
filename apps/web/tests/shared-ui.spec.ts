import { expect, test } from "@playwright/test";
import { pseudo } from "../src/i18n-core.mjs";

test("published shared language and appearance controls follow the host locale through portals", async ({
  page,
}) => {
  await page.goto("/");
  const language = page
    .locator('[data-slot="language-switcher"]')
    .getByRole("combobox");
  await expect(language).toHaveValue("en");
  await language.selectOption("en-XA");
  await expect(page.locator(".relay-landing")).toHaveAttribute("lang", "en-XA");
  await page
    .getByRole("button", { name: pseudo("Appearance"), exact: true })
    .click();
  const popover = page.locator(".a360-theme-popover");
  await expect(popover).toHaveAttribute("lang", "en-XA");
  await expect(
    popover.getByRole("radio", { name: pseudo("System"), exact: true }),
  ).toBeVisible();
  await popover
    .getByRole("radio", { name: pseudo("Dark"), exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".relay-landing")).toHaveAttribute(
    "data-accord-theme",
    "dark",
  );
  await expect(
    page.getByRole("button", { name: pseudo("Appearance"), exact: true }),
  ).toBeFocused();
  await language.selectOption("en");
  await expect(page.locator(".relay-landing")).toHaveAttribute("lang", "en");
  await expect(page.locator(".relay-landing")).toHaveAttribute(
    "data-accord-theme",
    "dark",
  );
});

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
  await page
    .getByRole("button", { name: "दिखावट", exact: true })
    .click();
  const popover = page.locator(".a360-theme-popover");
  await expect(popover).toHaveAttribute("lang", "hi");
  await expect(
    popover.getByRole("combobox", { name: "मुख्य रंग", exact: true }),
  ).toBeVisible();
  await popover
    .getByRole("switch", { name: "डार्क मोड", exact: true })
    .click();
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

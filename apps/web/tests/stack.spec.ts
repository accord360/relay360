import { test, expect } from "@playwright/test";
test.skip(
  !process.env.RELAY360_E2E_STACK,
  "Requires the isolated simulated full Compose stack",
);
test("real dashboard proxy → Axum → PostgreSQL → simulated dispatch", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Simulation", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Connect API", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Relay360 API key", { exact: true })
    .fill(process.env.RELAY360_E2E_KEY ?? "compose-fixture-key");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Connect API", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "API connected" }),
  ).toBeVisible();
  for (const channel of ["Email"]) {
    await page.getByRole("button", { name: new RegExp(`^${channel}`) }).click();
    await page.getByRole("button", { name: "Load local example" }).click();
    await page.getByRole("button", { name: "Queue message" }).click();
    await expect(
      page.getByRole("heading", { name: "Message accepted" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Look up status" }).click();
    await expect(
      page.getByRole("heading", { name: "Submitted", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page
      .getByRole("link", { name: "Compose message", exact: true })
      .click();
  }
  await expect(page.getByRole("button", { name: /^SMS/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^WhatsApp/ })).toHaveCount(0);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});

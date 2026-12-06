import { test, expect } from "@playwright/test";
test.skip(
  !process.env.RELAY360_E2E_STACK,
  "Requires the isolated simulated full Compose stack",
);
test("public dashboard guard and programmatic proxy → Axum → PostgreSQL → simulated dispatch", async ({
  page,
}) => {
  await page.goto("/dashboard/templates");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "Email templates", exact: true }),
  ).toHaveCount(0);
  const headers = {
    Authorization: `Bearer ${process.env.RELAY360_E2E_KEY}`,
    Origin: new URL(page.url()).origin,
  };
  const submitted = await page.request.post("/api/v1/messages", {
    headers: { ...headers, "Idempotency-Key": "isolated-stack-fixture" },
    data: {
      channel: "email",
      sender_id: "local-email",
      to: "fixture@example.test",
      purpose: "transactional",
      subject: "Simulation fixture",
      content: { type: "text", body: "No external delivery" },
    },
  });
  expect(submitted.status()).toBe(202);
  const receipt = await submitted.json();
  await expect
    .poll(
      async () => {
        const response = await page.request.get(
          `/api/v1/messages/${receipt.message_id}`,
          { headers },
        );
        expect(response.ok()).toBe(true);
        return (await response.json()).status;
      },
      { timeout: 15000 },
    )
    .toBe("submitted");
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

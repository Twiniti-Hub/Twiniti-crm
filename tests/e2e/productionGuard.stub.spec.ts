import { test, expect } from "./fixtures";

test.describe.configure({ retries: 0 });

test("global production guard aborts navigation to loop.twiniti.ai without live traffic", async ({ page }) => {
  const navigation = page.goto("https://loop.twiniti.ai/robots.txt", {
    waitUntil: "commit",
    timeout: 10_000
  });

  await expect(navigation).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT|net::ERR_ABORTED/);
});
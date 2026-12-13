import { test, expect } from "@playwright/test";
test("card artwork failure shows a readable text card without external dependencies", async ({
  page,
}) => {
  await page.route("**/cards/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".hero-cards .text-card")).toHaveCount(2);
  await expect(page.locator(".hero-cards")).toContainText("日光打击");
  await expect(page.locator(".hero-cards")).toContainText("月光之爪");
  await page.getByRole("button", { name: "经典搭档" }).click();
  await expect(page.locator(".hero-cards")).toContainText("转移充能");
  await expect(page.locator(".hero-cards")).toContainText("流星破坏");
  await expect(page.getByLabel("训练家昵称")).toBeVisible();
});

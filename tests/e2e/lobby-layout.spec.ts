import { test, expect } from "@playwright/test";

test("选牌网格使用大屏宽度并适配小屏", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("训练家昵称").fill("选牌测试");
  await page.getByRole("button", { name: "创建房间" }).click();
  await expect(page.locator(".deck-option")).toHaveCount(11);
  for (const [width, height, columns] of [
    [2560, 1271, 6],
    [1920, 1080, 6],
    [1440, 900, 4],
    [1024, 768, 3],
    [768, 1024, 2],
    [390, 844, 2],
    [320, 640, 1],
  ]) {
    await page.setViewportSize({ width, height });
    const result = await page.locator(".deck-options").evaluate((grid) => ({
      columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
      fraction: grid.clientWidth / window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      clipped: Array.from(
        document.querySelectorAll(
          ".deck-info,.deck-info h2,.lobby-bottom,.deck-option",
        ),
      )
        .filter(
          (e) =>
            e.scrollWidth > e.clientWidth + 1 ||
            e.scrollHeight > e.clientHeight + 1,
        )
        .map((e) => e.className),
    }));
    expect(result.columns, String(width)).toBe(columns);
    expect(result.fraction).toBeGreaterThan(0.87);
    expect(result.overflow).toBeFalsy();
    expect(result.clipped).toEqual([]);
  }
});

import { test, expect } from "@playwright/test";

test("the home manual explains the game, scrolls and closes without losing entry fields", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("训练家昵称").fill("新手训练家");
  await page.getByLabel("房间码").fill("ABCDEF");
  const entry = page.getByRole("button", { name: /玩法说明书/ });
  await entry.click();
  const manual = page.getByRole("dialog", { name: "玩法说明书" });
  await expect(manual).toBeVisible();
  await expect(
    manual.getByRole("heading", { name: /先和朋友坐上牌桌/ }),
  ).toBeVisible();
  await expect(manual).toContainText(
    "先攻玩家的第一个回合不能使用招式或支援者",
  );
  await expect(manual).toContainText("喷火驼");
  await expect(manual).toContainText("180 秒");
  await expect(
    manual.getByRole("button", { name: "关闭玩法说明书" }),
  ).toBeFocused();
  await page.screenshot({ path: "test-results/manual-start.png" });
  await manual
    .getByRole("heading", { name: /常用操作与恢复/ })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/manual-controls.png" });
  await page.keyboard.press("Escape");
  await expect(manual).toHaveCount(0);
  await expect(entry).toBeFocused();
  await expect(page.getByLabel("训练家昵称")).toHaveValue("新手训练家");
  await expect(page.getByLabel("房间码")).toHaveValue("ABCDEF");
  await entry.click();
  await page.getByRole("button", { name: "我明白了，开始对战" }).click();
  await expect(manual).toHaveCount(0);
  await entry.click();
  await page.getByRole("button", { name: "关闭玩法说明书" }).click();
  await expect(manual).toHaveCount(0);
});

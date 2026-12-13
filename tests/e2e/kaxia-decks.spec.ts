import { test, expect } from "@playwright/test";
for (const name of ["竹兰的烈咬陆鲨 · 卡匣", "多龙巴鲁托 黑夜魔灵 · 卡匣"]) {
  test(`${name} can be selected, starts a mirror match and survives reload`, async ({
    browser,
  }) => {
    const a = await browser.newContext(),
      b = await browser.newContext();
    try {
      const p = await a.newPage(),
        q = await b.newPage();
      await p.goto("/");
      await p.getByLabel("训练家昵称").fill("卡匣甲");
      await p.getByRole("button", { name: "创建房间" }).click();
      const code = (await p.locator(".room-code b").textContent())!;
      await q.goto("/");
      await q.getByLabel("训练家昵称").fill("卡匣乙");
      await q.getByLabel("房间码").fill(code);
      await q.getByRole("button", { name: "加入好友" }).click();
      for (const page of [p, q]) {
        await expect(page.locator(".deck-option")).toHaveCount(11);
        const option = page
          .locator(".deck-option")
          .filter({ has: page.getByRole("heading", { name, exact: true }) });
        await option.click();
        await expect(page.locator(".deck-option.chosen")).toContainText(name);
        const heading = option.getByRole("heading", { name, exact: true });
        expect(await heading.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
        await expect
          .poll(() =>
            option
              .locator("img")
              .evaluate((e: HTMLImageElement) => e.naturalWidth),
          )
          .toBeGreaterThan(0);
      }
      await p.screenshot({
        path: `test-results/kaxia-${name.startsWith("竹兰") ? "cynthia" : "dragapult"}-lobby.png`,
        fullPage: true,
      });
      await p.getByRole("button", { name: "准备对战" }).click();
      await q.getByRole("button", { name: "准备对战" }).click();
      for (const page of [p, q]) {
        await expect(page.locator(".game-layout")).toBeVisible();
        await expect(page.locator(".deck-tag")).toHaveText([name, name]);
      }
      await p.reload();
      await expect(p.locator(".deck-tag")).toHaveText([name, name]);
    } finally {
      await a.close();
      await b.close();
    }
  });
}

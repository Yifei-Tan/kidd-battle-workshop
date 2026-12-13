import { test, expect } from "@playwright/test";

test("home showcases all six decks and both browsers can select new starters", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    const p = await a.newPage(),
      q = await b.newPage();
    await p.goto("/");
    await expect(p.locator(".hero-caption")).toContainText("太阳伊布 ex");
    await expect(p.locator(".hero-caption")).toContainText("11 套内置卡组");
    for (const [tab, text] of [
      ["嗨皮新搭档", "来悲粗茶"],
      ["经典搭档", "超梦 ex"],
      ["30周年庆典", "月亮伊布 ex"],
    ]) {
      await p.getByRole("button", { name: tab, exact: true }).click();
      await expect(p.locator(".hero-caption")).toContainText(text);
    }
    for (const img of await p.locator(".hero-card img").all())
      await expect
        .poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth))
        .toBeGreaterThan(0);
    await p.screenshot({
      path: "test-results/six-deck-cover.png",
      fullPage: true,
    });
    await p.getByLabel("训练家昵称").fill("日光训练家");
    await p.getByRole("button", { name: "创建房间" }).click();
    const code = (await p.locator(".room-code b").textContent())!;
    await q.goto("/");
    await q.getByLabel("训练家昵称").fill("月光训练家");
    await q.getByLabel("房间码").fill(code);
    await q.getByRole("button", { name: "加入好友" }).click();
    await expect(p.locator(".deck-option")).toHaveCount(11);
    for (const name of ["来悲粗茶", "太阳伊布 ex · 30周年"]) {
      await p
        .locator(".deck-option")
        .filter({ has: p.getByRole("heading", { name, exact: true }) })
        .click();
      await expect(p.locator(".deck-option.chosen")).toContainText(name);
    }
    await q
      .locator(".deck-option")
      .filter({
        has: q.getByRole("heading", {
          name: "月亮伊布 ex · 30周年",
          exact: true,
        }),
      })
      .click();
    await p.screenshot({
      path: "test-results/six-deck-lobby.png",
      fullPage: true,
    });
    await p.getByRole("button", { name: "准备对战" }).click();
    await q.getByRole("button", { name: "准备对战" }).click();
    await expect(p.locator(".game-layout")).toBeVisible();
    await expect(q.locator(".game-layout")).toBeVisible();
    await expect(p.locator(".deck-tag")).toHaveText([
      "月亮伊布 ex · 30周年",
      "太阳伊布 ex · 30周年",
    ]);
    await p.reload();
    await expect(p.locator(".game-layout")).toBeVisible();
  } finally {
    await a.close();
    await b.close();
  }
});

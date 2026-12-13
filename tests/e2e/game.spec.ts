import { test, expect } from "@playwright/test";
test("two independent browsers play, refresh, reconnect, concede and rematch", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  const p = await a.newPage(),
    q = await b.newPage();
  const errors: string[] = [];
  for (const page of [p, q])
    page.on("pageerror", (e) => errors.push(e.message));
  try {
    await p.goto("/");
    await expect(p.getByRole("heading", { level: 1 })).toContainText("和朋友");
    await p.screenshot({ path: "test-results/home.png", fullPage: true });
    await p.getByLabel("训练家昵称").fill("小智");
    await p.getByRole("button", { name: "创建房间" }).click();
    await expect(
      p.getByRole("heading", { name: "选择你的搭档" }),
    ).toBeVisible();
    const code = (await p.locator(".room-code b").textContent())!;
    await q.goto("/");
    await q.getByLabel("训练家昵称").fill("小霞");
    await q.getByLabel("房间码").fill(code);
    await q.getByRole("button", { name: "加入好友" }).click();
    await p.getByRole("button", { name: "准备对战" }).click();
    await q.getByRole("button", { name: "准备对战" }).click();
    await expect(p.locator(".game-layout")).toBeVisible();
    await expect(q.locator(".game-layout")).toBeVisible();
    await expect
      .poll(
        async () =>
          (await p.getByRole("button", { name: "我要先攻" }).count()) +
          (await q.getByRole("button", { name: "我要先攻" }).count()),
      )
      .toBe(1);
    const chooser = (await p.getByRole("button", { name: "我要先攻" }).count())
      ? p
      : q;
    await chooser.getByRole("button", { name: "我要先攻" }).click();
    for (const page of [p, q]) {
      await expect(
        page.getByRole("heading", { name: "布置你的场地" }),
      ).toBeVisible();
      let count = await page.locator(".hand-card").count();
      await page.locator(".hand-card.playable").first().click();
      await page.getByRole("button", { name: "设为战斗宝可梦" }).click();
      await expect(page.locator(".hand-card")).toHaveCount(--count);
      for (let i = 0; i < 2; i++) {
        const basic = page.locator(".hand-card.playable");
        if (await basic.count()) {
          await basic.first().click();
          await page.getByRole("button", { name: "放入备战区" }).click();
          await expect(page.locator(".hand-card")).toHaveCount(--count);
        }
      }
      await page.getByRole("button", { name: "完成布场" }).click();
      await expect(page.locator(".control-panel h2")).toHaveText(
        /布场已完成|轮到你了|等待对手行动|结算进行中/,
      );
    }
    // Optional mulligan choices, if any, belong to exactly one player at a time.
    for (let i = 0; i < 8; i++) {
      let picked = false;
      for (const page of [p, q]) {
        const modal = page.getByRole("dialog");
        if (await modal.count()) {
          const choice = modal.locator(".choice-grid button").first();
          if (await choice.count()) await choice.click();
          await modal.getByRole("button", { name: "确认选择" }).click();
          await expect(modal).toHaveCount(0);
          picked = true;
        }
      }
      if (!picked) break;
    }
    await expect(p.locator(".table-toolbar")).toContainText("第 1 回合");
    await p.screenshot({ path: "test-results/board.png", fullPage: true });
    await p.locator(".own .pokemon-tile").first().click();
    await p.getByRole("button", { name: "放大卡牌" }).click();
    await expect(p.getByRole("dialog")).toContainText("撤退：");
    await p.getByRole("button", { name: "关闭 ×" }).click();
    const oldToken = await p.evaluate(() =>
      localStorage.getItem("ptcg.session.v1"),
    );
    await p.reload();
    await expect(p.locator(".game-layout")).toBeVisible();
    expect(
      await p.evaluate(() => localStorage.getItem("ptcg.session.v1")),
    ).toBe(oldToken);
    await b.setOffline(true);
    await expect(p.locator(".pause-banner")).toBeVisible();
    await b.setOffline(false);
    await expect(p.locator(".pause-banner")).toHaveCount(0);
    const actor = chooser;
    await expect(actor.getByRole("button", { name: "结束回合" })).toBeEnabled();
    await actor.getByRole("button", { name: "结束回合" }).click();
    await expect(p.locator(".table-toolbar")).toContainText("第 2 回合");
    await p.getByRole("button", { name: "认输", exact: true }).click();
    await p.getByRole("button", { name: "确认认输" }).click();
    await expect(p.getByRole("heading", { name: "下次再战！" })).toBeVisible();
    await expect(
      q.getByRole("heading", { name: "这场胜利属于你！" }),
    ).toBeVisible();
    await p.getByRole("button", { name: "再来一局" }).click();
    await q.getByRole("button", { name: "再来一局" }).click();
    await expect(
      p.getByRole("heading", { name: "选择你的搭档" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await a.close();
    await b.close();
  }
});

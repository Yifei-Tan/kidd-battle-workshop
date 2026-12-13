import { test, expect } from "@playwright/test";

test("opening placements can be returned, reset, reopened after confirmation, and restored after refresh", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    const p = await a.newPage(),
      q = await b.newPage();
    await p.goto("/");
    await p.getByLabel("训练家昵称").fill("布场甲");
    await p.getByRole("button", { name: "创建房间" }).click();
    const code = (await p.locator(".room-code b").textContent())!;
    await q.goto("/");
    await q.getByLabel("训练家昵称").fill("布场乙");
    await q.getByLabel("房间码").fill(code);
    await q.getByRole("button", { name: "加入好友" }).click();
    await p.getByRole("button", { name: "准备对战" }).click();
    await q.getByRole("button", { name: "准备对战" }).click();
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
    await expect(p.locator(".hand-card")).toHaveCount(7);
    const first = p.locator(".hand-card.playable").first(),
      uid = (await first.getAttribute("data-card-id"))!;
    await first.click();
    await expect(p.locator(".card-actions button").first()).toHaveText(
      "设为战斗宝可梦",
    );
    await expect(p.locator(".card-actions button.primary")).toHaveText(
      "设为战斗宝可梦",
    );
    await p
      .getByRole("button", { name: "设为战斗宝可梦", exact: true })
      .click();
    await expect(p.locator(".hand-card")).toHaveCount(6);
    await p.locator(".own .active-row .pokemon-tile").click();
    await p.getByRole("button", { name: "收回手牌", exact: true }).click();
    await expect(p.locator(".hand-card")).toHaveCount(7);
    await expect(p.getByRole("button", { name: "完成布场" })).toBeDisabled();
    await p.locator(`.hand-card[data-card-id="${uid}"]`).click();
    await expect(p.locator(".card-actions button.primary")).toHaveText(
      "设为战斗宝可梦",
    );
    await p.getByRole("button", { name: "放入备战区", exact: true }).click();
    await expect(p.locator(".own .bench-row .pokemon-tile")).toHaveCount(1);
    await p.locator(".own .bench-row .pokemon-tile").click();
    await p.getByRole("button", { name: "收回手牌", exact: true }).click();
    await expect(p.locator(".hand-card")).toHaveCount(7);
    await p.locator(`.hand-card[data-card-id="${uid}"]`).click();
    await p
      .getByRole("button", { name: "设为战斗宝可梦", exact: true })
      .click();
    await p.getByRole("button", { name: "完成布场" }).click();
    await expect(p.getByRole("button", { name: "继续调整布场" })).toBeVisible();
    await expect(q.locator(".opponent .pokemon-tile")).toHaveCount(0);
    await p.reload();
    await expect(p.getByRole("button", { name: "继续调整布场" })).toBeEnabled();
    await p.getByRole("button", { name: "继续调整布场" }).click();
    await p.getByRole("button", { name: "全部收回手牌", exact: true }).click();
    await expect(p.locator(".own .pokemon-tile")).toHaveCount(0);
    await expect(p.locator(".hand-card")).toHaveCount(7);
    await p.locator(`.hand-card[data-card-id="${uid}"]`).click();
    await p
      .getByRole("button", { name: "设为战斗宝可梦", exact: true })
      .click();
    await p.getByRole("button", { name: "完成布场" }).click();
    await q.locator(".hand-card.playable").first().click();
    await q
      .getByRole("button", { name: "设为战斗宝可梦", exact: true })
      .click();
    await q.getByRole("button", { name: "完成布场" }).click();
    await expect(p.getByRole("button", { name: "继续调整布场" })).toHaveCount(
      0,
    );
    await expect(
      p.getByRole("button", { name: "全部收回手牌", exact: true }),
    ).toHaveCount(0);
  } finally {
    await a.close();
    await b.close();
  }
});

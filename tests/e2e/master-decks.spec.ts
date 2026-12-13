import { test, expect } from "@playwright/test";
import { MASTER_TOKENS, MASTER_WIDE_TOKENS } from "./tokens";
test("Area Zero shows all eight bench slots and replacement prompts its owner to discard down to five", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    for (const [c, i] of [
      [a, 0],
      [b, 1],
    ] as const)
      await c.addInitScript(
        (token) => localStorage.setItem("ptcg.session.v1", token),
        MASTER_WIDE_TOKENS[i],
      );
    const p = await a.newPage(),
      q = await b.newPage();
    await q.goto("/");
    await p.goto("/");
    await expect(p.locator(".own .bench-row .pokemon-tile")).toHaveCount(8);
    await expect(p.locator(".stadium-panel")).toContainText("零之大空洞");
    for (const page of [p, q]) {
      const stadium = page.getByRole("region", { name: "桌面竞技场" });
      await expect(stadium).toContainText("零之大空洞");
      await expect(stadium).toContainText("由 大师甲 放置");
      await expect
        .poll(() =>
          stadium
            .locator("img")
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    await p
      .getByRole("button", { name: "查看竞技场 零之大空洞", exact: true })
      .click();
    const details = p.getByRole("dialog", { name: "零之大空洞 放大详情" });
    await expect(details).toContainText("宝可梦数量变为8只");
    await details.getByRole("button", { name: "关闭 ×", exact: true }).click();
    await p.screenshot({
      path: "test-results/master-eight-bench.png",
      fullPage: true,
    });
    await p.getByRole("button", { name: "结束回合 →", exact: true }).click();
    await q.getByRole("button", { name: "手牌 深钵镇", exact: true }).click();
    await q.getByRole("button", { name: "使用这张卡牌", exact: true }).click();
    await expect(p.getByRole("dialog")).toContainText("弃掉3只");
    await expect(q.getByRole("dialog")).toHaveCount(0);
    for (const o of (await p.locator(".choice-select").all()).slice(0, 3))
      await o.click();
    await p.getByRole("button", { name: /确认选择/ }).click();
    await expect(p.locator(".own .bench-row .pokemon-tile")).toHaveCount(5);
    await expect(q.locator(".stadium-panel")).toContainText("深钵镇");
    for (const page of [p, q]) {
      const stadium = page.getByRole("region", { name: "桌面竞技场" });
      await expect(stadium).toContainText("深钵镇");
      await expect(stadium).toContainText("由 大师乙 放置");
      await expect(stadium.locator("img")).toHaveAttribute(
        "src",
        "/cards/m2b-031.png",
      );
    }
    await q.reload();
    await expect(q.getByRole("region", { name: "桌面竞技场" })).toContainText(
      "深钵镇",
    );
    await q.screenshot({
      path: "test-results/stadium-replacement.png",
      fullPage: true,
    });
    await expect(
      q.getByRole("button", { name: "使用深钵镇", exact: true }),
    ).toBeEnabled();
  } finally {
    await a.close();
    await b.close();
  }
});
test("all master decks appear with working local art and can be selected in two browsers", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    const p = await a.newPage(),
      q = await b.newPage();
    await p.goto("/");
    await p.getByRole("button", { name: "大师战略", exact: true }).click();
    await expect(p.locator(".hero-caption")).toContainText("猛雷鼓 ex");
    await p.getByLabel("训练家昵称").fill("大师甲");
    await p.getByRole("button", { name: "创建房间" }).click();
    const code = (await p.locator(".room-code b").textContent())!;
    await q.goto("/");
    await q.getByLabel("训练家昵称").fill("大师乙");
    await q.getByLabel("房间码").fill(code);
    await q.getByRole("button", { name: "加入好友" }).click();
    for (const page of [p, q]) {
      await expect(page.locator(".deck-option")).toHaveCount(11);
      for (const name of [
        "多龙巴鲁托 ex · 大师",
        "赛富豪 ex · 大师",
        "猛雷鼓 ex · 大师",
      ]) {
        const option = page
          .locator(".deck-option")
          .filter({ has: page.getByRole("heading", { name, exact: true }) });
        await option.click();
        await expect(page.locator(".deck-option.chosen")).toContainText(name);
        await expect
          .poll(() =>
            option
              .locator("img")
              .evaluate((e: HTMLImageElement) => e.naturalWidth),
          )
          .toBeGreaterThan(0);
      }
    }
    await p.screenshot({
      path: "test-results/master-lobby.png",
      fullPage: true,
    });
    await p.getByRole("button", { name: "准备对战" }).click();
    await q.getByRole("button", { name: "准备对战" }).click();
    await expect(p.locator(".game-layout")).toBeVisible();
    await expect(q.locator(".game-layout")).toBeVisible();
    await expect(p.locator(".deck-tag")).toHaveText([
      "猛雷鼓 ex · 大师",
      "猛雷鼓 ex · 大师",
    ]);
  } finally {
    await a.close();
    await b.close();
  }
});
test("Bolt energy discard and Dragapult counters survive refresh and synchronize across both players", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    for (const [c, i] of [
      [a, 0],
      [b, 1],
    ] as const)
      await c.addInitScript(
        (token) => localStorage.setItem("ptcg.session.v1", token),
        MASTER_TOKENS[i],
      );
    const p = await a.newPage(),
      q = await b.newPage();
    await q.goto("/");
    await p.goto("/");
    await expect(p.locator(".table-stadium .stadium-empty")).toContainText(
      "暂无竞技场",
    );
    await expect(
      p.locator(".attacks button").filter({ hasText: "极雷轰" }),
    ).toBeEnabled();
    await p.locator(".attacks button").filter({ hasText: "极雷轰" }).click();
    await expect(p.getByRole("dialog")).toContainText("基本能量");
    await expect(q.getByRole("dialog")).toHaveCount(0);
    await p.reload();
    await expect(p.locator(".choice-select")).toHaveCount(3);
    for (const option of await p.locator(".choice-select").all())
      await option.click();
    await p.getByRole("button", { name: /确认选择/ }).click();
    await expect(q.locator(".own .active-row .hp b")).toHaveText("110");
    await expect(p.locator(".own .active-row .energy")).toHaveCount(0);
    await expect(
      q.locator(".attacks button").filter({ hasText: "幻影潜袭" }),
    ).toBeEnabled();
    await q.locator(".attacks button").filter({ hasText: "幻影潜袭" }).click();
    await expect(p.getByRole("dialog")).toHaveCount(0);
    await q.reload();
    await expect(q.getByRole("dialog")).toContainText("幻影潜袭");
    const allocation = q.locator(".counter-grid");
    await expect(allocation.locator(".counter-target")).toHaveCount(2);
    await expect(allocation.getByRole("spinbutton").first()).toBeDisabled();
    await expect(q.getByRole("button", { name: /确认分配/ })).toBeDisabled();
    const count = allocation.getByRole("spinbutton").nth(1);
    await count.fill("4");
    await expect(q.locator(".counter-summary")).toContainText("4 / 6");
    await expect(q.getByRole("button", { name: /确认分配/ })).toBeDisabled();
    await allocation.getByRole("button", { name: /增加/ }).nth(1).click();
    await expect(count).toHaveValue("5");
    await allocation.getByRole("button", { name: /减少/ }).nth(1).click();
    await expect(count).toHaveValue("4");
    await count.fill("6");
    await expect(
      allocation.getByRole("button", { name: /增加/ }).nth(1),
    ).toBeDisabled();
    await q.screenshot({
      path: "test-results/phantom-allocation.png",
      fullPage: true,
    });
    await q.getByRole("button", { name: /确认分配/ }).click();
    await expect(p.locator(".own .active-row .hp b")).toHaveText("40");
    await expect(p.locator(".own .bench-row .hp b")).toHaveText("150");
    await expect(q.getByRole("dialog")).toHaveCount(0);
    await p.screenshot({
      path: "test-results/master-battle.png",
      fullPage: true,
    });
  } finally {
    await a.close();
    await b.close();
  }
});

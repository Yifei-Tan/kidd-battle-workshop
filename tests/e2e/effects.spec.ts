import { test, expect } from "@playwright/test";
import { EFFECT_TOKENS } from "./tokens";

test("draw, play and authoritative sequential coin animations work in both browsers without replay on refresh", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    for (const [context, i] of [
      [a, 0],
      [b, 1],
    ] as const)
      await context.addInitScript(
        (token) => localStorage.setItem("ptcg.session.v1", token),
        EFFECT_TOKENS[i],
      );
    const page = await a.newPage(),
      opponent = await b.newPage();
    await opponent.goto("/");
    await page.goto("/");
    await expect(page.locator(".table-toolbar")).toContainText("第 3 回合");
    await expect(page.locator(".deck-pile .card-back img")).toHaveCount(2);
    await expect(page.locator(".prize-back .card-back img")).toHaveCount(12);
    await expect(
      page.locator(".deck-pile .card-back img").first(),
    ).toHaveJSProperty("naturalWidth", 330);
    await page.screenshot({ path: "test-results/standard-card-back.png" });
    await expect(page.locator(".card-flight")).toHaveCount(0);
    await page.getByRole("button", { name: "手牌 妮莫", exact: true }).click();
    await page
      .getByRole("button", { name: "使用这张卡牌", exact: true })
      .click();
    await expect(page.locator(".draw-flight").first()).toBeVisible();
    await expect(
      page.locator(".draw-flight .card-back img").first(),
    ).toHaveAttribute("src", "/backs/ptcg-standard.jpg");
    await expect(page.locator(".hand-card")).toHaveCount(5);
    await expect(page.locator(".card-flight")).toHaveCount(0);
    await page
      .getByRole("button", { name: "手牌 天然雀", exact: true })
      .click();
    await page.getByRole("button", { name: "放入备战区", exact: true }).click();
    await expect(page.locator(".play-flight")).toContainText("出场");
    await expect(opponent.locator(".play-flight")).toContainText("出场");
    await expect(page.locator(".card-flight")).toHaveCount(0);
    await page.getByRole("button", { name: /三连突刺/ }).click();
    const coin = page.locator(".coin-stage");
    await expect(coin).toBeVisible();
    await expect(opponent.locator(".coin-stage")).toBeVisible();
    const firstId = await coin.getAttribute("data-event-id");
    expect(
      await opponent.locator(".coin-stage").getAttribute("data-event-id"),
    ).toBe(firstId);
    await expect(coin.locator(".coin-result")).toHaveText(/正面|反面/);
    const firstResult = await coin.getAttribute("data-result");
    expect(await coin.locator(".coin-result").textContent()).toBe(
      firstResult === "heads" ? "正面" : "反面",
    );
    await page.screenshot({ path: "test-results/coin-animation.png" });
    await expect(coin).not.toHaveAttribute("data-event-id", firstId!);
    await expect(coin).toHaveCount(0, { timeout: 8000 });
    await expect(page.locator(".turn-notice")).toContainText("对手回合");
    await expect(opponent.locator(".turn-notice")).toContainText("你的回合");
    await expect(
      page.locator(".opponent.turn-active .turn-beacon"),
    ).toContainText("行动中");
    await page.screenshot({ path: "test-results/turn-transition.png" });
    await expect(page.locator(".turn-notice")).toHaveCount(0);
    // The notification is informational: the new player can act straight away.
    await opponent.getByRole("button", { name: "结束回合" }).click();
    await expect(page.locator(".turn-notice")).toContainText("你的回合");
    await expect(opponent.locator(".turn-notice")).toContainText("对手回合");
    await expect(page.locator(".own.turn-active .turn-beacon")).toContainText(
      "行动中",
    );
    await page.reload();
    await expect(page.locator(".game-layout")).toBeVisible();
    await expect(page.locator(".coin-stage")).toHaveCount(0);
    await expect(page.locator(".card-flight")).toHaveCount(0);
    await expect(page.locator(".turn-notice")).toHaveCount(0);
    await expect(page.locator(".own.turn-active .turn-beacon")).toContainText(
      "行动中",
    );
  } finally {
    await a.close();
    await b.close();
  }
});

import { test, expect } from "@playwright/test";
import { EVOLUTION_TOKENS } from "./tokens";

test("use a just-drawn evolution and activate the freshly evolved Xatu through the UI", async ({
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
        EVOLUTION_TOKENS[i],
      );
    const page = await a.newPage(),
      opponent = await b.newPage();
    await opponent.goto("/");
    await page.goto("/");
    await expect(page.locator(".table-toolbar")).toContainText("第 3 回合");
    await page
      .getByRole("button", { name: "手牌 天然鸟", exact: true })
      .click();
    const evolve = page.getByRole("button", { name: /进化 .*天然鸟/ });
    await expect(evolve).toBeEnabled();
    await evolve.click();
    const xatu = page
      .locator(".own")
      .getByRole("button", { name: "天然鸟 HP 100", exact: true });
    await expect(xatu).toBeVisible();
    await xatu.click();
    await expect(xatu).toHaveClass(/selected/);
    await page
      .getByRole("button", { name: "使用以太感知", exact: true })
      .click();
    let modal = page.getByRole("dialog");
    await expect(modal).toContainText("以太感知");
    await modal.locator(".choice-grid button").first().click();
    await modal.getByRole("button", { name: "确认选择" }).click();
    await expect(modal).toContainText("选择备战区的附能目标");
    await modal
      .getByRole("button", { name: "查看 天然鸟 的卡牌详情", exact: true })
      .click();
    const details = page.getByRole("dialog", { name: "天然鸟 放大详情" });
    await expect(details).toContainText("特性 · 以太感知");
    await expect(details).toContainText("超 ×1");
    await expect(details).toContainText("HP 100");
    await expect(
      opponent.getByRole("dialog", { name: "天然鸟 放大详情" }),
    ).toHaveCount(0);
    await page.screenshot({ path: "test-results/choice-card-details.png" });
    await details
      .getByRole("button", { name: "返回选择", exact: true })
      .click();
    await expect(details).toHaveCount(0);
    await modal.locator(".choice-grid button").first().click();
    await modal
      .getByRole("button", { name: "查看 天然鸟 的卡牌详情", exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(modal.locator(".choice-select").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await modal.getByRole("button", { name: "确认选择" }).click();
    await expect(modal).toHaveCount(0);
    await expect(page.locator(".hand-card")).toHaveCount(2);
    await expect(xatu.locator(".energy")).toHaveCount(1);
    await xatu.click();
    await expect(page.locator(".card-actions")).toContainText("本回合已使用过");
    await expect(
      page.getByRole("button", { name: "使用以太感知", exact: true }),
    ).toHaveCount(0);
  } finally {
    await a.close();
    await b.close();
  }
});

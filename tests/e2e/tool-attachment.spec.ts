import { test, expect } from "@playwright/test";
import { TOOL_TOKENS } from "./tokens";
test("Evolution TM shows its attached art alongside status, survives refresh and explains expiry", async ({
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
        TOOL_TOKENS[i],
      );
    const p = await a.newPage(),
      q = await b.newPage();
    await q.goto("/");
    await p.goto("/");
    await p
      .getByRole("button", { name: "手牌 招式学习器 进化", exact: true })
      .click();
    await p.getByRole("button", { name: "使用这张卡牌", exact: true }).click();
    await p
      .locator(".choice-select")
      .filter({ hasText: "竹兰的毒蔷薇" })
      .click();
    await p.getByRole("button", { name: /确认选择/ }).click();
    for (const page of [p, q]) {
      await expect(
        page.getByLabel("已附加道具：招式学习器 进化", { exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByLabel("已附加道具：招式学习器 进化", { exact: true })
          .locator("img"),
      ).toHaveAttribute("src", "/cards/kx-CSV5C-119.png");
    }
    await p.reload();
    await expect(
      p.getByLabel("已附加道具：招式学习器 进化", { exact: true }),
    ).toBeVisible();
    await p.locator(".own .pokemon-tile.active").click();
    await expect(
      p.getByRole("region", { name: "已附加道具", exact: true }),
    ).toContainText("无论是否使用");
    await expect(
      p.locator(".own .pokemon-tile.active .condition"),
    ).toContainText("中毒");
    await p.screenshot({
      path: "test-results/evolution-tool-attached.png",
      fullPage: true,
    });
    await p.getByRole("button", { name: "结束回合 →", exact: true }).click();
    for (const page of [p, q]) {
      await expect(
        page.getByLabel("已附加道具：招式学习器 进化", { exact: true }),
      ).toHaveCount(0);
      await expect(page.locator(".log-panel")).toContainText(
        "按卡牌效果放入弃牌区",
      );
    }
  } finally {
    await a.close();
    await b.close();
  }
});

import { test, expect } from "@playwright/test";
import { CAMERUPT_TOKENS } from "./tokens";

test("Camerupt can be selected by both players, including a mirror match", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    const p = await a.newPage(),
      q = await b.newPage();
    await p.goto("/");
    await p.getByLabel("训练家昵称").fill("喷火甲");
    await p.getByRole("button", { name: "创建房间" }).click();
    const code = (await p.locator(".room-code b").textContent())!;
    await q.goto("/");
    await q.getByLabel("训练家昵称").fill("喷火乙");
    await q.getByLabel("房间码").fill(code);
    await q.getByRole("button", { name: "加入好友" }).click();
    for (const page of [p, q]) {
      await page
        .locator(".deck-option")
        .filter({
          has: page.getByRole("heading", { name: "喷火驼", exact: true }),
        })
        .click();
      await expect(page.locator(".deck-option.chosen")).toContainText("喷火驼");
      await page.getByRole("button", { name: "准备对战" }).click();
    }
    await expect(p.locator(".game-layout")).toBeVisible();
    await expect(q.locator(".game-layout")).toBeVisible();
    await expect(p.locator(".deck-tag")).toHaveText(["喷火驼", "喷火驼"]);
  } finally {
    await a.close();
    await b.close();
  }
});

test("Armarouge, Tools and a resumed private Deduction Kit lead to a synchronized 250-damage Eruption", async ({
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
        CAMERUPT_TOKENS[i],
      );
    const p = await a.newPage(),
      q = await b.newPage();
    await q.goto("/");
    await p.goto("/");
    await expect(
      p.locator(".attacks button").first().locator(".cost-badge"),
    ).toHaveText(["火 ×1", "无色 ×1"]);
    await expect(
      p.locator(".attacks button").nth(1).locator(".cost-badge"),
    ).toHaveText(["火 ×2", "无色 ×1"]);
    await p.screenshot({ path: "test-results/attack-energy-cost.png" });
    const confirm = async () => {
      await p
        .getByRole("dialog")
        .getByRole("button", { name: /确认选择/ })
        .click();
    };
    await p.locator(".own .bench-row .pokemon-tile").click();
    await p.getByRole("button", { name: "使用送火", exact: true }).click();
    for (let i = 0; i < 3; i++) {
      await p.locator(".choice-grid button").first().click();
      await confirm();
    }
    await expect(p.locator(".own .active-row .energy")).toHaveCount(3);
    await p.getByRole("button", { name: "手牌 学习装置", exact: true }).click();
    await p.getByRole("button", { name: "使用这张卡牌", exact: true }).click();
    await p
      .locator(".choice-grid button")
      .filter({ hasText: "红莲铠骑" })
      .click();
    await confirm();
    const tool = p
      .locator(".own .bench-row")
      .getByLabel("已附加道具：学习装置", { exact: true });
    await expect(tool.locator("img")).toBeVisible();
    await p.getByRole("button", { name: "手牌 推理套装", exact: true }).click();
    await p.getByRole("button", { name: "使用这张卡牌", exact: true }).click();
    await expect(p.getByRole("dialog")).toContainText(
      "呆火驼、基本火能量、妮莫",
    );
    await expect(q.getByRole("dialog")).toHaveCount(0);
    const preview = p.getByRole("region", { name: "仅你可见的牌库顶部卡牌" });
    await expect(preview.locator("img")).toHaveCount(3);
    await expect(preview.locator("figcaption")).toHaveText([
      "第 1 张 · 呆火驼",
      "第 2 张 · 基本火能量",
      "第 3 张 · 妮莫",
    ]);
    await expect(q.locator(".choice-preview")).toHaveCount(0);
    await preview.getByRole("button", { name: "查看第 1 张 呆火驼" }).click();
    await expect(p.getByRole("dialog").last()).toContainText("高温爆破");
    await p.getByRole("button", { name: "关闭 ×", exact: true }).click();
    await p.reload();
    await expect(p.locator(".choice-preview img")).toHaveCount(3);
    await p.screenshot({ path: "test-results/deduction-preview.png" });
    await p.getByRole("button", { name: "按指定顺序放回牌库上方" }).click();
    await confirm();
    await p
      .locator(".choice-grid button")
      .filter({ hasText: "基本火能量" })
      .click();
    await confirm();
    await p.reload();
    await expect(p.getByRole("dialog")).toContainText("第2张");
    for (let i = 0; i < 2; i++) {
      await p.locator(".choice-grid button").first().click();
      await confirm();
    }
    await p.getByRole("button", { name: /^喷火 / }).click();
    await expect(p.locator(".opponent .active-row .hp")).toContainText("80");
    await expect(q.locator(".own .active-row .hp")).toContainText("80");
    await expect(p.getByRole("log")).toContainText("快龙ex 受到 250 伤害");
    await expect(q.getByRole("log")).toContainText("快龙ex 受到 250 伤害");
    await p.screenshot({ path: "test-results/camerupt-battle.png" });
  } finally {
    await a.close();
    await b.close();
  }
});

import { test, expect } from "@playwright/test";
import { OPENING_TOKENS } from "./tokens";

for (const chooser of [0, 1] as const)
  test(`opening coin reveals server chooser ${chooser} consistently, survives refresh and supports artwork fallback`, async ({
    browser,
  }) => {
    const a = await browser.newContext({
      reducedMotion: chooser ? "reduce" : "no-preference",
    });
    const b = await browser.newContext({
      reducedMotion: chooser ? "reduce" : "no-preference",
    });
    try {
      for (const [context, seat] of [
        [a, 0],
        [b, 1],
      ] as const) {
        await context.addInitScript(
          (token) => localStorage.setItem("ptcg.session.v1", token),
          OPENING_TOKENS[chooser][seat],
        );
        if (chooser)
          await context.route("**/coins/official-sheet-1.png", (route) =>
            route.abort(),
          );
        if (chooser)
          await context.route("**/backs/ptcg-standard.jpg", (route) =>
            route.abort(),
          );
      }
      const p = await a.newPage(),
        q = await b.newPage();
      await p.goto("/");
      await q.goto("/");
      const actor = chooser ? q : p,
        observer = chooser ? p : q;
      if (!chooser)
        await expect(
          actor.getByRole("button", { name: "我要先攻" }),
        ).toBeDisabled();
      for (const page of [p, q]) {
        const coin = page.locator(".opening-coin-stage");
        await expect(coin).toHaveAttribute(
          "data-result",
          chooser ? "tails" : "heads",
        );
        await expect(coin.locator(".coin-result")).toHaveText(
          `${chooser ? "开局乙" : "开局甲"} 获得选择权`,
        );
        await expect(page.getByRole("log")).toContainText(
          `${chooser ? "开局乙" : "开局甲"} 获得先后攻选择权`,
        );
      }
      await expect(
        actor.getByRole("button", { name: "我要后攻" }),
      ).toBeEnabled();
      await expect(
        observer.getByRole("button", { name: "我要先攻" }),
      ).toHaveCount(0);
      if (!chooser) {
        await expect(actor.locator(".coin-art img")).toHaveJSProperty(
          "naturalWidth",
          1700,
        );
        await actor.screenshot({ path: "test-results/opening-coin.png" });
      } else {
        await expect(
          actor.locator(".deck-pile .card-back-fallback"),
        ).toHaveCount(2);
        await expect(actor.locator(".coin-heads")).not.toHaveClass(/has-art/);
        await expect(actor.locator(".coin-heads")).toContainText("正面");
      }
      await actor.reload();
      await expect(
        actor.getByRole("heading", { name: "由你选择先后攻" }),
      ).toBeVisible();
      await expect(actor.locator(".opening-coin-overlay")).toHaveCount(0);
      await actor.getByRole("button", { name: "我要后攻" }).click();
      for (const page of [p, q]) {
        await expect(
          page.getByRole("heading", { name: "布置你的场地" }),
        ).toBeVisible();
        await expect(page.getByRole("log")).toContainText(
          `${chooser ? "开局甲" : "开局乙"} 先攻`,
        );
        await expect(page.locator(".opening-coin-overlay")).toHaveCount(0);
      }
    } finally {
      await a.close();
      await b.close();
    }
  });

import { test, expect } from "@playwright/test";
import { DAMAGE_TOKENS } from "./tokens";

test("both browsers show damage and knockout at the stable Pokémon position, without replay on refresh", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext({ reducedMotion: "reduce" });
  try {
    for (const [context, i] of [
      [a, 0],
      [b, 1],
    ] as const)
      await context.addInitScript(
        (token) => localStorage.setItem("ptcg.session.v1", token),
        DAMAGE_TOKENS[i],
      );
    const page = await a.newPage(),
      opponent = await b.newPage();
    await opponent.goto("/");
    await page.goto("/");
    await expect(page.locator(".game-layout")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /光子强念/ }).locator(".cost-badge"),
    ).toHaveText("超 ×2");
    const target = page.locator(".opponent .pokemon-tile.active");
    const uid = await target.getAttribute("data-pokemon-id");
    await page.getByRole("button", { name: /光子强念/ }).click();
    for (const p of [page, opponent]) {
      await expect(p.locator(".damage-number")).toHaveText("−70");
      await expect(p.locator(".hit-impact")).toHaveAttribute(
        "data-target",
        uid!,
      );
    }
    await expect(opponent.locator(".damage-number")).toHaveCSS(
      "animation-name",
      "none",
    );
    await page.screenshot({ path: "test-results/damage-animation.png" });
    await expect(page.locator(".hit-impact")).toHaveCount(0);
    await opponent.getByRole("button", { name: "结束回合" }).click();
    await expect(page.locator(".own.turn-active")).toBeVisible();
    await page.getByRole("button", { name: /光子强念/ }).click();
    await expect(page.locator(".damage-number")).toHaveText("昏厥");
    await expect(opponent.locator(".damage-number")).toHaveText("昏厥");
    await expect(
      page.locator(`.pokemon-tile[data-pokemon-id="${uid}"]`),
    ).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".game-layout")).toBeVisible();
    await expect(page.locator(".hit-impact")).toHaveCount(0);
  } finally {
    await a.close();
    await b.close();
  }
});

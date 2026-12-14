import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { CardDef } from "../../shared/types";

function backup() {
  const catalog: CardDef[] = JSON.parse(
    readFileSync(new URL("../../shared/cards.json", import.meta.url), "utf8"),
  );
  const entries = [
    { id: "014", quantity: 4 },
    { id: "PSY", quantity: 56 },
  ];
  const cards = entries.map(({ id }) => {
    const card = catalog.find((c) => c.id === id)!;
    return {
      id,
      name: card.name,
      language: "zh-CN",
      setCode: card.set,
      number: card.number,
      description: "完整卡牌资料",
    };
  });
  return { schemaVersion: 1, cards, decks: [{ name: "卡匣测试", entries }] };
}

test("卡匣直达收藏页，牌桌直接读取已保存卡组", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "卡匣", exact: true }).click();
  await expect(page).toHaveURL(/\/binder\/$/);
  await page.getByRole("link", { name: "牌桌", exact: true }).click();
  await page.getByRole("button", { name: "导入卡组" }).click();
  await expect(page.getByRole("dialog")).toContainText("登录卡匣");
  await expect(page.locator("input[type=file]")).toHaveCount(0);
});
test("缺失效果仅提交当前牌组，并展示 Codex 进度", async ({ page }) => {
  const data = backup();
  data.cards[0].setCode = "UNSUPPORTED";
  let job: {
    id: string;
    status: string;
    message: string;
    startedAt: string;
    updatedAt: string;
    files: string[];
  } | null = null;
  let submitted: unknown;
  await page.route("**/api/ai-cards", async (route) => {
    if (route.request().method() === "POST") {
      submitted = route.request().postDataJSON();
      job = {
        id: "test",
        status: "generating",
        message: "正在实现测试卡牌",
        startedAt: "",
        updatedAt: "",
        files: [],
      };
    }
    await route.fulfill({ json: { token: "test-token", job } });
  });
  await page.route("**/binder/api/play", (route) =>
    route.fulfill({
      json: { ...data, decks: [{ ...data.decks[0], id: "demo", missing: 60 }] },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "导入卡组", exact: true }).click();
  await page.getByRole("button", { name: /生成卡牌效果/ }).click();
  await expect(page.locator(".ai-card-status")).toContainText("AI 生成中");
  expect(submitted).toEqual(data);
  job = {
    ...job!,
    status: "complete",
    message: "自动加载中",
  };
  await expect(page.locator(".ai-card-status")).toContainText("等待加载");
  await expect(
    page.getByRole("button", { name: /生成卡牌效果/ }),
  ).toBeDisabled();
});

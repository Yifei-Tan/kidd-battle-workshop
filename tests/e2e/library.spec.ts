import { test, expect } from "@playwright/test";
test("卡匣实卡和缺牌均可导入并选入房间", async ({ page }) => {
  const api = page.request;
  const res = await api.post("/binder/api/register", {
    data: { username: "test" + Date.now(), password: "test123456" },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const headers = { "x-ptcg-token": (await res.json()).token };
  const cards = ["014", "PSY"].map((number, i) => ({
    number,
    id: "CSVH5C-" + number,
    setCode: "CSVH5C",
    name: i ? "基本超能量" : "天然雀",
    language: "zh-CN",
  }));
  const decks = [1, 2].map((n) => ({
    id: String(n),
    name: "练习" + n,
    notes: "",
    entries: cards.map((c, i) => ({ id: c.id, quantity: i ? 60 - n : n })),
  }));
  const collection = { "CSVH5C-014": 1, "CSVH5C-PSY": 59 };
  const state = async () => (await api.get("/binder/api/state")).json();
  const restore = await api.post("/binder/api/restore", {
    headers,
    data: {
      revision: (await state()).revision,
      backup: { schemaVersion: 1, cards, decks, collection },
    },
  });
  expect(restore.ok(), await restore.text()).toBeTruthy();
  await page.goto("/binder/#decks");
  await page
    .getByText("练习2", { exact: true })
    .first()
    .click({ timeout: 6000 });
  await page.getByText("保存并去对战").click();
  await expect(page.locator(".library")).toContainText("缺 1 张");
  await page.getByText("导入牌桌").first().click();
  await page.getByLabel("训练家昵称").fill("玩家");
  await page.getByRole("button", { name: "创建房间" }).click();
  await page.getByText("使用卡匣卡组 · 练习2").click();
  await expect(page.locator(".custom-deck-selection")).toContainText("练习2");
  expect((await state()).collection).toEqual(collection);
});

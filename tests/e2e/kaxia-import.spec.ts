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

test("imports before entering a room, keeps the draft and selects it in the lobby", async ({
  page,
}) => {
  const data = backup();
  const upload = () =>
    page
      .getByLabel("卡匣JSON备份")
      .setInputFiles({
        name: "kaxia.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
  await page.goto("/");
  await page.getByLabel("训练家昵称").fill("导入测试");
  await page.getByRole("button", { name: "导入卡组", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "导入卡组", exact: true });
  await expect(dialog).toBeVisible();
  await page.locator(".kaxia-import > summary").click();
  await upload();
  await expect(page.locator(".kaxia-import")).toContainText("校验通过");
  await page
    .getByRole("button", { name: "导入到牌表草稿", exact: true })
    .click();
  await expect(page.getByLabel("卡组名称", { exact: true })).toHaveValue(
    "卡匣测试",
  );
  await page
    .getByRole("button", { name: "校验并保存草稿", exact: true })
    .click();
  await expect(dialog).toContainText("草稿已保存");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel("训练家昵称")).toHaveValue("导入测试");
  await page.getByRole("button", { name: "创建房间" }).click();
  await page
    .getByRole("button", { name: "使用已导入草稿：卡匣测试", exact: true })
    .click();
  await expect(page.locator(".custom-deck-selection")).toHaveText(
    "已选择：卡匣测试",
  );
  await page.getByRole("button", { name: "导入卡组", exact: true }).click();
  data.cards[0].setCode = "UNSUPPORTED";
  await upload();
  await expect(page.locator(".kaxia-import")).toContainText(
    `暂不支持：${data.cards[0].name}`,
  );
  await expect(
    page.getByRole("button", { name: "导入到牌表草稿", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /AI实现缺失卡牌/ }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "导入卡组", exact: true }).click();
  await expect(page.getByLabel("卡组名称", { exact: true })).toHaveValue(
    "卡匣测试",
  );
  await expect(page.getByLabel("牌表", { exact: true })).toHaveValue(
    data.decks[0].entries.map((row) => `${row.id} ${row.quantity}`).join("\n"),
  );
});

test("starts AI from the home import dialog with only the selected deck and shows restart status", async ({
  page,
}) => {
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
  await page.goto("/");
  await page.getByRole("button", { name: "导入卡组", exact: true }).click();
  await page.locator(".kaxia-import > summary").click();
  await page
    .getByLabel("卡匣JSON备份")
    .setInputFiles({
      name: "kaxia.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  await page.getByRole("button", { name: /AI实现缺失卡牌/ }).click();
  await expect(page.locator(".ai-card-status")).toContainText("AI正在实现卡牌");
  expect(submitted).toEqual(data);
  job = {
    ...job!,
    status: "complete",
    message: "已写入工程，请重新启动牌桌服务",
  };
  await expect(page.locator(".ai-card-status")).toContainText("等待重启");
  await expect(
    page.getByRole("button", { name: /AI实现缺失卡牌/ }),
  ).toBeDisabled();
});

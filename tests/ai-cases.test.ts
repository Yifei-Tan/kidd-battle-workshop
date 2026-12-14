import { expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { readFileSync } from "node:fs";

const snapshot = {
  revision: 1,
  collection: { "T-001": 1 },
  decks: [
    { id: "deck", name: "原牌组", entries: [{ id: "T-002", quantity: 1 }] },
  ],
  cards: ["T-001", "T-002"].map((id, i) => ({
    id,
    name: "测试卡" + i,
    language: "zh-CN",
    category: "Pokemon",
    description: "测试卡文" + i,
  })),
};
for (const [moduleName, method, title] of [
  ["ai-deck", "generateAIDeck", "卡匣 AI 组卡"],
  ["ai-substitution", "generateAIDeckSubstitution", "卡匣 AI 换牌"],
]) {
  it(title + "在任务数据前提交完整历史案例", async () => {
    const lib = await import("../binder/lib/" + moduleName + ".mjs");
    let prompt = "";
    function run() {
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      child.stdin.setEncoding("utf8");
      child.stdin.on("data", (chunk) => {
        prompt += chunk;
      });
      child.stdin.on("end", () => child.emit("close", 1));
      return child;
    }
    const task = lib[method](snapshot, { deckId: "deck" }, run);
    await expect(task.promise).rejects.toThrow("CLI生成失败");
    expect(prompt).toMatch(/^开始生成前，必须优先完整阅读/);
    expect(prompt).toContain(title);
    expect(prompt).toContain(readFileSync("binder/ai-cases.md", "utf8").trim());
    expect(prompt.indexOf("【历史案例结束】")).toBeLessThan(
      prompt.indexOf("测试卡文"),
    );
    expect(task.progress.logs[0].message).toContain("已读取历史失败案例");
  });
}

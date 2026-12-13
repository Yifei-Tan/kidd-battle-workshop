import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  AICardJobs,
  applyFileEdits,
  installPendingAIBundle,
  runProcess,
  validateCardAdditions,
  validatePatch,
} from "../server/ai-cards";
import { CARDS } from "../shared/catalog";

const temp: string[] = [];
afterEach(async () => {
  for (const path of temp.splice(0))
    await rm(path, { recursive: true, force: true });
});
const added = {
  ...CARDS["014"],
  id: "ai-fixture",
  name: "测试宝可梦",
  set: "TEST",
  number: "001",
  image: "",
  sourceImage: "",
};
function input() {
  return {
    schemaVersion: 1,
    cards: [
      {
        id: "TEST-001",
        name: added.name,
        setCode: "TEST",
        number: "001",
        language: "zh-CN",
        category: "Pokemon",
        description: "基础宝可梦，HP70。啄，1个无色，20伤害。",
      },
      {
        id: "PSY",
        name: CARDS.PSY.name,
        setCode: CARDS.PSY.set,
        number: CARDS.PSY.number,
        language: "zh-CN",
      },
    ],
    decks: [
      {
        name: "自动实现测试",
        entries: [
          { id: "TEST-001", quantity: 4 },
          { id: "PSY", quantity: 56 },
        ],
      },
    ],
  };
}
function patch() {
  return {
    summary: "实现测试宝可梦",
    blocked: [],
    files: [
      {
        path: "shared/cards.json",
        edits: [{ search: "[]", replace: JSON.stringify([added]) }],
      },
      {
        path: "shared/ai-supported-cards.json",
        edits: [{ search: "[]", replace: '["ai-fixture"]' }],
      },
      {
        path: "tests/ai-cards-fixture.test.ts",
        edits: [
          { search: "", replace: "// ai-fixture: applyAction behavior test" },
        ],
      },
    ],
  };
}
async function project() {
  const root = await mkdtemp(join(tmpdir(), "ptcg-ai-cards-test-"));
  temp.push(root);
  for (const dir of [
    "shared",
    "src",
    "server",
    "tests",
    "scripts",
    "public",
    "node_modules",
  ])
    await mkdir(join(root, dir));
  for (const path of [
    "types.ts",
    "catalog.ts",
    "engine.ts",
    "card-rules.ts",
    "custom-deck.ts",
  ])
    await writeFile(join(root, "shared", path), "// original");
  await writeFile(join(root, "shared/cards.json"), "[]");
  await writeFile(join(root, "shared/ai-supported-cards.json"), "[]");
  await writeFile(join(root, "tests/helpers.ts"), "// helpers");
  return root;
}
async function wait(job: { status: string }) {
  await vi.waitFor(() =>
    expect(["complete", "failed", "cancelled"]).toContain(job.status),
  );
}
it("only permits bounded card/engine changes and new behavior tests", () => {
  expect(validatePatch(patch()).files).toHaveLength(3);
  expect(() =>
    validatePatch({ ...patch(), blocked: ["缺少招式能耗"] }),
  ).toThrow("缺少招式能耗");
  for (const path of [
    "../server/index.ts",
    "server/index.ts",
    "package.json",
    "tests/engine.test.ts",
  ]) {
    const p = patch();
    p.files[0].path = path;
    expect(() => validatePatch(p)).toThrow("不允许");
  }
  const p = patch();
  p.files[2].edits[0].replace = "no behavior test";
  expect(() => validatePatch(p)).toThrow("对战行为测试");
});
it("applies exact edits and rejects ambiguous changes or replacement of existing files", () => {
  expect(applyFileEdits("abc", [{ search: "b", replace: "xy" }])).toBe("axyc");
  expect(() => applyFileEdits("aaa", [{ search: "a", replace: "b" }])).toThrow(
    "不唯一",
  );
  expect(() => applyFileEdits("abc", [{ search: "", replace: "b" }])).toThrow(
    "不唯一",
  );
  expect(() =>
    applyFileEdits(undefined, [{ search: "abc", replace: "b" }]),
  ).toThrow("新文件");
});
it("preserves old card definitions and requires registered, tested additions", () => {
  const previous = JSON.stringify([CARDS["014"]]);
  const next = JSON.stringify([CARDS["014"], added]);
  expect(() =>
    validateCardAdditions(previous, next, "[]", '["ai-fixture"]', patch()),
  ).not.toThrow();
  expect(() =>
    validateCardAdditions(
      previous,
      JSON.stringify([added]),
      "[]",
      '["ai-fixture"]',
      patch(),
    ),
  ).toThrow("已有卡牌");
  expect(() =>
    validateCardAdditions(previous, next, "[]", "[]", patch()),
  ).toThrow("缺少支持登记");
});
it("writes verified files, keeps originals and installs the verified bundle on restart", async () => {
  const root = await project();
  const commands: string[][] = [];
  const runner: typeof runProcess = async (_cmd, args, cwd) => {
    commands.push(args);
    if (args[0] === "exec")
      await writeFile(
        args[args.indexOf("--output-last-message") + 1],
        JSON.stringify(patch()),
      );
    if (args.includes("build")) {
      await mkdir(join(cwd, "dist"));
      await writeFile(join(cwd, "dist/index.html"), "verified bundle");
    }
    return "ok";
  };
  const manager = new AICardJobs(root, runner),
    job = manager.start(input());
  expect(() => manager.start(input())).toThrow("正在运行");
  await wait(job);
  expect(job.status).toBe("complete");
  expect(
    commands.some((args) => args[0] === "node_modules/vitest/vitest.mjs"),
  ).toBe(true);
  expect(commands.some((args) => args.includes("--noEmit"))).toBe(true);
  expect(await readFile(join(root, "shared/cards.json"), "utf8")).toContain(
    "ai-fixture",
  );
  expect(
    await readFile(
      join(root, "data/ai-card-jobs", job.id, "original/shared/cards.json"),
      "utf8",
    ),
  ).toBe("[]");
  expect(() => manager.start(input())).toThrow("重启");
  await installPendingAIBundle(root);
  expect(await readFile(join(root, "dist/index.html"), "utf8")).toBe(
    "verified bundle",
  );
  await expect(
    readFile(join(root, "data/ai-cards-pending.json")),
  ).rejects.toThrow();
});
it("leaves working source untouched when verification fails", async () => {
  const root = await project();
  const runner: typeof runProcess = async (_cmd, args) => {
    if (args[0] === "exec")
      await writeFile(
        args[args.indexOf("--output-last-message") + 1],
        JSON.stringify(patch()),
      );
    else throw Error("新增效果测试失败");
    return "";
  };
  const manager = new AICardJobs(root, runner),
    job = manager.start(input());
  await wait(job);
  expect(job.status).toBe("failed");
  expect(job.message).toContain("测试失败");
  expect(await readFile(join(root, "shared/cards.json"), "utf8")).toBe("[]");
  await expect(
    readFile(join(root, "data/ai-cards-pending.json")),
  ).rejects.toThrow();
});
it("does not overwrite edits made while AI generation is running", async () => {
  const root = await project();
  const runner: typeof runProcess = async (_cmd, args) => {
    if (args[0] === "exec") {
      await writeFile(
        args[args.indexOf("--output-last-message") + 1],
        JSON.stringify(patch()),
      );
      await writeFile(join(root, "shared/engine.ts"), "user change");
    }
    return "";
  };
  const job = new AICardJobs(root, runner).start(input());
  await wait(job);
  expect(job.status).toBe("failed");
  expect(job.message).toContain("工程已被修改");
  expect(await readFile(join(root, "shared/engine.ts"), "utf8")).toBe(
    "user change",
  );
  expect(await readFile(join(root, "shared/cards.json"), "utf8")).toBe("[]");
});
it("blocks incomplete card text and cancels a running job", async () => {
  const root = await project();
  const runner: typeof runProcess = async (_cmd, _args, _cwd, signal) => {
    await new Promise<void>((_done, reject) => {
      if (signal.aborted) reject(Error("取消"));
      else
        signal.addEventListener("abort", () => reject(Error("取消")), {
          once: true,
        });
    });
    return "";
  };
  const manager = new AICardJobs(root, runner),
    data = input();
  data.cards[0].description = "";
  expect(() => manager.start(data)).toThrow("补全");
  const job = manager.start(input());
  manager.cancel();
  await wait(job);
  expect(job.status).toBe("cancelled");
  expect(await readFile(join(root, "shared/cards.json"), "utf8")).toBe("[]");
});
it("runs commands without a shell and enforces cancellation and timeouts", async () => {
  const control = new AbortController();
  await expect(
    runProcess(
      process.execPath,
      ["-e", "process.stdin.pipe(process.stdout)"],
      resolve("."),
      control.signal,
      "literal $(data)",
    ),
  ).resolves.toContain("literal $(data)");
  await expect(
    runProcess(
      process.execPath,
      ["-e", "setInterval(()=>{},1000)"],
      resolve("."),
      control.signal,
      undefined,
      50,
    ),
  ).rejects.toThrow("超时");
});

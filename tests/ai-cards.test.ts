import { prepareCards } from "../server/card-data";
import { parseKaxiaBackup } from "../shared/kaxia-import";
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
        pokemonAttr: {
          hp: 70,
          energyType: "P",
          stage: "Basic",
          weakness: null,
          resistance: null,
          retreatCost: 0,
          evolvesFrom: "",
          ability: [],
          attack: [{ name: "啄", cost: "C", damage: "20", text: "" }],
        },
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
  for (const file of [
    "kaxia-cards.json",
    "kaxia-decks.json",
    "master-decks.json",
  ])
    await writeFile(join(root, "shared", file), "[]");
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
  await mkdir(join(root, "docs/sources"), { recursive: true });
  await writeFile(join(root, "docs/sources/kaxia-decks.json"), "fixture");
  const commands: string[][] = [];
  let sent = "";
  const runner: typeof runProcess = async (
    _cmd,
    args,
    cwd,
    _signal,
    prompt,
  ) => {
    if (args[0] === "exec") {
      sent = prompt ?? "";
      expect(args[args.indexOf("--model") + 1]).toBe("gpt-6.3-astra");
      expect(args[args.indexOf("-c") + 1]).toBe(
        'model_reasoning_effort="high"',
      );
    }
    if (args[0] === "node_modules/vitest/vitest.mjs")
      expect(
        await readFile(join(cwd, "docs/sources/kaxia-decks.json"), "utf8"),
      ).toBe("fixture");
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
  expect(sent).toMatch(/^开始生成前，必须优先完整阅读/);
  expect(sent).toContain("牌桌卡牌效果生成");
  expect(sent).toContain((await readFile("binder/ai-cases.md", "utf8")).trim());
  expect(sent.indexOf("【历史案例结束】")).toBeLessThan(
    sent.indexOf("输入卡组："),
  );
  for (const key of [
    "shared/kaxia-cards.json",
    "shared/kaxia-decks.json",
    "shared/master-decks.json",
    "pokemonAttr",
    '"missingIds":["TEST-001"]',
  ])
    expect(sent).toContain(key);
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

it("backfills old descriptions by printing, preserving free retreat and null modifiers", async () => {
  const data = input();
  const full = data.cards[0];
  const old = JSON.parse(JSON.stringify(data));
  delete old.cards[0].pokemonAttr;
  const [preview] = parseKaxiaBackup(JSON.stringify(old));
  const lookup = vi.fn(async () => full);
  const signal = new AbortController().signal;
  const prepared = await prepareCards(preview, signal, () => {}, lookup);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledWith("TEST 001");
  expect(prepared.cards[0].pokemonAttr).toEqual(full.pokemonAttr);
  expect(prepared.missingIds).toEqual(["TEST-001"]);
  await prepareCards(
    parseKaxiaBackup(JSON.stringify(prepared))[0],
    signal,
    () => {},
    lookup,
  );
  expect(lookup).toHaveBeenCalledTimes(1);
  await expect(
    prepareCards(
      preview,
      signal,
      () => {},
      async () => ({ ...full, id: "OTHER-001" }),
    ),
  ).rejects.toThrow("不匹配");
  await expect(
    prepareCards(
      preview,
      signal,
      () => {},
      async () => ({ ...full, pokemonAttr: {} }),
    ),
  ).rejects.toThrow("尚未调用 Codex");
});

it("registers existing printings with tests, without allowing changes to their definitions", () => {
  const original = JSON.stringify([CARDS["h6-031"]]);
  const reordered = JSON.stringify([
    Object.fromEntries(Object.entries(CARDS["h6-031"]).reverse()),
  ]);
  const p = patch();
  p.files.shift();
  p.files[0].edits[0].replace = '["h6-031"]';
  p.files[1].edits[0].replace = p.files[1].edits[0].replace.replaceAll(
    "ai-fixture",
    "h6-031",
  );
  validatePatch(p);
  expect(() =>
    validateCardAdditions(original, reordered, "[]", '["h6-031"]', p),
  ).not.toThrow();
  expect(() =>
    validateCardAdditions(
      original,
      JSON.stringify([{ ...CARDS["h6-031"], ruleId: "035" }]),
      "[]",
      '["h6-031"]',
      p,
    ),
  ).toThrow(/h6-031.*ruleId/);
  expect(() =>
    validateCardAdditions(original, original, "[]", '["h6-031"]', patch()),
  ).toThrow("缺少对战行为测试");
});

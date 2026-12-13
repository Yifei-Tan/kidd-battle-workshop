import { expect, it } from "vitest";
import { CARDS, DECKS } from "../shared/catalog";
import { parseKaxiaBackup } from "../shared/kaxia-import";

function backup() {
  const cards = DECKS.mewtwo.cards.map(([id]) => {
    const c = CARDS[id];
    return {
      id,
      name: c.name,
      setCode: c.set,
      number: c.number,
      language: "zh-CN",
    };
  });
  const entries = DECKS.mewtwo.cards.map(([id, quantity]) => ({
    id,
    quantity,
  }));
  return { schemaVersion: 1, cards, decks: [{ name: "卡匣超梦", entries }] };
}

it("imports exact set/number identities and validates the full deck", () => {
  const data = backup();
  const first = data.cards[0];
  first.setCode = first.setCode.toLowerCase();
  first.number = String(Number(first.number.split("/")[0]));
  const [preview] = parseKaxiaBackup("\uFEFF" + JSON.stringify(data));
  expect(preview.errors).toEqual([]);
  expect(preview.total).toBe(60);
  expect(preview.deck).toEqual({ name: "卡匣超梦", cards: DECKS.mewtwo.cards });
});

it("accepts other basic energy printings and merges duplicate rows", () => {
  const data = backup();
  data.cards.find((c) => c.id === "PSY")!.setCode = "CSVE1C";
  const row = data.decks[0].entries[0];
  row.quantity -= 1;
  data.decks[0].entries.push({ id: row.id, quantity: 1 });
  const [preview] = parseKaxiaBackup(JSON.stringify(data));
  expect(preview.deck?.cards.reduce((n, [, q]) => n + q, 0)).toBe(60);
  expect(preview.deck?.cards.filter(([id]) => id === row.id)).toHaveLength(1);
  expect(preview.errors).toEqual([]);
});

it("reports all unsupported printings without same-name substitution", () => {
  const data = backup();
  data.cards[0].setCode = "UNSUPPORTED";
  data.cards[1].setCode = "UNSUPPORTED";
  const [preview] = parseKaxiaBackup(JSON.stringify(data));
  expect(preview.deck).toBeUndefined();
  expect(preview.errors).toHaveLength(2);
  expect(preview.errors[0]).toContain(data.cards[0].name);
  expect(preview.errors[1]).toContain(data.cards[1].name);
});

it("checks legality independently for each deck", () => {
  const data = backup();
  data.decks.push({ name: "错误牌表", entries: [{ id: "PSY", quantity: 60 }] });
  const previews = parseKaxiaBackup(JSON.stringify(data));
  expect(previews[0].deck).toBeDefined();
  expect(previews[1].errors.join()).toContain("基础宝可梦");
  data.decks[1].entries = [
    { id: data.cards[0].id, quantity: 5 },
    { id: "PSY", quantity: 55 },
  ];
  expect(parseKaxiaBackup(JSON.stringify(data))[1].errors.join()).toContain(
    "最多4张",
  );
  data.decks[1].entries = [{ id: "PSY", quantity: 1 }];
  expect(parseKaxiaBackup(JSON.stringify(data))[1].errors.join()).toContain(
    "当前1张",
  );
});

it("rejects missing references, non-Chinese cards and invalid quantities", () => {
  const data = backup();
  data.cards[0].language = "ja";
  data.decks[0].entries.push({ id: "unknown", quantity: 1 });
  data.decks[0].entries.push({ id: "PSY", quantity: -1 });
  const [preview] = parseKaxiaBackup(JSON.stringify(data));
  expect(preview.deck).toBeUndefined();
  expect(preview.errors.join()).toContain("暂不支持");
  expect(preview.errors.join()).toContain("缺少卡牌资料");
  expect(preview.errors.join()).toContain("数量");
});

it("rejects malformed backups and handles empty backups", () => {
  expect(() => parseKaxiaBackup("not json")).toThrow("JSON");
  expect(() => parseKaxiaBackup('{"schemaVersion":2}')).toThrow("版本");
  expect(parseKaxiaBackup('{"schemaVersion":1,"cards":[],"decks":[]}')).toEqual(
    [],
  );
  const data = backup();
  data.cards.push(data.cards[0]);
  expect(() => parseKaxiaBackup(JSON.stringify(data))).toThrow("重复");
  expect(() =>
    parseKaxiaBackup(JSON.stringify({ ...backup(), decks: [null] })),
  ).toThrow("卡组格式");
});

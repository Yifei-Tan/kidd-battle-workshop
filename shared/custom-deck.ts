import { CARDS, DECKS } from "./catalog";
import type { CustomDeck } from "./types";
import aiSupportedCards from "./ai-supported-cards.json";
export const supportedCards = new Set([
  ...Object.values(DECKS).flatMap((d) => d.cards.map(([id]) => id)),
  ...aiSupportedCards,
]);
export function validateCustomDeck(value: unknown): CustomDeck {
  const d = value as CustomDeck;
  if (
    !d ||
    typeof d.name !== "string" ||
    !d.name.trim() ||
    d.name.trim().length > 30 ||
    !Array.isArray(d.cards) ||
    d.cards.length > 60
  )
    throw Error("请输入卡组名称（最多30字）和牌表");
  const counts = new Map<string, number>();
  for (const row of d.cards) {
    if (!Array.isArray(row) || row.length !== 2) throw Error("牌表格式错误");
    const [id, count] = row;
    if (
      !supportedCards.has(id) ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 60
    )
      throw Error("卡牌不受支持或数量无效：" + id);
    counts.set(id, (counts.get(id) ?? 0) + count);
  }
  const names = new Map<string, number>();
  let aceSpecs = 0;
  let total = 0,
    basic = false;
  for (const [id, n] of counts) {
    const c = CARDS[id];
    total += n;
    if (c.aceSpec || ["顶尖捕捉器", "新冲天能量"].includes(c.name))
      aceSpecs += n;
    basic ||= c.kind === "pokemon" && c.stage === 0;
    if (c.kind !== "energy" || c.special)
      names.set(c.name, (names.get(c.name) ?? 0) + n);
  }
  if (aceSpecs > 1) throw Error("卡组最多只能放1张ACE SPEC卡牌");
  if (total !== 60) throw Error(`卡组必须为60张，当前${total}张`);
  for (const [name, n] of names) if (n > 4) throw Error(name + "同名卡最多4张");
  if (!basic) throw Error("至少需要1张基础宝可梦");
  return { name: d.name.trim(), cards: [...counts] };
}
export function parseDeckText(name: string, text: string): CustomDeck {
  const cards: [string, number][] = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line) => {
      const match = line.trim().match(/^(.+?)\s+[x×]?\s*(\d+)$/);
      if (!match) throw Error("每行请输入：卡牌名称或编号 数量：" + line);
      const key = match[1].trim();
      const found = [...supportedCards].filter(
        (id) => id === key || CARDS[id].name === key,
      );
      const id = supportedCards.has(key)
        ? key
        : found.length === 1
          ? found[0]
          : null;
      if (!id) throw Error("卡名不存在或有多个版本，请使用编号：" + key);
      return [id, Number(match[2])];
    });
  return validateCustomDeck({ name, cards });
}

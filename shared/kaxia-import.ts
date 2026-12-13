import { CARDS } from "./catalog";
import { supportedCards, validateCustomDeck } from "./custom-deck";
import type { CustomDeck } from "./types";

export type KaxiaDeckPreview = {
  name: string;
  total: number;
  errors: string[];
  missingCards: SourceCard[];
  sourceCards: SourceCard[];
  source: { name: string; entries: { id: string; quantity: number }[] };
  deck?: CustomDeck;
};

export type SourceCard = {
  id: string;
  name: string;
  setCode: string;
  number: string;
  language: string;
  description?: string;
  category?: string;
  summaryOnly?: boolean;
  [key: string]: unknown;
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function identity(set: string, number: string) {
  const front = number.normalize("NFKC").trim().split("/")[0];
  const normalized = /^\d+$/.test(front) ? front.padStart(3, "0") : front;
  return `${set.trim()}-${normalized}`.toUpperCase();
}

// Read only the cards and deck lists; collection/price data is not imported.
export function parseKaxiaBackup(text: string): KaxiaDeckPreview[] {
  if (text.length > 16 * 1024 * 1024) throw Error("备份文件不能超过16 MB");
  let backup: unknown;
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("无法读取JSON，请选择卡匣「备份与恢复」导出的备份文件");
  }
  if (
    !record(backup) ||
    backup.schemaVersion !== 1 ||
    !Array.isArray(backup.cards) ||
    !Array.isArray(backup.decks) ||
    backup.cards.length > 30000 ||
    backup.decks.length > 1000
  )
    throw Error("不支持的卡匣备份格式或版本");

  const sourceCards = new Map<string, SourceCard>();
  for (const card of backup.cards) {
    if (
      !record(card) ||
      !["id", "name", "setCode", "number", "language"].every(
        (key) => typeof card[key] === "string" && !!card[key].trim(),
      ) ||
      sourceCards.has(card.id as string)
    )
      throw Error("备份包含无效或重复的卡牌资料");
    sourceCards.set(card.id as string, card as SourceCard);
  }
  const exact = new Map<string, string>();
  const basicEnergy = new Map<string, string>();
  for (const id of supportedCards) {
    const card = CARDS[id];
    exact.set(identity(card.set, card.number), id);
    if (card.kind === "energy" && !card.special) basicEnergy.set(card.name, id);
  }

  return backup.decks.map((source, index) => {
    if (
      !record(source) ||
      typeof source.name !== "string" ||
      !source.name.trim() ||
      !Array.isArray(source.entries) ||
      source.entries.length > 500
    )
      throw Error(`第${index + 1}套卡组格式错误`);
    const preview: KaxiaDeckPreview = {
      name: source.name,
      total: 0,
      errors: [],
      missingCards: [],
      sourceCards: [],
      source: { name: source.name, entries: [] },
    };
    const cards: [string, number][] = [];
    for (const entry of source.entries) {
      if (
        !record(entry) ||
        typeof entry.id !== "string" ||
        typeof entry.quantity !== "number" ||
        !Number.isInteger(entry.quantity) ||
        entry.quantity < 1 ||
        entry.quantity > 9999
      ) {
        preview.errors.push("牌表含无效的卡牌编号或数量");
        continue;
      }
      preview.total += entry.quantity;
      preview.source.entries.push({ id: entry.id, quantity: entry.quantity });
      const card = sourceCards.get(entry.id);
      if (!card) {
        preview.errors.push(`缺少卡牌资料：${entry.id}`);
        continue;
      }
      if (!preview.sourceCards.some((c) => c.id === card.id))
        preview.sourceCards.push(card);
      // Basic energy printings share the same rules. Other cards require the
      // exact set/number so a same-name Pokémon never acquires different moves.
      const id =
        card.language === "zh-CN"
          ? (exact.get(identity(card.setCode, card.number)) ??
            basicEnergy.get(card.name))
          : undefined;
      if (!id) {
        if (!preview.missingCards.some((c) => c.id === card.id))
          preview.missingCards.push(card);
        preview.errors.push(
          `暂不支持：${card.name}（${card.setCode} ${card.number}）×${entry.quantity}`,
        );
      } else {
        cards.push([id, entry.quantity]);
      }
    }
    if (preview.total !== 60)
      preview.errors.push(`卡组必须为60张，当前${preview.total}张`);
    if (!preview.errors.length) {
      try {
        preview.deck = validateCustomDeck({ name: source.name, cards });
      } catch (error) {
        preview.errors.push((error as Error).message);
      }
    }
    return preview;
  });
}

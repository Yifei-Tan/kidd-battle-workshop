import raw from "./cards.json";
import kaxiaCards from "./kaxia-cards.json";
import kaxiaDecks from "./kaxia-decks.json";
import masterDecks from "./master-decks.json";
import type { Card, CardDef, DeckId, Pokemon } from "./types";
export const CARDS = Object.fromEntries(
  ([...raw, ...kaxiaCards] as CardDef[]).map((c) => [c.id, c]),
) as Record<string, CardDef>;
export const DECKS: Record<
  DeckId,
  {
    name: string;
    description: string;
    cover: string;
    cards: [string, number][];
  }
> = {
  ...(kaxiaDecks as Record<
    "cynthiaKaxia" | "dragapultDusknoir",
    {
      name: string;
      description: string;
      cover: string;
      cards: [string, number][];
    }
  >),
  ...(masterDecks as Record<
    "ragingbolt" | "dragapult" | "gholdengo",
    {
      name: string;
      description: string;
      cover: string;
      cards: [string, number][];
    }
  >),
  mewtwo: {
    name: "超梦 ex",
    cover: "012",
    description: "以太感知 · 超能量加速 · 光子强念",
    cards: [
      ["012", 2],
      ["014", 3],
      ["015", 2],
      ["016", 2],
      ["017", 1],
      ["018", 1],
      ["019", 1],
      ["020", 1],
      ["025", 2],
      ["034", 2],
      ["035", 2],
      ["040", 1],
      ["041", 4],
      ["042", 3],
      ["044", 2],
      ["045", 2],
      ["049", 1],
      ["052", 3],
      ["053", 4],
      ["054", 2],
      ["055", 2],
      ["058", 1],
      ["PSY", 16],
    ],
  },
  dragonite: {
    name: "快龙 ex",
    cover: "023",
    description: "逐阶进化 · 流星破坏 · 回复续航",
    cards: [
      ["010", 1],
      ["011", 1],
      ["013", 1],
      ["021", 4],
      ["022", 3],
      ["023", 2],
      ["024", 1],
      ["029", 1],
      ["033", 1],
      ["036", 1],
      ["037", 3],
      ["040", 1],
      ["041", 4],
      ["042", 3],
      ["044", 2],
      ["045", 2],
      ["048", 2],
      ["047", 1],
      ["049", 1],
      ["052", 3],
      ["053", 4],
      ["054", 2],
      ["WAT", 8],
      ["LIG", 8],
    ],
  },
  camerupt: {
    name: "喷火驼",
    cover: "006",
    description: "牌库排序 · 送火加速 · 喷火爆发",
    cards: [
      ["004", 1],
      ["005", 4],
      ["006", 4],
      ["007", 2],
      ["008", 2],
      ["009", 1],
      ["032", 1],
      ["039", 2],
      ["040", 1],
      ["041", 4],
      ["042", 3],
      ["044", 2],
      ["045", 2],
      ["046", 2],
      ["049", 1],
      ["050", 2],
      ["052", 3],
      ["053", 4],
      ["054", 2],
      ["057", 1],
      ["FIR", 16],
    ],
  },
  sinistcha: {
    name: "来悲粗茶",
    cover: "002",
    description: "咒术水滴 · 漏洞涡轮 · 泼洒热茶",
    cards: [
      ["001", 3],
      ["002", 3],
      ["003", 1],
      ["026", 2],
      ["027", 2],
      ["028", 2],
      ["030", 1],
      ["031", 1],
      ["038", 2],
      ["040", 1],
      ["041", 4],
      ["042", 3],
      ["043", 2],
      ["044", 2],
      ["045", 2],
      ["049", 1],
      ["051", 2],
      ["052", 3],
      ["053", 4],
      ["054", 2],
      ["056", 1],
      ["GRA", 16],
    ],
  },
  espeon30: {
    name: "太阳伊布 ex · 30周年",
    cover: "30-014",
    description: "呼朋引伴 · 能量馈赠 · 日光打击",
    cards: [
      ["30-001", 1],
      ["30-002", 2],
      ["30-003", 2],
      ["30-004", 2],
      ["30-005", 2],
      ["30-006", 2],
      ["30-011", 1],
      ["30-012", 2],
      ["30-013", 1],
      ["30-014", 2],
      ["30-016", 1],
      ["30-024", 1],
      ["30-025", 2],
      ["30-028", 1],
      ["30-030", 2],
      ["30-031", 2],
      ["30-032", 2],
      ["30-033", 2],
      ["30-034", 2],
      ["30-035", 1],
      ["30-036", 4],
      ["30-037", 1],
      ["30-038", 1],
      ["30-040", 3],
      ["30-GRA", 5],
      ["30-FIR", 5],
      ["30-PSY", 8],
    ],
  },
  umbreon30: {
    name: "月亮伊布 ex · 30周年",
    cover: "30-017",
    description: "电气子弹 · 夜之小径 · 月光之爪",
    cards: [
      ["30-007", 2],
      ["30-008", 2],
      ["30-009", 2],
      ["30-010", 1],
      ["30-015", 1],
      ["30-017", 2],
      ["30-018", 1],
      ["30-019", 2],
      ["30-020", 1],
      ["30-021", 2],
      ["30-022", 1],
      ["30-023", 1],
      ["30-026", 2],
      ["30-027", 1],
      ["30-029", 1],
      ["30-030", 2],
      ["30-031", 2],
      ["30-032", 2],
      ["30-033", 2],
      ["30-034", 2],
      ["30-035", 1],
      ["30-036", 4],
      ["30-037", 1],
      ["30-039", 1],
      ["30-040", 3],
      ["30-LIG", 5],
      ["30-PSY", 5],
      ["30-DAR", 8],
    ],
  },
};
export const def = (c: Card) => CARDS[c.def];
export const top = (p: Pokemon) => def(p.cards[p.cards.length - 1]);
export const TYPE_NAMES: Record<string, string> = {
  "1": "草",
  "2": "火",
  "3": "水",
  "4": "雷",
  "5": "超",
  "6": "斗",
  "7": "恶",
  "8": "钢",
  "9": "妖",
  "10": "龙",
  "11": "无",
};
export const board = (p: { active: Pokemon | null; bench: Pokemon[] }) => [
  ...(p.active ? [p.active] : []),
  ...p.bench,
];
for (const deck of Object.values(DECKS)) {
  if (deck.cards.reduce((n, [, count]) => n + count, 0) !== 60)
    throw Error("卡组必须是60张");
  for (const [id] of deck.cards) if (!CARDS[id]) throw Error("缺少卡牌 " + id);
}

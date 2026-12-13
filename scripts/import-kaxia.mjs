// Rebuild the two user-selected decks from the saved Kaxia lists and exact CHS printings.
import { readFileSync, writeFileSync } from "node:fs";
const backup = JSON.parse(
  readFileSync("docs/sources/kaxia-decks.json", "utf8"),
);
const details = JSON.parse(
  readFileSync("docs/sources/kaxia-card-details.json", "utf8"),
);
const existing = JSON.parse(readFileSync("shared/cards.json", "utf8"));
const key = (c) => `${c.set.toUpperCase()}-${c.number.split("/")[0]}`;
const identities = new Map(existing.map((c) => [key(c), c.id]));
const aliases = {
  "CSV8C-094": "m2b-002",
  "CSV8C-135": "m2b-004",
  "CSV8C-157": "m2b-005",
  "CSV8C-158": "m2b-006",
  "CSV8C-159": "m2b-007",
  "CSV5C-022": "009",
  "CSV1C-127": "m2b-034",
  "CSV5C-119": "m2b-022",
  "30THC-101": "042",
  "30THC-102": "30-031",
  "CSV1C-109": "040",
  "CSV1C-121": "054",
  "CSVH1C-035": "036",
  "CSV9C-196": "m2a-025",
  "CSV8C-183": "m2b-018",
  "CSV7C-177": "m2b-013",
  "CSV6C-114": "m2b-011",
  "CSV3C-123": "m2b-026",
  "CSV2C-127": "m2b-031",
  "CSV1C-123": "m2b-029",
};
const evolutions = {
  "CSV10C-005": "竹兰的毒蔷薇",
  "CSV10C-112": "竹兰的圆陆鲨",
  "CSV10C-113": "竹兰的尖牙陆鲨",
  "CSV8C-082": "夜巡灵",
  "CSV8C-083": "彷徨夜灵",
  "CSV8C-158": "多龙梅西亚",
  "CSV8C-159": "多龙奇",
};
const clean = (x) => (!x || x === "none" ? "" : x);
const cards = [];
for (const source of backup.cards) {
  if (source.category === "Basic Energy") {
    const match = existing.find(
      (c) => c.name === source.name && c.kind === "energy" && !c.special,
    );
    if (!match) throw Error(`Missing energy: ${source.id}`);
    identities.set(source.id, match.id);
    continue;
  }
  if (identities.has(source.id)) continue;
  const entry = details[source.id],
    d = entry.details,
    id = `kx-${source.id}`;
  const card = {
    id,
    number: d.collectionNumber,
    name: d.cardName,
    set: d.commodityCode,
    mark: d.regulationMarkText,
    kind:
      d.cardType === "1"
        ? "pokemon"
        : d.cardType === "2"
          ? "trainer"
          : "energy",
    text: clean(d.ruleText),
    image: `/cards/${id}.png`,
    sourceImage: `https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/c3b6ac6ef803aad9d60e44d058359addf3a20883/${entry.image}`,
    ...(aliases[source.id] ? { ruleId: aliases[source.id] } : {}),
    ...(source.rarity === "ACE" ? { aceSpec: true } : {}),
  };
  if (card.kind === "pokemon")
    Object.assign(card, {
      hp: d.hp,
      type: d.attribute,
      stage: d.evolveText === "基础" ? 0 : d.evolveText === "1阶进化" ? 1 : 2,
      weakness: d.weaknessType ?? null,
      resistance: d.resistanceType ?? null,
      retreat: d.retreatCost,
      prizes: d.pokemonType === "11" ? 2 : 1,
      tera: source.id === "CSV8C-159",
      evolvesFrom: evolutions[source.id] ?? null,
      attacks: (d.abilityItemList ?? []).map((a) => ({
        name: a.abilityName,
        text: clean(a.abilityText),
        cost: (a.abilityCost ?? "").split(",").filter((c) => c && c !== "0"),
        damage: clean(a.abilityDamage),
      })),
      abilities: (d.cardFeatureItemList ?? []).map((a) => ({
        name: a.featureName,
        text: a.featureDesc,
      })),
    });
  if (card.kind === "trainer")
    Object.assign(card, {
      supporter: d.trainerType === "2",
      tool: d.trainerType === "4",
      stadium: d.trainerType === "3",
    });
  if (card.kind === "energy")
    Object.assign(card, { special: true, type: "11" });
  cards.push(card);
  identities.set(source.id, id);
}
const decks = Object.fromEntries(
  backup.decks.map((source, i) => [
    i === 0 ? "cynthiaKaxia" : "dragapultDusknoir",
    {
      name: i === 0 ? "竹兰的烈咬陆鲨 · 卡匣" : "多龙巴鲁托 黑夜魔灵 · 卡匣",
      description:
        i === 0
          ? "王者呼声 · 荣耀声援 · 龙之爆破"
          : "侦察指令 · 幻影潜袭 · 咒怨炸弹",
      cover: identities.get(i === 0 ? "CSV10C-113" : "CSV8C-159"),
      cards: source.entries.map((e) => {
        const id = identities.get(e.id);
        if (!id) throw Error(`Missing card: ${e.id}`);
        return [id, e.quantity];
      }),
    },
  ]),
);
writeFileSync("shared/kaxia-cards.json", JSON.stringify(cards, null, 2) + "\n");
writeFileSync("shared/kaxia-decks.json", JSON.stringify(decks, null, 2) + "\n");
console.log(
  `${cards.length} exact-printing cards, ${Object.keys(decks).length} decks`,
);

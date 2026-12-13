// Only the cards in the three original 60-card decks, excluding modification packs.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
export const masterLists = {
  ragingbolt: {
    name: "猛雷鼓 ex · 大师",
    prefix: "m2a",
    collection: 493,
    cover: "008",
    description: "碧草之舞 · 极雷轰 · 零之大空洞",
    cards: [
      [1, 3],
      [6, 1],
      [8, 3],
      [10, 3],
      [11, 3],
      [12, 2],
      [13, 2],
      [17, 4],
      [18, 4],
      [19, 4],
      [21, 1],
      [22, 2],
      [23, 2],
      [25, 2],
      [26, 4],
      [28, 4],
      [29, 2],
      [31, 2],
      ["GRA", 6],
      ["FIG", 3],
      ["LIG", 3],
    ],
  },
  dragapult: {
    name: "多龙巴鲁托 ex · 大师",
    prefix: "m2b",
    collection: 494,
    cover: "007",
    description: "侦察指令 · 幻影潜袭 · 亢奋脑力",
    cards: [
      [2, 2],
      [4, 1],
      [5, 4],
      [6, 4],
      [7, 3],
      [8, 1],
      [11, 2],
      [12, 2],
      [13, 4],
      [14, 2],
      [15, 4],
      [18, 2],
      [19, 2],
      [20, 2],
      [22, 2],
      [26, 4],
      [27, 2],
      [29, 4],
      [30, 2],
      [31, 2],
      [33, 1],
      [34, 4],
      ["PSY", 2],
      ["FIR", 2],
    ],
  },
  gholdengo: {
    name: "赛富豪 ex · 大师",
    prefix: "m2c",
    collection: 495,
    cover: "007",
    description: "嘉奖硬币 · 淘金潮 · 超级能量回收",
    cards: [
      [3, 1],
      [4, 4],
      [6, 1],
      [7, 4],
      [8, 2],
      [9, 2],
      [12, 4],
      [13, 2],
      [14, 4],
      [15, 2],
      [16, 4],
      [18, 1],
      [21, 2],
      [23, 2],
      [24, 2],
      [26, 4],
      [28, 4],
      [29, 2],
      [31, 2],
      ["MET", 11],
    ],
  },
};
export async function importMaster(raw, cards, images = false) {
  const upstream =
    "https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/c3b6ac6ef803aad9d60e44d058359addf3a20883/";
  const clean = (s) => (!s || s === "none" ? "" : s);
  for (const deck of Object.values(masterLists)) {
    for (const [number] of deck.cards) {
      const num =
        typeof number === "number" ? String(number).padStart(3, "0") : number;
      const id = `${deck.prefix}-${num}`;
      let entry = raw.collections
        .find((c) => c.id === deck.collection)
        .cards.find((c) => c.details.collectionNumber.split("/")[0] === num);
      // Basic energies have identical rules across printings; use a sourced local snapshot.
      if (!entry && typeof number === "string")
        entry = raw.collections
          .flatMap((c) => c.cards)
          .find(
            (c) =>
              c.details.collectionNumber === num &&
              c.details.cardType === "3" &&
              !c.details.special_shiny_type,
          );
      if (!entry) throw Error("Missing master card " + id);
      const d = entry.details;
      const evolvesFrom =
        {
          "m2a-011": "咕咕",
          "m2b-006": "多龙梅西亚",
          "m2b-007": "多龙奇",
          "m2c-007": "索财灵",
          "m2c-009": "土龙弟弟",
        }[id] ?? null;
      const c = {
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
        ...(d.cardType === "1"
          ? {
              hp: d.hp,
              type: d.attribute,
              stage:
                d.evolveText === "基础"
                  ? 0
                  : d.evolveText === "1阶进化"
                    ? 1
                    : 2,
              weakness: d.weaknessType ?? null,
              resistance: d.resistanceType ?? null,
              retreat: d.retreatCost,
              prizes: d.cardName.endsWith("ex") ? 2 : 1,
              tera: ["m2a-001", "m2b-007"].includes(id),
              ancient: id === "m2a-008",
              evolvesFrom,
              attacks: (d.abilityItemList ?? []).map((a) => ({
                name: a.abilityName,
                text: clean(a.abilityText),
                cost: a.abilityCost?.split(",") ?? [],
                damage: clean(a.abilityDamage),
              })),
              abilities: (d.cardFeatureItemList ?? []).map((a) => ({
                name: a.featureName,
                text: a.featureDesc,
              })),
            }
          : {}),
        ...(d.cardType === "2"
          ? {
              supporter: d.trainerType === "2",
              tool: d.trainerType === "4",
              stadium: d.trainerType === "3",
            }
          : {}),
        ...(d.cardType === "3"
          ? {
              type: {
                GRA: "1",
                FIR: "2",
                WAT: "3",
                LIG: "4",
                PSY: "5",
                FIG: "6",
                DAR: "7",
                MET: "8",
              }[num],
              special: typeof number === "number",
            }
          : {}),
        text: clean(d.ruleText),
        image: `/cards/${id}.png`,
        sourceImage: upstream + entry.image,
      };
      cards.push(c);
      if (images && !existsSync("public" + c.image)) {
        const r = await fetch(c.sourceImage);
        if (!r.ok) throw Error(c.id + ": " + r.status);
        writeFileSync("public" + c.image, Buffer.from(await r.arrayBuffer()));
      }
    }
  }
  return cards;
}
if (process.argv[1]?.endsWith("import-master.mjs")) {
  const raw = JSON.parse(readFileSync("docs/sources/dataset.json", "utf8"));
  const cards = JSON.parse(readFileSync("shared/cards.json", "utf8")).filter(
    (c) => !/^m2[abc]-/.test(c.id),
  );
  await importMaster(raw, cards, process.argv.includes("--images"));
  writeFileSync("shared/cards.json", JSON.stringify(cards, null, 2) + "\n");
  writeFileSync(
    "shared/master-decks.json",
    JSON.stringify(
      Object.fromEntries(
        Object.entries(masterLists).map(([id, d]) => [
          id,
          {
            name: d.name,
            description: d.description,
            cover: `${d.prefix}-${d.cover}`,
            cards: d.cards.map(([n, c]) => [
              `${d.prefix}-${typeof n === "number" ? String(n).padStart(3, "0") : n}`,
              c,
            ]),
          },
        ]),
      ),
      null,
      2,
    ) + "\n",
  );
  console.log("Master decks imported:", cards.length);
}

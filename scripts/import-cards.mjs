// Reproduce the checked-in catalogue from the upstream snapshot. No runtime network dependency.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { importMaster } from "./import-master.mjs";
const raw = JSON.parse(readFileSync("docs/sources/dataset.json", "utf8"));
const collection = raw.collections.find((x) => x.id === 488);
const numbers = [
  10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 29, 33, 34,
  35, 36, 37, 40, 41, 42, 44, 45, 47, 48, 49, 52, 53, 54, 55, 58, 4, 5, 6, 7, 8,
  9, 32, 39, 46, 50, 57, 1, 2, 3, 26, 27, 28, 30, 31, 38, 43, 51, 56,
];
const selected = new Map();
for (const entry of collection.cards) {
  const d = entry.details;
  if (
    (numbers.includes(parseInt(d.collectionNumber)) ||
      ["WAT", "LIG", "PSY", "FIR", "GRA"].includes(d.collectionNumber)) &&
    !selected.has(d.collectionNumber) &&
    !d.special_shiny_type
  )
    selected.set(d.collectionNumber, entry);
}
const clean = (s) => (!s || s === "none" ? "" : s);
for (const entry of raw.collections.find((x) => x.id === 517).cards) {
  const number = entry.details.collectionNumber;
  if (!entry.details.special_shiny_type && !selected.has(`30-${number}`))
    selected.set(`30-${number}`, entry);
}
const prefix = (d) =>
  d.commodityCode === "CSVH6C"
    ? "h6-"
    : d.commodityCode === "30thDC"
      ? "30-"
      : "";
for (const entry of raw.collections.find((x) => x.id === 530).cards) {
  const number = entry.details.collectionNumber;
  if (
    !entry.details.special_shiny_type &&
    !selected.has(`h6-${number}`) &&
    !["WAT", "PSY", "FIR", "GRA"].includes(number)
  )
    selected.set(`h6-${number}`, entry);
}
const cards = [...selected.values()].map(({ details: d, image }) => ({
  id: prefix(d) + d.collectionNumber.split("/")[0],
  number: d.collectionNumber,
  name: d.cardName,
  set: d.commodityCode,
  mark: d.regulationMarkText,
  kind:
    d.cardType === "1" ? "pokemon" : d.cardType === "2" ? "trainer" : "energy",
  ...(d.cardType === "1"
    ? {
        hp: d.hp,
        type: d.attribute,
        stage: d.evolveText === "基础" ? 0 : d.evolveText === "1阶进化" ? 1 : 2,
        weakness: d.weaknessType ?? null,
        resistance: d.resistanceType ?? null,
        retreat: d.retreatCost,
        prizes: d.pokemonType === "11" ? 2 : 1,
        tera:
          d.commodityCode === "CSVH5C" &&
          ["012", "023"].includes(d.collectionNumber.split("/")[0]),
        evolvesFrom:
          (d.commodityCode === "30thDC"
            ? {
                "003": "樱花宝",
                "005": "六尾",
                "009": "电音婴",
                "013": "玛力露",
                "014": "伊布",
                "017": "伊布",
                "020": "索罗亚",
                "022": "单首龙",
                "023": "双首暴龙",
              }
            : d.commodityCode === "CSVH6C"
              ? {
                  "003": "火箭队的团珠蛛",
                  "005": "阿响的火球鼠",
                  "006": "阿响的火岩鼠",
                  "008": "阿响的熔岩虫",
                  "011": "小霞的海星星",
                  "013": "小霞的鲤鱼王",
                  "019": "竹兰的圆陆鲨",
                  "020": "竹兰的尖牙陆鲨",
                  "022": "利欧路",
                  "029": "火箭队的小拉达",
                }
              : {
                  "006": "呆火驼",
                  "002": "斯魔茶",
                  "027": "多边兽",
                  "028": "多边兽2型",
                  "008": "炭小侍",
                  "015": "天然雀",
                  "016": "伊布",
                  "022": "迷你龙",
                  "023": "哈克龙",
                })[d.collectionNumber.split("/")[0]] ?? null,
        attacks: (d.abilityItemList ?? []).map((a) => ({
          name: a.abilityName,
          text: clean(a.abilityText),
          cost: a.abilityCost ? a.abilityCost.split(",") : [],
          damage: clean(a.abilityDamage),
        })),
        abilities: (d.cardFeatureItemList ?? []).map((a) => ({
          name: a.featureName,
          text: a.featureDesc,
        })),
      }
    : {}),
  ...(d.cardType === "2"
    ? { supporter: d.trainerType === "2", tool: d.trainerType === "4" }
    : {}),
  ...(d.cardType === "3"
    ? {
        type: {
          WAT: "3",
          LIG: "4",
          PSY: "5",
          FIR: "2",
          GRA: "1",
          FIG: "6",
          DAR: "7",
        }[d.collectionNumber],
        special: d.collectionNumber === "054/054",
      }
    : {}),
  text: clean(d.ruleText),
  image: "/cards/" + prefix(d) + d.collectionNumber.split("/")[0] + ".png",
  sourceImage:
    "https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/c3b6ac6ef803aad9d60e44d058359addf3a20883/" +
    image,
}));
mkdirSync("shared", { recursive: true });
await importMaster(raw, cards);
writeFileSync("shared/cards.json", JSON.stringify(cards, null, 2) + "\n");
console.log("Imported", cards.length, "unique cards");
if (process.argv.includes("--images")) {
  let failed = 0;
  for (let i = 0; i < cards.length; i += 6)
    await Promise.all(
      cards.slice(i, i + 6).map(async (c) => {
        try {
          const r = await fetch(c.sourceImage);
          if (!r.ok) throw Error(String(r.status));
          writeFileSync("public" + c.image, Buffer.from(await r.arrayBuffer()));
        } catch (e) {
          failed++;
          console.error(c.name, e.message);
        }
      }),
    );
  console.log("Image download failures:", failed);
}

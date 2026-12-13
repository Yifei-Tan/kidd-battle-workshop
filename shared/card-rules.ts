import { CARDS, def, top } from "./catalog";
import type { Attack, Game, GameView, Pokemon } from "./types";
export const ruleId = (id: string) => CARDS[id]?.ruleId ?? id;
type Field = Pick<Game | GameView, "stadium">;
export const toolsEnabled = (g?: Field | null) =>
  !g?.stadium || def(g.stadium.card).name !== "阻碍之塔";
export const abilityEnabled = (g: Field, m: Pokemon) =>
  !(
    g.stadium &&
    def(g.stadium.card).name === "火箭队的监视塔" &&
    top(m).type === "11"
  );
export function maxHp(m: Pokemon, g?: Field | null) {
  return (
    top(m).hp! +
    (toolsEnabled(g) &&
    top(m).name.startsWith("竹兰的") &&
    m.tools?.some((c) => def(c).name === "竹兰的力量负重")
      ? 70
      : 0)
  );
}
export function energyUnits(p: Pokemon): string[][] {
  return p.energy.flatMap((c) => {
    if (ruleId(c.def) === "m2b-033")
      return top(p).stage === 2 ? [allTypes, allTypes] : [["11"]];
    if (ruleId(c.def) === "m2b-034")
      return p.energy.some((e) => e.uid !== c.uid && def(e).special)
        ? [["11"]]
        : [allTypes];
    return [[def(c).type ?? "11"]];
  });
}
const allTypes = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"];
export function hasEnergy(p: Pokemon, cost: string[]) {
  const units = energyUnits(p);
  const typed = cost.filter((c) => c !== "11");
  function match(i: number, remaining: string[][]): boolean {
    if (i === typed.length)
      return remaining.length >= cost.length - typed.length;
    return remaining.some(
      (u, j) =>
        u.includes(typed[i]) &&
        match(
          i + 1,
          remaining.filter((_, k) => k !== j),
        ),
    );
  }
  return match(0, units);
}
export function attacks(p: Pokemon, g?: Field | null): Attack[] {
  return [
    ...(top(p).attacks ?? []),
    ...(toolsEnabled(g) &&
    p.tools?.some((c) => ["m2b-022", "m2c-023"].includes(ruleId(c.def)))
      ? [
          {
            name: "进化",
            text: "从牌库使最多2只备战宝可梦各进化1阶。回合结束弃掉学习器。",
            cost: ["11"],
            damage: "",
          },
        ]
      : []),
  ];
}
export function benchLimit(
  g: Pick<Game | GameView, "stadium">,
  p: { active: Pokemon | null; bench: Pokemon[] },
) {
  return g.stadium?.card.def === "m2a-031" &&
    [p.active, ...p.bench].some((m) => m && top(m).tera)
    ? 8
    : 5;
}
export const MASTER_ATTACK_EFFECTS: Record<string, string[]> = {
  "m2a-001": ["ogerpon"],
  "m2a-006": ["fezSnipe"],
  "m2a-008": ["boltDraw", "boltDamage"],
  "m2a-010": ["triple10"],
  "m2a-011": ["hit"],
  "m2a-012": ["rotomHit"],
  "m2b-002": ["confuseHit"],
  "m2b-004": ["fezSnipe"],
  "m2b-005": ["hit", "hit"],
  "m2b-006": ["hit"],
  "m2b-007": ["hit", "phantom"],
  "m2b-008": ["hit"],
  "m2c-003": ["copyAttack"],
  "m2c-004": ["searchEnergy2", "hit"],
  "m2c-006": ["fezSnipe"],
  "m2c-007": ["goldDamage"],
  "m2c-008": ["searchPokemon", "hit"],
  "m2c-009": ["hit"],
};
export const MASTER_TRAINER_ALIASES: Record<string, string> = {
  "m2a-013": "034",
  "m2a-018": "041",
  "m2a-019": "042",
  "m2a-022": "044",
  "m2a-029": "30-039",
  "m2b-014": "041",
  "m2b-015": "042",
  "m2b-019": "046",
  "m2b-027": "054",
  "m2b-030": "30-039",
  "m2c-015": "041",
  "m2c-016": "042",
  "m2c-029": "30-039",
};

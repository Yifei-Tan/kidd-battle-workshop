import { board, CARDS, def, top } from "./catalog";
import type { Attack, Game, GameView, Pokemon } from "./types";
export const ruleId = (id: string) => CARDS[id]?.ruleId ?? id;
type Field = Pick<Game | GameView, "stadium">;
export const toolsEnabled = (g?: Field | null) =>
  !g?.stadium || def(g.stadium.card).name !== "阻碍之塔";
const towerSuppresses = (g: Field, m: Pokemon) =>
  !!g.stadium && def(g.stadium.card).name === "火箭队的监视塔" &&
  top(m).type === "11";
export function abilityEnabled(
  g: Field & Partial<Pick<Game | GameView, "players">>,
  m: Pokemon,
): boolean {
  if (towerSuppresses(g, m)) return false;
  // Both supported Cursed Blast abilities knock out their own user.
  if (["kx-CSV8C-082", "kx-CSV8C-083"].includes(ruleId(top(m).id)))
    return !g.players?.some((player) => board(player).some((source) =>
      top(source).id === "ai-CSV10C-043" && !towerSuppresses(g, source),
    ));
  return true;
}
export const rocketPokemon = (m: Pokemon) => top(m).name.startsWith("火箭队的");
export const rocketEnergy = (id: string) => id === "ai-CSV10C-222";
export function maxHp(m: Pokemon, g?: Field | null) {
  return (
    top(m).hp! +
    (toolsEnabled(g) && top(m).stage === 0 &&
      m.tools?.some((c) => c.def === "ai-CSV1C-118") ? 50 : 0) -
    (g?.stadium?.card.def === "ai-CSV7C-201" && top(m).stage === 2 ? 30 : 0) +
    (toolsEnabled(g) &&
    top(m).name.startsWith("竹兰的") &&
    m.tools?.some((c) => def(c).name === "竹兰的力量负重")
      ? 70
      : 0)
  );
}
export function energyUnits(p: Pokemon): string[][] {
  return p.energy.flatMap((c) => {
    if (rocketEnergy(c.def))
      return rocketPokemon(p) ? [["5", "7"], ["5", "7"]] : [];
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
export function canPayAttack(
  g: Game,
  p: Pokemon,
  index: number,
  cost: string[],
) {
  let required = cost;
  if (top(p).id === "ai-CSV8C-172" && index === 0 && abilityEnabled(g, p)) {
    const opponent = g.players[g.turn === 0 ? 1 : 0];
    const taken = Math.max(0, (g.suddenDeath ? 1 : 6) - opponent.prizes.length);
    required = cost.slice(taken);
  }
  if (hasEnergy(p, required)) return true;
  return (
    !!top(p).tera &&
    toolsEnabled(g) &&
    !!p.tools?.some((c) => c.def === "ai-CSV8C-186") &&
    required.some((_, i) =>
      hasEnergy(
        p,
        required.filter((_, j) => i !== j),
      ),
    )
  );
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
  return g.stadium &&
    ruleId(g.stadium.card.def) === "m2a-031" &&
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

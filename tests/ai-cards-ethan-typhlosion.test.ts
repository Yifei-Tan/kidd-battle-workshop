import { expect, test } from "vitest";
import { applyAction, legalActions, projectGame } from "../shared/engine";
import { top } from "../shared/catalog";
import type { Game } from "../shared/types";
import { card, choose, fixture, pokemon, started } from "./helpers";

const cyndaquil = "ai-CSV10C-028";
const adventure = "ai-CSV10C-208";
const quilava = "ai-CSV10C-029";
const typhlosion = "ai-CSV10C-030";
const ticket = "ai-CSV10C-193";
const victini = "ai-CSV9C-023";
const pidgeotto = "ai-151C-017";
const band = "ai-CSV1C-117";
const shaymin = "ai-CSV10C-007";

function attack(g: Game, index = 0) {
  return applyAction(g, 0, { type: "attack", index });
}
function play(g: Game, uid: string) {
  return applyAction(g, 0, { type: "trainer", card: uid });
}
function ability(g: Game, target: string) {
  return applyAction(g, 0, { type: "ability", target });
}
function damageAfter(g: Game, index = 0) {
  return attack(g, index).players[1].active!.damage;
}
function nextOwnTurn(g: Game) {
  return applyAction(applyAction(g, 0, { type: "end" }), 1, { type: "end" });
}

test("火花需要火能量，必须弃掉自身恰好1张能量，基础宝可梦不受胜利声援加成", () => {
  let g = fixture();
  const a = pokemon(cyndaquil, ["WAT"]);
  const bench = pokemon(victini, ["FIR"]);
  g.players[0].active = a;
  g.players[0].bench = [bench];
  expect(() => attack(g)).toThrow(/能量不足/);
  expect(legalActions(g, 0)).not.toContainEqual({ type: "attack", index: 0 });
  const fire = card("FIR");
  a.energy.push(fire);
  expect(legalActions(g, 0)).toContainEqual({ type: "attack", index: 0 });
  g = attack(g);
  expect(g.players[1].active!.damage).toBe(30);
  expect(g.pending?.min).toBe(1);
  expect(g.pending?.max).toBe(1);
  expect(g.pending?.options.map((o) => o.id)).toEqual(a.energy.map((c) => c.uid));
  expect(() => choose(g, [])).toThrow();
  expect(() => choose(g, [bench.energy[0].uid])).toThrow();
  expect(() => choose(g, a.energy.map((c) => c.uid))).toThrow();
  expect(() => applyAction(g, 1, { type: "choose", choiceId: g.pending!.id, ids: [fire.uid] })).toThrow();
  g = choose(g, [a.energy[0].uid]);
  expect(g.players[0].active!.energy).toEqual([fire]);
  expect(g.players[0].discard).toContainEqual(a.energy[0]);
  expect(g.turn).toBe(1);
});

test("火花使用夜光能量并先完成弃能，再结算昏厥、奖赏和换人", () => {
  let g = fixture();
  const a = pokemon(cyndaquil, ["kx-CSV1C-127"]);
  const target = pokemon("ai-151C-016");
  target.damage = 20;
  const replacement = pokemon("021");
  g.players[0].active = a;
  g.players[1].active = target;
  g.players[1].bench = [replacement];
  const count = g.players[0].prizes.length;
  g = attack(g);
  expect(g.pending?.effect).toBe("attackDiscard");
  expect(g.players[1].active?.uid).toBe(target.uid);
  g = choose(g, [a.energy[0].uid]);
  expect(g.players[0].discard).toContainEqual(a.energy[0]);
  expect(g.players[1].discard).toContainEqual(target.cards[0]);
  expect(g.pending?.effect).toBe("prizes");
  g = choose(g, ["0"]);
  expect(g.players[0].prizes).toHaveLength(count - 1);
  expect(g.pending?.effect).toBe("promote");
  g = choose(g, [replacement.uid]);
  expect(g.players[1].active?.uid).toBe(replacement.uid);
  expect(g.turn).toBe(1);
});

test("旅途牵绊按每只火岩鼠分别限次，检索指定支援者并公开所选卡", () => {
  let g = fixture();
  const base = pokemon(cyndaquil, ["FIR"]);
  const second = pokemon(quilava);
  const evolution = card(quilava);
  const firstCard = card(adventure), secondCard = card(adventure);
  const wrong = card("053");
  g.players[0].active = base;
  g.players[0].bench = [second];
  g.players[0].hand = [evolution];
  g.players[0].deck = [firstCard, wrong, secondCard, card("FIR"), card(cyndaquil)];
  const evolve = { type: "evolve" as const, card: evolution.uid, target: base.uid };
  base.entered = g.turnNo;
  expect(() => applyAction(g, 0, evolve)).toThrow();
  base.entered = 0;
  g = applyAction(g, 0, evolve);
  expect(top(g.players[0].active!).id).toBe(quilava);
  expect(damageAfter(g)).toBe(40);
  expect(legalActions(g, 0)).toContainEqual({ type: "ability", target: base.uid });
  const before = g.randomLog.length;
  g = ability(g, base.uid);
  expect(g.pending?.options.map((o) => o.id)).toEqual([firstCard.uid, secondCard.uid]);
  expect(projectGame(g, 1).pending).toBeNull();
  expect(projectGame(g, 1).waitingFor).toBe(0);
  expect(projectGame(g, 0).pending?.options).toHaveLength(2);
  expect(() => choose(g, [wrong.uid])).toThrow();
  expect(() => choose(g, [firstCard.uid, secondCard.uid])).toThrow();
  g = choose(g, [firstCard.uid]);
  expect(g.players[0].hand).toEqual([firstCard]);
  expect(g.players[0].deck).not.toContainEqual(firstCard);
  expect(g.randomLog.slice(before).map((r) => r.kind)).toEqual(["shuffle", "shuffle", "shuffle"]);
  expect(projectGame(g, 1).log).toContain("展示：阿响的冒险");
  expect(projectGame(g, 1).players[0].hand).toEqual([]);
  expect(() => ability(g, base.uid)).toThrow(/已使用特性/);
  expect(legalActions(g, 0)).not.toContainEqual({ type: "ability", target: base.uid });
  g = choose(ability(g, second.uid), [secondCard.uid]);
  expect(g.players[0].hand).toEqual([firstCard, secondCard]);
  g = nextOwnTurn(g);
  expect(legalActions(g, 0)).toContainEqual({ type: "ability", target: base.uid });
  g.players[0].deck = [];
  expect(() => ability(g, base.uid)).toThrow();
});

test("旅途牵绊在非空牌库中可以检索失败，仍重洗且消耗本回合次数", () => {
  let g = fixture();
  const source = pokemon(quilava);
  g.players[0].bench = [source];
  g.players[0].deck = [card("FIR"), card("053")];
  const before = g.randomLog.length;
  g = ability(g, source.uid);
  expect(g.pending?.options).toEqual([]);
  g = choose(g, []);
  expect(g.players[0].hand).toEqual([]);
  expect(g.randomLog.length).toBe(before + 1);
  expect(() => ability(g, source.uid)).toThrow();
});

test("阿响的冒险仅检索阿响的宝可梦与基本火能量，合计最多3张", () => {
  let g = fixture();
  const supporter = card(adventure), otherSupporter = card(adventure);
  const base = card(cyndaquil), middle = card(quilava), final = card(typhlosion);
  const fire = card("FIR"), anotherFire = card("30-FIR");
  const invalid = [card(victini), card("WAT"), card("m2b-034"), card(adventure), card("053")];
  g.players[0].hand = [supporter, otherSupporter];
  g.players[0].deck = [base, middle, final, fire, anotherFire, ...invalid];
  expect(legalActions(g, 0)).toContainEqual({ type: "trainer", card: supporter.uid });
  const before = g.randomLog.length;
  g = play(g, supporter.uid);
  expect(g.players[0].supporter).toBe(true);
  expect(g.players[0].discard).toContainEqual(supporter);
  expect(g.pending?.options.map((o) => o.id)).toEqual([base, middle, final, fire, anotherFire].map((c) => c.uid));
  expect(g.pending?.min).toBe(0);
  expect(g.pending?.max).toBe(3);
  expect(projectGame(g, 1).pending).toBeNull();
  for (const c of invalid) expect(() => choose(g, [c.uid])).toThrow();
  expect(() => choose(g, [base.uid, middle.uid, final.uid, fire.uid])).toThrow();
  expect(() => choose(g, [fire.uid, fire.uid])).toThrow();
  g = choose(g, [base.uid, final.uid, fire.uid]);
  expect(g.players[0].hand).toEqual([otherSupporter, base, final, fire]);
  expect(g.players[0].deck).toHaveLength(7);
  expect(g.randomLog.slice(before)).toHaveLength(6);
  expect(projectGame(g, 1).log).toContain("展示：阿响的火球鼠、阿响的火暴兽、基本火能量");
  expect(projectGame(g, 1).players[0].hand).toEqual([]);
  expect(() => play(g, otherSupporter.uid)).toThrow(/支援者/);
  expect(legalActions(g, 0)).not.toContainEqual({ type: "trainer", card: otherSupporter.uid });
});

test("阿响的冒险遵守先攻首回合及空牌库限制，允许在非空牌库中选择零张", () => {
  const first = started();
  const supporter = card(adventure);
  first.players[0].hand = [supporter];
  expect(() => play(first, supporter.uid)).toThrow(/先攻/);
  const g = fixture();
  g.players[0].hand = [supporter];
  g.players[0].deck = [];
  expect(() => play(g, supporter.uid)).toThrow();
  g.players[0].deck = [card("WAT"), card("FIR")];
  const result = choose(play(g, supporter.uid), []);
  expect(result.players[0].hand).toEqual([]);
  expect(result.players[0].supporter).toBe(true);
  expect(result.randomLog.length).toBe(g.randomLog.length + 1);
});

test("火暴兽须按进化链出场，搭档爆破只计算己方弃牌区中的阿响的冒险", () => {
  let g = fixture();
  const base = pokemon(cyndaquil, ["FIR"]);
  const middle = card(quilava), final = card(typhlosion);
  const supporter = card(adventure);
  g.players[0].active = base;
  g.players[0].hand = [middle, final, supporter];
  g.players[0].discard = [card("053")];
  g.players[1].discard = [card(adventure), card(adventure)];
  g.players[0].deck = [card("FIR"), card("WAT"), card("FIR"), card("WAT")];
  const evolveFinal = { type: "evolve" as const, card: final.uid, target: base.uid };
  expect(() => applyAction(g, 0, evolveFinal)).toThrow(/进化关系/);
  g = applyAction(g, 0, { type: "evolve", card: middle.uid, target: base.uid });
  expect(() => applyAction(g, 0, evolveFinal)).toThrow();
  g = nextOwnTurn(g);
  g = applyAction(g, 0, evolveFinal);
  expect(top(g.players[0].active!).id).toBe(typhlosion);
  expect(damageAfter(g)).toBe(40);
  g = choose(play(g, supporter.uid), []);
  expect(damageAfter(g)).toBe(100);
  g.players[0].discard.push(card(adventure));
  expect(damageAfter(g)).toBe(160);
  g.players[0].discard.push(card(adventure), card(adventure));
  expect(damageAfter(g)).toBe(280);
  expect(() => attack(g, 1)).toThrow(/能量不足/);
  g.players[0].active!.energy.push(card("WAT"), card("WAT"));
  expect(() => attack(g, 1)).toThrow(/能量不足/);
  g.players[0].active!.energy = [card("FIR"), card("FIR"), card("WAT")];
  expect(damageAfter(g, 1)).toBe(160);
});

test("神奇糖果可跳过火岩鼠，刚出场的火球鼠不能使用，二阶特殊能量可支付招式和撤退", () => {
  let g = fixture();
  const base = pokemon(cyndaquil, ["m2b-033", "WAT"]);
  const candy = card("ai-CSVH1C-045"), final = card(typhlosion);
  g.players[0].active = base;
  g.players[0].bench = [pokemon(victini)];
  g.players[0].hand = [candy, final];
  base.entered = g.turnNo;
  expect(() => play(g, candy.uid)).toThrow();
  base.entered = 0;
  g = choose(choose(play(g, candy.uid), [final.uid]), [base.uid]);
  expect(top(g.players[0].active!).id).toBe(typhlosion);
  expect(damageAfter(g, 1)).toBe(170);
  g = applyAction(g, 0, { type: "retreat" });
  expect(() => choose(g, [base.energy[1].uid])).toThrow();
  expect(() => choose(g, base.energy.map((c) => c.uid))).toThrow();
  g = choose(g, [base.energy[0].uid]);
  g = choose(g, [g.players[0].bench[0].uid]);
  expect(g.players[0].discard).toContainEqual(base.energy[0]);
  expect(g.players[0].bench[0].energy).toEqual([base.energy[1]]);
});

test("调换票只重洗原奖赏卡并置于牌库底，牌库顶部等量卡牌成为隐藏奖赏卡", () => {
  const g = fixture();
  const item = card(ticket);
  const previous = [card(cyndaquil), card(quilava), card(typhlosion)];
  const deck = [card("FIR"), card(victini), card(adventure), card("WAT"), card("PSY")];
  g.players[0].hand = [item];
  g.players[0].prizes = previous;
  g.players[0].deck = deck;
  const opponent = structuredClone(g.players[1]);
  const before = g.randomLog.length;
  expect(legalActions(g, 0)).toContainEqual({ type: "trainer", card: item.uid });
  const result = play(g, item.uid);
  expect(result.players[0].prizes).toEqual(deck.slice(0, 3));
  expect(result.players[0].deck.slice(0, 2)).toEqual(deck.slice(3));
  expect(result.players[0].deck.slice(2).map((c) => c.uid).sort()).toEqual(previous.map((c) => c.uid).sort());
  expect(result.players[0].deck).toHaveLength(deck.length);
  expect(result.players[0].discard).toEqual([item]);
  expect(result.players[0].hand).toEqual([]);
  expect(result.players[0].supporter).toBe(false);
  expect(result.players[1]).toEqual(opponent);
  expect(result.randomLog.slice(before).map((r) => r.kind)).toEqual(["shuffle", "shuffle"]);
  expect(play(g, item.uid).players[0].deck).toEqual(result.players[0].deck);
  for (const seat of [0, 1] as const) {
    const view = projectGame(result, seat);
    expect(view.players[0].prizeSlots).toEqual(["0", "1", "2"]);
    expect(view.players[0].prizeCount).toBe(3);
    expect(view.players[0]).not.toHaveProperty("prizes");
    expect(view.players[0]).not.toHaveProperty("deck");
    for (const c of [...previous, ...deck])
      expect(JSON.stringify(view)).not.toContain(JSON.stringify(c.uid));
    expect(view.log.slice(g.log.length).some((line) => line.includes("展示"))).toBe(false);
  }
});

test("调换票在牌库少于奖赏卡时保持张数，物品封锁时不可使用", () => {
  const g = fixture();
  const item = card(ticket), only = card("FIR");
  g.players[0].hand = [item];
  g.players[0].deck = [only];
  g.players[0].prizes = [card(cyndaquil), card(quilava), card(typhlosion)];
  const result = play(g, item.uid);
  expect(result.players[0].prizes).toHaveLength(3);
  expect(result.players[0].prizes[0]).toEqual(only);
  expect(result.players[0].deck).toHaveLength(1);
  expect([...result.players[0].prizes.slice(1), ...result.players[0].deck].map((c) => c.uid).sort())
    .toEqual(g.players[0].prizes.map((c) => c.uid).sort());
  g.players[0].itemLockTurn = g.turnNo;
  expect(() => play(g, item.uid)).toThrow(/不能使用物品/);
  expect(legalActions(g, 0)).not.toContainEqual({ type: "trainer", card: item.uid });
});

test("胜利声援按在场印刷版本叠加，仅强化己方火属性进化宝可梦，先于弱点计算", () => {
  const g = fixture();
  g.players[0].active = pokemon(quilava, ["FIR"]);
  g.players[0].bench = [pokemon("30-006")];
  g.players[1].bench = [pokemon(victini)];
  expect(damageAfter(g)).toBe(40);
  const source = pokemon(victini);
  g.players[0].bench.push(source);
  expect(damageAfter(g)).toBe(50);
  expect(() => ability(g, source.uid)).toThrow();
  expect(legalActions(g, 0)).not.toContainEqual({ type: "ability", target: source.uid });
  g.players[0].bench.push(pokemon(victini));
  expect(damageAfter(g)).toBe(60);
  g.players[1].active = pokemon("m2c-007");
  expect(damageAfter(g)).toBe(120);
  g.players[1].active = pokemon("023");
  g.players[0].active = pokemon("30-005", ["FIR"]);
  expect(damageAfter(g)).toBe(80);
  g.players[0].active = pokemon(pidgeotto, ["FIR"]);
  expect(damageAfter(g)).toBe(20);
  g.players[0].active = pokemon(victini, ["WAT", "WAT"]);
  expect(() => attack(g)).toThrow(/能量不足/);
  g.players[0].active!.energy = [card("FIR"), card("WAT")];
  expect(damageAfter(g)).toBe(30);
});

test("比比鸟从波波进化，振翅需1个能量，免撤退且可继续进化为大比鸟ex", () => {
  let g = fixture();
  const base = pokemon("ai-151C-016");
  const wrong = pokemon(cyndaquil);
  const middle = card(pidgeotto), final = card("ai-CSV4C-101");
  g.players[0].active = base;
  g.players[0].bench = [wrong];
  g.players[0].hand = [middle, final];
  expect(() => applyAction(g, 0, { type: "evolve", card: middle.uid, target: wrong.uid })).toThrow(/进化关系/);
  const evolve = { type: "evolve" as const, card: middle.uid, target: base.uid };
  base.entered = g.turnNo;
  expect(() => applyAction(g, 0, evolve)).toThrow();
  base.entered = 0;
  g = applyAction(g, 0, evolve);
  expect(top(g.players[0].active!).id).toBe(pidgeotto);
  expect(() => attack(g)).toThrow(/能量不足/);
  expect(legalActions(g, 0)).toContainEqual({ type: "retreat" });
  const retreat = applyAction(g, 0, { type: "retreat" });
  expect(retreat.pending?.effect).toBe("switch");
  const switched = choose(retreat, [wrong.uid]);
  expect(switched.players[0].active!.uid).toBe(wrong.uid);
  expect(switched.players[0].discard).toHaveLength(0);
  expect(() => applyAction(switched, 0, { type: "retreat" })).toThrow(/已撤退/);
  g.players[0].active!.energy.push(card("WAT"));
  expect(damageAfter(g)).toBe(20);
  const evolveFinal = { type: "evolve" as const, card: final.uid, target: base.uid };
  expect(() => applyAction(g, 0, evolveFinal)).toThrow();
  g = applyAction(nextOwnTurn(g), 0, evolveFinal);
  expect(top(g.players[0].active!).id).toBe("ai-CSV4C-101");
  expect(g.players[0].active!.cards.map((c) => c.def)).toEqual(["ai-151C-016", pidgeotto, "ai-CSV4C-101"]);
});

test("比比鸟保留雷弱点和斗抗性", () => {
  const g = fixture();
  g.players[1].active = pokemon(pidgeotto);
  g.players[0].active = pokemon("kx-CSV10C-112", ["h6-FIG"]);
  expect(damageAfter(g)).toBe(10);
  g.players[0].active = pokemon("30-008", ["LIG"]);
  expect(damageAfter(g)).toBe(20);
});

test("不服输头带可在平局时附加，伤害结算时比较奖赏卡，受到阻碍之塔影响", () => {
  let g = fixture();
  const holder = pokemon(quilava, ["FIR"]);
  const tool = card(band), duplicate = card(band);
  g.players[0].active = holder;
  g.players[0].hand = [tool, duplicate];
  g.players[0].itemLockTurn = g.turnNo;
  g = play(g, tool.uid);
  expect(() => choose(g, [g.players[1].active!.uid])).toThrow();
  g = choose(g, [holder.uid]);
  expect(g.players[0].active!.tools).toEqual([tool]);
  expect(g.players[0].discard).not.toContainEqual(tool);
  expect(() => play(g, duplicate.uid)).toThrow();
  expect(damageAfter(g)).toBe(40);
  g.players[1].prizes.pop();
  expect(damageAfter(g)).toBe(70);
  g.players[0].bench = [pokemon(victini)];
  g.players[1].active = pokemon("m2c-007");
  expect(damageAfter(g)).toBe(160);
  g.stadium = { card: card("kx-CSV8C-203"), owner: 1 };
  expect(damageAfter(g)).toBe(100);
  delete g.stadium;
  g.players[0].prizes.splice(0, 2);
  expect(damageAfter(g)).toBe(100);
});

test("不服输头带不增加备战伤害，也不强化未附加道具的宝可梦", () => {
  let g = fixture();
  const source = pokemon("kx-CSV8C-135", ["FIR", "FIR", "WAT"]);
  const bench = pokemon("m2c-003");
  const otherHolder = pokemon(cyndaquil);
  const tool = card(band);
  g.players[0].active = source;
  g.players[0].bench = [otherHolder];
  g.players[0].hand = [tool];
  g.players[1].bench = [bench];
  g.players[1].prizes.pop();
  const attached = play(g, tool.uid);
  const onBench = choose(attached, [otherHolder.uid]);
  expect(choose(attack(onBench), [g.players[1].active!.uid]).players[1].active!.damage).toBe(100);
  g = choose(attached, [source.uid]);
  expect(choose(attack(g), [g.players[1].active!.uid]).players[1].active!.damage).toBe(130);
  expect(choose(attack(g), [bench.uid]).players[1].bench[0].damage).toBe(100);
});

test("花之纱幔保护己方无规则备战宝可梦和谢米自身，不保护战斗宝可梦或普通ex", () => {
  const g = fixture();
  g.players[0].active = pokemon("kx-CSV8C-135", ["FIR", "FIR", "WAT"]);
  const source = pokemon(shaymin), ordinary = pokemon("019"), ex = pokemon("m2c-003");
  g.players[1].bench = [source, ordinary, ex];
  const pending = attack(g);
  expect(() => choose(pending, [g.players[0].active!.uid])).toThrow();
  expect(choose(pending, [ordinary.uid]).players[1].bench[1].damage).toBe(0);
  expect(choose(pending, [source.uid]).players[1].bench[0].damage).toBe(0);
  expect(choose(pending, [ex.uid]).players[1].bench[2].damage).toBe(100);
  expect(choose(pending, [g.players[1].active!.uid]).players[1].active!.damage).toBe(100);
  g.players[1].bench = [ordinary];
  g.players[0].bench = [pokemon(shaymin)];
  expect(choose(attack(g), [ordinary.uid]).players[1].bench[0].damage).toBe(100);
  g.players[1].active = source;
  expect(choose(attack(g), [ordinary.uid]).players[1].bench[0].damage).toBe(0);
});

test("花之纱幔不阻止幻影潜袭放置伤害指示物，谢米的踢飞需要2个能量", () => {
  const g = fixture();
  const source = pokemon(shaymin), ordinary = pokemon(cyndaquil);
  g.players[0].active = pokemon("kx-CSV8C-159", ["FIR", "PSY"]);
  g.players[1].bench = [source, ordinary];
  const pending = attack(g, 1);
  expect(() => choose(pending, Array(6).fill(g.players[1].active!.uid))).toThrow();
  const result = choose(pending, Array(6).fill(ordinary.uid));
  expect(result.players[1].active!.damage).toBe(200);
  expect(result.players[1].bench[1].damage).toBe(60);
  g.players[0].active = pokemon(shaymin, ["FIR"]);
  expect(() => ability(g, g.players[0].active!.uid)).toThrow();
  expect(() => attack(g)).toThrow(/能量不足/);
  g.players[0].active!.energy.push(card("WAT"));
  expect(damageAfter(g)).toBe(30);
});

test("战斗场谢米受到致昏厥伤害时，仍保护同一招式尚未结算的备战伤害", () => {
  let g = fixture();
  const source = pokemon(shaymin), bench = pokemon(cyndaquil);
  source.damage = 30;
  g.players[1].active = source;
  g.players[1].bench = [bench];
  g.players[0].active = pokemon("30-007", ["LIG", "FIR"]);
  g = attack(g, 1);
  expect(g.pending?.effect).toBe("extraDamage");
  g = choose(g, [bench.uid]);
  expect(g.players[1].bench[0].damage).toBe(0);
  expect(g.players[1].discard).toContainEqual(source.cards[0]);
  expect(g.pending?.effect).toBe("prizes");
  g = choose(g, ["0"]);
  g = choose(g, [bench.uid]);
  expect(g.players[1].active!.damage).toBe(0);
  expect(g.turn).toBe(1);
});

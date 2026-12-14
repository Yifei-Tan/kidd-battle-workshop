import { test, expect } from "vitest";
import { applyAction, legalActions, projectGame } from "../shared/engine";
import { abilityEnabled } from "../shared/card-rules";
import { top } from "../shared/catalog";
import type { Game, Action, Seat } from "../shared/types";
import { card, choose, fixture, pokemon } from "./helpers";

const dipplin = "ai-CSV8C-024";
const festival = "ai-CSV8C-201";
const goldeen = "ai-CSV8C-050";
const seaking = "ai-CSVNC-015";
const applin = "ai-CSV8C-155";
const grookey = "ai-CSV8C-020";
const thwackey = "ai-CSV8C-021";
const rellor = "ai-CSV7C-030";
const rabsca = "ai-CSV7C-031";
const psyduck = "ai-CSV10C-043";
const bracelet = "ai-CSV10.6C-082";
const balloon = "ai-CSV10.5C-082";
const band = "ai-CSVH1C-050";
const kieran = "ai-CSV8C-198";
const ash = "ai-CSV10C-192";
const manual = "ai-CSV1C-111";
const hit = (g: Game, index = 0) => applyAction(g, 0, { type: "attack", index });
function illegal(g: Game, action: Action, seat: Seat = 0) {
  expect(() => applyAction(g, seat, action)).toThrow();
  expect(legalActions(g, seat)).not.toContainEqual(action);
}
function play(g: Game, id: string) {
  const c = card(id);
  g.players[0].hand.push(c);
  return applyAction(g, 0, { type: "trainer", card: c.uid });
}
function equip(g: Game, id: string) {
  const target = g.players[0].active!.uid;
  const pending = play(g, id);
  expect(() => choose(pending, [g.players[1].active!.uid])).toThrow();
  return choose(pending, [target]);
}
function venue(g: Game) {
  g.stadium = { card: card(festival), owner: 1 };
  return g;
}
function repeat(g: Game) {
  expect(g.pending?.effect).toBe("festivalAttack");
  expect(g.pending?.player).toBe(0);
  return choose(g, ["0"]);
}

test("裹蜜虫按备战数量攻击，首次昏厥后领取奖赏、换人，再使用一次招式", () => {
  let g = venue(fixture());
  g.players[0].active = pokemon(applin, ["GRA"]);
  g.players[0].bench = [pokemon(grookey), pokemon(psyduck)];
  const evolution = card(dipplin);
  g.players[0].hand = [evolution, card("GRA")];
  const target = g.players[0].active.uid;
  illegal(g, { type: "evolve", card: evolution.uid, target: g.players[0].bench[0].uid });
  g = applyAction(g, 0, { type: "evolve", card: evolution.uid, target });
  g.players[1].active = pokemon(applin);
  const incoming = pokemon("023");
  g.players[1].bench = [incoming];
  g = hit(g);
  expect(g.pending?.effect).toBe("prizes");
  expect(g.players[1].active).toBeNull();
  g = choose(g, ["0"]);
  expect(g.players[0].prizes).toHaveLength(5);
  expect(g.pending?.effect).toBe("promote");
  expect(g.pending?.player).toBe(1);
  expect(projectGame(g, 0).pending).toBeNull();
  g = choose(g, [incoming.uid]);
  expect(g.turnNo).toBe(3);
  expect(projectGame(g, 1).pending).toBeNull();
  illegal(g, { type: "attach", card: g.players[0].hand[0].uid, target });
  illegal(g, { type: "attack", index: 0 });
  expect(() => choose(g, ["1"])).toThrow();
  g = repeat(g);
  expect(g.players[1].active!.damage).toBe(40);
  expect(g.turn).toBe(1);
  expect(g.turnNo).toBe(4);
  expect(g.pending).toBeNull();
  illegal(g, { type: "attack", index: 0 });
});

test("祭典乐舞允许跳过，无会场时只攻击一次，胜利时不追加招式", () => {
  const g = fixture();
  g.players[0].active = pokemon(dipplin, ["GRA"]);
  g.players[0].bench = [pokemon(applin)];
  const single = hit(g);
  expect(single.players[1].active!.damage).toBe(20);
  expect(single.turn).toBe(1);
  venue(g);
  const stopped = choose(hit(g), []);
  expect(stopped.players[1].active!.damage).toBe(20);
  expect(stopped.turn).toBe(1);
  g.players[1].active = pokemon(applin);
  g.players[1].active.damage = 20;
  const won = choose(hit(g), ["0"]);
  expect(won.winner).toBe(0);
  expect(won.pending).toBeNull();
  g.players[0].active.energy = [card("WAT")];
  illegal(g, { type: "attack", index: 0 });
});

test("招式学习器的招式不产生额外祭典乐舞攻击，回合结束弃掉学习器", () => {
  let g = venue(fixture());
  g.players[0].active = pokemon(dipplin, ["GRA"]);
  g.players[0].bench = [pokemon(applin)];
  g = equip(g, "kx-CSV5C-119");
  g = hit(g, 1);
  expect(g.pending?.effect).toBe("tmTarget");
  g = choose(g, []);
  expect(g.turn).toBe(1);
  expect(g.pending).toBeNull();
  expect(g.players[0].discard.some((c) => c.def === "kx-CSV5C-119")).toBe(true);
});

test("祭典会场立即恢复双方已附能宝可梦的特殊状态，附能后也恢复", () => {
  let g = fixture();
  g.players[0].active!.conditions = ["burn", "poison", "paralyzed"];
  g.players[0].active!.paralyzedOn = 2;
  g.players[1].active!.conditions = ["sleep", "poison"];
  g.players[1].active!.energy = [card("m2b-033")];
  const waiting = pokemon(grookey);
  waiting.conditions = ["confused"];
  g.players[0].bench = [waiting];
  g = play(g, festival);
  expect(g.players[0].active!.conditions).toEqual([]);
  expect(g.players[0].active!.paralyzedOn).toBeUndefined();
  expect(g.players[1].active!.conditions).toEqual([]);
  expect(g.players[0].bench[0].conditions).toEqual(["confused"]);
  const energy = card("GRA");
  const duplicate = card(festival);
  g.players[0].hand = [energy, duplicate];
  illegal(g, { type: "trainer", card: duplicate.uid });
  illegal(g, { type: "stadium" });
  g = applyAction(g, 0, { type: "attach", target: waiting.uid, card: energy.uid });
  expect(g.players[0].bench[0].conditions).toEqual([]);
  expect(() => play(g, "m2b-031")).toThrow();
});

test("祭典会场阻止新特殊状态，未附能者及会场离场后不获保护", () => {
  let g = venue(fixture());
  g.players[0].active = pokemon("m2b-002", ["PSY", "GRA"]);
  expect(hit(g).players[1].active!.conditions).toEqual([]);
  g.players[1].active!.energy = [];
  expect(hit(g).players[1].active!.conditions).toEqual(["confused"]);
  g.players[1].active!.energy = [card("GRA")];
  g = play(g, "m2b-031");
  expect(hit(g).players[1].active!.conditions).toEqual(["confused"]);
  const burn = venue(fixture());
  burn.players[0].active = pokemon("005", ["FIR"]);
  const protectedGame = hit(burn);
  expect(protectedGame.players[1].active!.damage).toBe(0);
  expect(protectedGame.players[1].active!.conditions).toEqual([]);
});

test("角金鱼潮旋每次独立抛币，正面强制选择一个战斗场能量，反面不弃牌", () => {
  let g = venue(fixture());
  g.players[0].active = pokemon(goldeen, ["GRA"]);
  illegal(g, { type: "attack", index: 0 });
  g.players[0].active.energy.push(card("WAT"));
  const extra = pokemon("019", ["PSY"]);
  g.players[1].bench = [extra];
  const selected = g.players[1].active!.energy[1];
  const before = g.randomLog.length;
  g.seed = 1;
  g = hit(g);
  expect(g.pending?.effect).toBe("opponentDiscard");
  expect(g.players[1].active!.damage).toBe(10);
  expect(() => choose(g, [])).toThrow();
  expect(() => choose(g, [extra.energy[0].uid])).toThrow();
  expect(() => choose(g, g.players[1].active!.energy.map((c) => c.uid))).toThrow();
  g = choose(g, [selected.uid]);
  expect(g.players[1].discard).toContainEqual(selected);
  expect(g.players[1].active!.energy).toHaveLength(1);
  g = repeat(g);
  expect(g.players[1].active!.damage).toBe(20);
  expect(g.players[1].active!.energy).toHaveLength(1);
  expect(g.randomLog.slice(before).map((r) => r.kind)).toEqual(["coin", "coin"]);
  expect(g.turn).toBe(1);
});

test("潮旋先结算能量选择再处理昏厥，抵抗之幕仅阻止弃能效果", () => {
  const g = fixture();
  g.players[0].active = pokemon(goldeen, ["GRA", "GRA"]);
  g.seed = 1;
  g.players[1].active = pokemon("023", ["m2b-033"]);
  g.players[1].active.damage = 320;
  const energy = g.players[1].active.energy[0];
  const pending = hit(g);
  expect(pending.pending?.effect).toBe("opponentDiscard");
  const knocked = choose(pending, [energy.uid]);
  expect(knocked.pending?.effect).toBe("prizes");
  expect(knocked.players[1].discard.filter((c) => c.uid === energy.uid)).toHaveLength(1);
  g.players[1].active = pokemon("ai-CSV10C-052", ["WAT"]);
  const immune = hit(g);
  expect(immune.players[1].active!.damage).toBe(10);
  expect(immune.players[1].active!.energy).toHaveLength(1);
  expect(immune.pending).toBeNull();
});

test("金鱼王从角金鱼进化，每次快速抽取造成60伤害并抽2张", () => {
  let g = venue(fixture());
  g.players[0].active = pokemon(goldeen);
  const evolution = card(seaking);
  g.players[0].hand = [evolution];
  g = applyAction(g, 0, { type: "evolve", card: evolution.uid, target: g.players[0].active.uid });
  illegal(g, { type: "attack", index: 0 });
  g.players[0].active!.energy = [card("m2b-034")];
  const draws = g.players[0].deck.slice(0, 4);
  g = hit(g);
  expect(g.players[0].hand).toEqual(draws.slice(0, 2));
  expect(g.players[1].active!.damage).toBe(60);
  expect(projectGame(g, 1).players[0].hand).toEqual([]);
  g = repeat(g);
  expect(g.players[0].hand).toEqual(draws);
  expect(g.players[1].active!.damage).toBe(120);
  expect(g.turn).toBe(1);
});

test("啃果虫找朋友只检索宝可梦并公开重洗，滚动冲撞需要草火各一个", () => {
  const g = fixture();
  g.players[0].active = pokemon(applin, ["GRA"]);
  const found = card(dipplin), other = card("GRA");
  g.players[0].deck = [found, other, card("053")];
  const pending = hit(g);
  expect(projectGame(pending, 1).pending).toBeNull();
  expect(() => choose(pending, [other.uid])).toThrow();
  const result = choose(pending, [found.uid]);
  expect(result.players[0].hand).toEqual([found]);
  expect(result.players[0].deck).toHaveLength(2);
  expect(result.log).toContain("展示：裹蜜虫");
  expect(result.randomLog.at(-1)?.kind).toBe("shuffle");
  g.players[0].active.energy.push(card("GRA"));
  illegal(g, { type: "attack", index: 1 });
  g.players[0].active.energy[1] = card("FIR");
  expect(hit(g, 1).players[1].active!.damage).toBe(30);
});

test("敲音猴与啪咚猴的招式依照草能量费用结算", () => {
  let g = fixture();
  g.players[0].active = pokemon(grookey, ["GRA"]);
  expect(hit(g).players[1].active!.damage).toBe(10);
  illegal(g, { type: "attack", index: 1 });
  g.players[0].active.energy.push(card("GRA"));
  expect(hit(g, 1).players[1].active!.damage).toBe(30);
  const evolution = card(thwackey);
  g.players[0].hand = [evolution];
  g = applyAction(g, 0, { type: "evolve", target: g.players[0].active.uid, card: evolution.uid });
  expect(hit(g).players[1].active!.damage).toBe(50);
  g.players[0].active!.energy.pop();
  illegal(g, { type: "attack", index: 0 });
});

test("咚咚大鼓要求祭典乐舞战斗宝可梦，每只每回合一次，检索内容保密", () => {
  let g = fixture();
  const first = pokemon(thwackey), second = pokemon(thwackey);
  g.players[0].bench = [first, second];
  const use: Action = { type: "ability", target: first.uid };
  illegal(g, use);
  g.players[0].active = pokemon(goldeen);
  const secret = card(ash);
  g.players[0].deck = [secret, card("GRA"), card("053"), card(applin)];
  expect(legalActions(g, 0)).toContainEqual(use);
  g = applyAction(g, 0, use);
  expect(projectGame(g, 1).pending).toBeNull();
  expect(projectGame(g, 0).pending!.options).toHaveLength(4);
  expect(() => choose(g, [])).toThrow();
  expect(() => choose(g, [first.uid])).toThrow();
  g = choose(g, [secret.uid]);
  expect(g.players[0].hand).toContainEqual(secret);
  expect(projectGame(g, 1).players[0].hand).toEqual([]);
  expect(g.log.join(" ")).not.toContain("圣灰");
  expect(g.randomLog.at(-1)?.kind).toBe("shuffle");
  illegal(g, use);
  g = applyAction(g, 0, { type: "ability", target: second.uid });
  g = choose(g, [g.pending!.options[0].id]);
  expect(g.players[0].hand).toHaveLength(2);
  g = applyAction(g, 0, { type: "end" });
  g = applyAction(g, 1, { type: "end" });
  expect(legalActions(g, 0)).toContainEqual(use);
  g.players[0].deck = [];
  illegal(g, use);
});

test("虫滚泥反伤可令自身昏厥，虫甲圣按对手的实际能量个数增加伤害", () => {
  let g = fixture();
  g.players[0].active = pokemon(rellor);
  illegal(g, { type: "attack", index: 0 });
  g.players[0].active.energy = [card("GRA")];
  const recoil = hit(g);
  expect(recoil.players[0].active!.damage).toBe(10);
  expect(recoil.players[1].active!.damage).toBe(30);
  g.players[0].active.damage = 40;
  const ko = hit(g);
  expect(ko.players[0].active).toBeNull();
  expect(ko.pending?.player).toBe(1);
  g.players[0].active.damage = 0;
  const evolution = card(rabsca);
  g.players[0].hand = [evolution];
  g = applyAction(g, 0, { type: "evolve", target: g.players[0].active.uid, card: evolution.uid });
  g.players[1].active!.energy = [card("m2b-033"), card("WAT")];
  expect(hit(g).players[1].active!.damage).toBe(100);
  g.players[1].active!.energy = [];
  expect(hit(g).players[1].active!.damage).toBe(10);
  g.players[0].active!.energy = [card("WAT")];
  illegal(g, { type: "attack", index: 0 });
  illegal(g, { type: "ability", target: g.players[0].active!.uid });
});

test("球形护盾阻止备战伤害和招式效果，不阻止特性放置指示物", () => {
  const g = fixture();
  const shield = pokemon(rabsca), bench = pokemon(grookey);
  g.players[1].bench = [shield, bench];
  g.players[0].active = pokemon("010", ["WAT", "GRA", "GRA"]);
  const snipe = choose(hit(g, 1), [bench.uid]);
  expect(snipe.players[1].bench[1].damage).toBe(0);
  const activeHit = choose(hit(g, 1), [g.players[1].active!.uid]);
  expect(activeHit.players[1].active!.damage).toBe(60);
  g.players[0].active = pokemon("m2b-007", ["FIR", "PSY"]);
  const phantom = choose(hit(g, 1), [shield.uid, bench.uid, bench.uid, bench.uid, bench.uid, bench.uid]);
  expect(phantom.players[1].active!.damage).toBe(200);
  expect(phantom.players[1].bench.map((m) => m.damage)).toEqual([0, 0]);
  g.players[0].active = pokemon("026", ["GRA"]);
  g.seed = 1;
  const energy = g.players[1].active!.energy[0];
  const moved = choose(choose(hit(g), [energy.uid]), [bench.uid]);
  expect(moved.players[1].active!.energy).toContainEqual(energy);
  expect(moved.players[1].bench[1].energy).toHaveLength(0);
  const hawlucha = card("kx-CSV1C-079");
  g.players[0].hand = [hawlucha];
  const entry = applyAction(g, 0, { type: "place", card: hawlucha.uid, position: "bench" });
  const ability = choose(entry, [shield.uid, bench.uid]);
  expect(ability.players[1].bench.map((m) => m.damage)).toEqual([10, 10]);
});

test("战斗场虫甲圣在同一次招式伤害结算完毕之前持续保护备战区", () => {
  const g = fixture();
  g.players[0].active = pokemon("30-007", ["LIG", "GRA"]);
  g.players[1].active = pokemon(rabsca);
  g.players[1].active.damage = 20;
  const target = pokemon(grookey);
  g.players[1].bench = [target];
  const result = choose(hit(g, 1), [target.uid]);
  expect(result.players[1].active).toBeNull();
  expect(result.players[1].bench[0].damage).toBe(0);
  expect(result.pending?.effect).toBe("prizes");
});

test("湿气在任一方场上消除双方咒怨炸弹，离场后恢复，冲撞需要两个能量", () => {
  for (const id of ["kx-CSV8C-082", "kx-CSV8C-083"]) {
    for (const side of [0, 1] as Seat[]) {
      const g = fixture();
      const bomb = pokemon(id);
      g.players[0].bench = [bomb];
      g.players[side].bench.push(pokemon(psyduck));
      const use: Action = { type: "ability", target: bomb.uid };
      expect(abilityEnabled(g, bomb)).toBe(false);
      illegal(g, use);
      g.players[side].bench.pop();
      const pending = applyAction(g, 0, use);
      const result = choose(pending, [g.players[1].active!.uid]);
      expect(result.players[1].active!.damage).toBe(id.endsWith("082") ? 50 : 130);
      expect(result.players[0].bench).toHaveLength(0);
    }
  }
  const g = fixture();
  g.players[0].active = pokemon(psyduck, ["GRA"]);
  illegal(g, { type: "attack", index: 0 });
  illegal(g, { type: "ability", target: g.players[0].active.uid });
  g.players[0].active.energy.push(card("WAT"));
  expect(hit(g).players[1].active!.damage).toBe(20);
});

test("英勇手镯仅给无规则宝可梦攻击战斗场ex加30，阻碍之塔使其失效", () => {
  let g = fixture();
  g.players[0].active = pokemon(grookey, ["GRA"]);
  g = equip(g, bracelet);
  expect(hit(g).players[1].active!.damage).toBe(40);
  expect(() => play(g, bracelet)).toThrow();
  g.players[1].active = pokemon("019");
  expect(hit(g).players[1].active!.damage).toBe(10);
  g.players[1].active = pokemon("023");
  g.stadium = { card: card("kx-CSV8C-203"), owner: 1 };
  expect(hit(g).players[1].active!.damage).toBe(10);
  const ex = equip(fixture(), bracelet);
  expect(hit(ex, 1).players[1].active!.damage).toBe(70);
});

test("活力头带只加战斗场伤害，不增加备战伤害、反伤或无伤害招式", () => {
  let g = fixture();
  g.players[0].active = pokemon("30-007", ["LIG", "GRA"]);
  const bench = pokemon(grookey);
  g.players[1].bench = [bench];
  g = equip(g, band);
  expect(() => play(g, band)).toThrow();
  const attacked = choose(hit(g, 1), [bench.uid]);
  expect(attacked.players[1].active!.damage).toBe(60);
  expect(attacked.players[1].bench[0].damage).toBe(20);
  const self = fixture();
  self.players[0].active = pokemon(rellor, ["GRA"]);
  const recoil = hit(equip(self, band));
  expect(recoil.players[0].active!.damage).toBe(10);
  expect(recoil.players[1].active!.damage).toBe(40);
  const empty = fixture();
  empty.players[0].active = pokemon(dipplin, ["GRA"]);
  expect(hit(equip(empty, band)).players[1].active!.damage).toBe(0);
});

test("气球降低撤退费用至最低0，服从道具封锁、撤退限制及特殊能量支付", () => {
  let g = fixture();
  g.players[0].active = pokemon(dipplin);
  const incoming = pokemon(grookey);
  g.players[0].bench = [incoming];
  illegal(g, { type: "retreat" });
  g = equip(g, balloon);
  const retreat = applyAction(g, 0, { type: "retreat" });
  expect(retreat.pending?.effect).toBe("switch");
  const switched = choose(retreat, [incoming.uid]);
  expect(switched.players[0].active!.uid).toBe(incoming.uid);
  expect(switched.players[0].discard).toHaveLength(0);
  illegal(switched, { type: "retreat" });
  g.stadium = { card: card("kx-CSV8C-203"), owner: 1 };
  illegal(g, { type: "retreat" });
  delete g.stadium;
  g.players[0].active!.trappedTurn = g.turnNo;
  illegal(g, { type: "retreat" });
  const heavy = fixture();
  heavy.players[0].active = pokemon("ai-CSV10C-085", ["ai-CSV10C-222"]);
  heavy.players[0].bench = [incoming];
  const payment = applyAction(equip(heavy, balloon), 0, { type: "retreat" });
  expect(payment.pending?.context.amount).toBe(1);
  const paid = choose(payment, [heavy.players[0].active.energy[0].uid]);
  expect(paid.players[0].discard.some((c) => c.def === "ai-CSV10C-222")).toBe(true);
});

test("乌栗互换不消耗撤退，不能同时选择增伤或重复使用支援者", () => {
  let g = fixture();
  const incoming = pokemon(grookey, ["GRA"]);
  g.players[0].bench = [incoming];
  g.players[0].active!.conditions = ["sleep"];
  g = play(g, kieran);
  expect(() => choose(g, ["switch", "damage"])).toThrow();
  g = choose(g, ["switch"]);
  expect(() => choose(g, [g.players[1].active!.uid])).toThrow();
  g = choose(g, [incoming.uid]);
  expect(top(g.players[0].active!).id).toBe(grookey);
  expect(g.players[0].retreated).toBe(false);
  expect(g.players[0].bench[0].conditions).toEqual([]);
  expect(() => play(g, kieran)).toThrow();
  expect(hit(g).players[1].active!.damage).toBe(10);
  const first = fixture();
  first.players[0].turns = 1;
  expect(() => play(first, kieran)).toThrow();
});

test("乌栗增伤与英勇手镯在弱点前叠加，祭典两次有效且下一回合失效", () => {
  let g = venue(fixture());
  g.players[0].active = pokemon(dipplin, ["GRA"]);
  g.players[0].bench = [pokemon(applin)];
  g = equip(g, bracelet);
  g = choose(play(g, kieran), ["damage"]);
  const weak = structuredClone(g);
  weak.players[1].active = pokemon("30-017");
  expect(hit(weak).players[1].active!.damage).toBe(160);
  const normal = structuredClone(g);
  normal.players[1].active = pokemon("019");
  expect(hit(normal).players[1].active!.damage).toBe(20);
  g = repeat(hit(g));
  expect(g.players[1].active!.damage).toBe(160);
  g = applyAction(g, 1, { type: "end" });
  expect(hit(g).players[1].active!.damage).toBe(210);
  const alone = play(fixture(), kieran);
  expect(() => choose(alone, ["switch"])).toThrow();
  expect(choose(alone, ["damage"]).players[0].supporter).toBe(true);
});

for (const [id, valid, invalid, limit, revealed] of [
  [ash, grookey, "053", 5, "敲音猴"],
  [manual, "053", grookey, 2, "妮莫"],
] as const) {
  test(`${id} 只回收指定类别，限制数量、公开并重洗，不能在物品封锁下使用`, () => {
    const g = fixture();
    const item = card(id);
    const wrong = card(invalid);
    g.players[0].hand = [item];
    g.players[0].discard = [wrong, card("GRA")];
    const action: Action = { type: "trainer", card: item.uid };
    illegal(g, action);
    const eligible = Array.from({ length: limit + 1 }, () => card(valid));
    g.players[0].discard.push(...eligible);
    g.players[0].itemLockTurn = g.turnNo;
    illegal(g, action);
    delete g.players[0].itemLockTurn;
    expect(legalActions(g, 0)).toContainEqual(action);
    const pending = applyAction(g, 0, action);
    expect(projectGame(pending, 1).pending).toBeNull();
    expect(() => choose(pending, [wrong.uid])).toThrow();
    expect(() => choose(pending, [])).toThrow();
    expect(() => choose(pending, eligible.map((c) => c.uid))).toThrow();
    expect(() => choose(pending, [eligible[0].uid, eligible[0].uid])).toThrow();
    const selected = eligible.slice(0, limit);
    const result = choose(pending, selected.map((c) => c.uid));
    expect(result.players[0].deck).toHaveLength(g.players[0].deck.length + limit);
    for (const c of selected) {
      expect(result.players[0].deck).toContainEqual(c);
      expect(result.players[0].discard).not.toContainEqual(c);
    }
    expect(result.players[0].discard).toContainEqual(wrong);
    expect(result.players[0].discard).toContainEqual(item);
    expect(result.players[0].discard).toContainEqual(eligible[limit]);
    expect(result.players[0].hand).toHaveLength(0);
    expect(result.randomLog.length).toBeGreaterThan(g.randomLog.length);
    expect(result.randomLog.at(-1)?.kind).toBe("shuffle");
    expect(projectGame(result, 1).log).toContain("展示：" + selected.map(() => revealed).join("、"));
    const partial = choose(pending, [eligible[0].uid]);
    expect(partial.players[0].deck).toHaveLength(g.players[0].deck.length + 1);
  });
}

import { describe, expect, it } from "vitest";
import { applyAction, legalActions, projectGame } from "../shared/engine";
import { maxHp } from "../shared/card-rules";
import { top } from "../shared/catalog";
import { card, pokemon, fixture, choose } from "./helpers";
import type { Game, Action } from "../shared/types";

const fire = "ai-CSV9.5C-023",
  leaf = "ai-CSV9.5C-006",
  eevee = "ai-CSV9C-153",
  rainbow = "ai-CSV9.5C-140";
const owl = "ai-CSV9C-155",
  hoot = "ai-CSV9C-154",
  awake = "ai-CSV9.5C-141",
  bird = "ai-CSV4C-101",
  basicBird = "ai-151C-016";
const jet = "ai-CSV4C-129",
  crystal = "ai-CSV8C-186",
  well = "ai-CSV8C-067",
  turtle = "ai-CSV9C-175",
  bear = "ai-CSV8C-172";
const cave = "ai-CSV9C-207",
  mountain = "ai-CSV7C-201",
  fan = "ai-CSV9C-161";
function game(id: string, energies: string[] = []) {
  const g = fixture();
  g.players[0].active = pokemon(id, energies);
  return g;
}
function play(g: Game, id: string) {
  const c = card(id);
  g.players[0].hand.push(c);
  return applyAction(g, 0, { type: "trainer", card: c.uid });
}
const hit = (g: Game, index = 0) =>
  applyAction(g, 0, { type: "attack", index });
const pick = (g: Game, ...indexes: number[]) =>
  choose(
    g,
    indexes.map((i) => g.pending!.options[i].id),
  );
const ability = (g: Game, target = g.players[0].active!.uid) =>
  applyAction(g, 0, { type: "ability", target });
function invalid(g: Game, a: Action) {
  expect(() => applyAction(g, 0, a)).toThrow();
  expect(legalActions(g, 0)).not.toContainEqual(a);
}
function evolution(
  g: Game,
  id: string,
  target = g.players[0].active!.uid,
): Action {
  const c = card(id);
  g.players[0].hand.push(c);
  return { type: "evolve", card: c.uid, target };
}

describe("火伊布与猫头夜鹰印刷版本", () => {
  it("斗子分别检索进化和特殊能量，拒绝基础宝可梦及第二张支援者", () => {
    let g = fixture();
    const cards = [eevee, fire, jet, "WAT"].map(card);
    g.players[0].deck = cards;
    g = play(g, "ai-CSV10.6C-085");
    expect(projectGame(g, 1).pending).toBeNull();
    expect(() => choose(g, [cards[0].uid])).toThrow();
    g = choose(g, [cards[1].uid]);
    expect(() => choose(g, [cards[2].uid, cards[3].uid])).toThrow();
    g = choose(g, [cards[2].uid]);
    expect(g.players[0].hand.map((c) => c.def)).toEqual([fire, jet]);
    expect(g.log.join("")).toContain("喷射能量");
    expect(() => play(g, "ai-CSV10.6C-085")).toThrow();
  });
  it("璀璨结晶可抵任意一种属性，阻碍之塔和非太晶不享受减费", () => {
    let g = game(fire, ["WAT", "LIG"]);
    invalid(g, { type: "attack", index: 1 });
    g = pick(play(g, crystal), 0);
    expect(hit(g, 1).players[1].active!.damage).toBe(280);
    g.stadium = { owner: 1, card: card("kx-CSV8C-203") };
    invalid(g, { type: "attack", index: 1 });
    const ordinary = pick(play(game(hoot), crystal), 0);
    invalid(ordinary, { type: "attack", index: 0 });
    expect(() => play(ordinary, crystal)).toThrow();
  });
  it("喷射能量从手牌换入，提供无能量并可支付撤退", () => {
    let g = game("012");
    const b = pokemon(hoot),
      e = card(jet);
    g.players[0].bench = [b];
    g.players[0].hand = [e, card("WAT")];
    g = applyAction(g, 0, { type: "attach", card: e.uid, target: b.uid });
    expect(g.players[0].active!.uid).toBe(b.uid);
    expect(g.players[0].retreated).toBe(false);
    invalid(g, {
      type: "attach",
      card: g.players[0].hand[0].uid,
      target: b.uid,
    });
    expect(hit(g).turn).toBe(1);
    g = pick(pick(applyAction(g, 0, { type: "retreat" }), 0), 0);
    expect(g.players[0].discard).toContainEqual(e);
    expect(top(g.players[0].active!).id).toBe("012");
    const active = game(well, [jet, jet, jet]);
    invalid(active, { type: "attack", index: 1 });
  });
  it("应援从手牌附着喷射能量也触发互换", () => {
    const g = game("025", ["WAT"]);
    g.players[0].hand = [card(jet)];
    g.players[0].bench = [pokemon(hoot)];
    expect(top(pick(pick(hit(g), 0), 1).players[0].active!).id).toBe(hoot);
  });
  it("水井面具禁止撤退，水泵必须回收三个能量才可追加备战伤害", () => {
    const g = game(well, ["WAT", jet, "FIR"]);
    g.players[1].bench = [pokemon(bear), pokemon(turtle)];
    const trapped = hit(g);
    expect(trapped.players[1].active!.damage).toBe(20);
    expect(() => applyAction(trapped, 1, { type: "retreat" })).toThrow();
    const cost = hit(g, 1);
    expect(() => pick(cost, 0, 1)).toThrow();
    expect(pick(cost).players[0].active!.energy).toHaveLength(3);
    const target = pick(cost, 0, 1, 2);
    expect(() => choose(target, [g.players[1].active!.uid])).toThrow();
    const done = pick(target, 0);
    expect(done.players[1].active!.damage).toBe(100);
    expect(done.players[1].bench[0].damage).toBe(120);
    expect(done.players[0].active!.energy).toHaveLength(0);
    expect(done.players[0].deck.length).toBe(g.players[0].deck.length + 3);
    expect(pick(target, 1).players[1].bench[1].damage).toBe(0);
  });
  it("巢穴球只能放基础且遵守备战上限", () => {
    let g = fixture();
    g.players[0].deck = [card(owl), card(hoot)];
    g = play(g, "ai-CSVH1C-043");
    expect(() => choose(g, [g.players[0].deck[0].uid])).toThrow();
    g = pick(g, 0);
    expect(top(g.players[0].bench[0]).id).toBe(hoot);
    g.players[0].bench = Array.from({ length: 5 }, () => pokemon(hoot));
    expect(() => play(g, "ai-CSVH1C-043")).toThrow();
  });
  it("CSVH6C-031仅转移基本能量到其他宝可梦", () => {
    let g = game(hoot, [jet, "WAT"]);
    g.players[0].bench = [pokemon(eevee)];
    g = pick(play(g, "h6-031"), 0);
    expect(() => choose(g, [g.players[0].active!.energy[0].uid])).toThrow();
    g = pick(g, 0);
    expect(() => choose(g, [g.players[0].active!.uid])).toThrow();
    g = pick(g, 0);
    expect(g.players[0].bench[0].energy[0].def).toBe("WAT");
    expect(g.players[0].active!.energy[0].def).toBe(jet);
  });
  it("三刺击独立投币三次并按正面计伤", () => {
    invalid(game(hoot), { type: "attack", index: 0 });
    const outcomes = new Set<number>();
    for (let seed = 1; seed <= 64; seed++) {
      const g = game(hoot, ["WAT"]);
      g.seed = seed;
      g.randomLog = [];
      const result = hit(g);
      const flips = result.randomLog.filter((r) => r.kind === "coin");
      expect(flips).toHaveLength(3);
      expect(result.players[1].active!.damage).toBe(
        flips.filter((r) => r.result >= 0.5).length * 10,
      );
      outcomes.add(result.players[1].active!.damage);
    }
    expect(outcomes.size).toBeGreaterThan(1);
  });
  it("燃烧充能附给同一只，红玉髓封锁下个己方回合", () => {
    let g = game(fire, ["FIR", "WAT", "LIG"]);
    g.players[0].bench = [pokemon(eevee)];
    g.players[0].deck = ["GRA", "WAT", jet, "FIR"].map(card);
    const charge = hit(g);
    expect(() => choose(charge, [g.players[0].deck[2].uid])).toThrow();
    const result = pick(pick(charge, 0, 1), 1);
    expect(result.players[0].bench[0].energy.map((e) => e.def)).toEqual([
      "GRA",
      "WAT",
    ]);
    expect(result.players[1].active!.damage).toBe(130);
    g = applyAction(hit(g, 1), 1, { type: "end" });
    invalid(g, { type: "attack", index: 0 });
    invalid(g, { type: "attack", index: 1 });
  });
  it("玻璃喇叭要求太晶，分别附给不同无属性备战宝可梦", () => {
    const g = game(hoot);
    g.players[0].bench = [pokemon(eevee), pokemon(awake), pokemon("021")];
    g.players[0].discard = ["FIR", "WAT", jet].map(card);
    expect(() => play(g, "ai-CSV9C-178")).toThrow();
    g.players[0].active = pokemon(turtle);
    const targets = play(g, "ai-CSV9C-178");
    expect(() => pick(targets, 0, 0)).toThrow();
    expect(() => choose(targets, [g.players[0].bench[2].uid])).toThrow();
    const first = pick(targets, 0, 1);
    expect(() => choose(first, [g.players[0].discard[2].uid])).toThrow();
    const result = pick(pick(first, 1), 0);
    expect(result.players[0].bench.map((m) => m.energy.length)).toEqual([
      1, 1, 0,
    ]);
    expect(result.players[0].attached).toBe(false);
  });
  it("同盟打击后攻首回合受限，皇冠蛋白石仅防非无属性基础招式伤害", () => {
    const g = game(turtle, ["GRA", "WAT", "LIG"]);
    g.players[0].bench = [pokemon(hoot), pokemon(awake)];
    g.first = 1;
    g.players[0].turns = 1;
    invalid(g, { type: "attack", index: 0 });
    g.players[0].turns = 2;
    expect(hit(g).players[1].active!.damage).toBe(60);
    const shield = hit(g, 1);
    expect(shield.players[1].active!.damage).toBe(180);
    shield.players[1].active = pokemon(well, ["WAT"]);
    const bound = applyAction(shield, 1, { type: "attack", index: 0 });
    expect(bound.players[0].active!.damage).toBe(0);
    expect(bound.players[0].active!.trappedTurn).toBe(bound.turnNo);
    shield.players[1].active = pokemon(awake, ["WAT", "FIR"]);
    expect(
      applyAction(shield, 1, { type: "attack", index: 0 }).players[0].active!
        .damage,
    ).toBe(20);
    shield.players[1].active = pokemon("022", ["WAT", "LIG"]);
    expect(
      applyAction(shield, 1, { type: "attack", index: 0 }).players[0].active!
        .damage,
    ).toBe(30);
  });
  it("不眠清除睡眠，监视塔使不眠失效", () => {
    const g = game(awake, ["WAT", "FIR"]);
    g.players[0].active!.conditions = ["sleep"];
    expect(hit(g).players[1].active!.damage).toBe(20);
    g.stadium = { owner: 1, card: card("kx-CSV10C-219") };
    invalid(g, { type: "attack", index: 0 });
    g.players[0].active!.conditions = [];
    g.players[0].active!.energy.pop();
    invalid(g, { type: "attack", index: 0 });
  });
  it("音速搜索不公开手牌且全场己方共享次数，狂风呼啸可弃竞技场", () => {
    let g = game(bird, ["WAT", "FIR"]);
    g.players[0].bench = [pokemon(bird)];
    g.players[0].deck = [card(jet), card("FIR"), card(hoot)];
    g = ability(g);
    expect(projectGame(g, 1).pending).toBeNull();
    expect(() => pick(g)).toThrow();
    g = pick(g, 0);
    expect(g.players[0].hand[0].def).toBe(jet);
    expect(projectGame(g, 1).log.join("")).not.toContain("喷射能量");
    invalid(g, { type: "ability", target: g.players[0].bench[0].uid });
    g.stadium = { owner: 1, card: card(cave) };
    const wind = hit(g);
    expect(pick(wind).stadium).toBeDefined();
    const result = pick(wind, 0);
    expect(result.stadium).toBeUndefined();
    expect(result.players[1].discard.at(-1)!.def).toBe(cave);
    expect(result.players[1].active!.damage).toBe(120);
    expect(applyAction(g, 0, { type: "retreat" }).pending!.effect).toBe(
      "switch",
    );
  });
  it("寻找宝石仅手牌进化且有太晶时可选，拒绝非训练家", () => {
    let g = game(hoot, ["WAT", "LIG"]);
    g.players[0].deck = ["041", "053", "WAT"].map(card);
    const evolve = evolution(g, owl);
    expect(applyAction(g, 0, evolve).pending).toBeNull();
    g.players[0].bench = [pokemon(turtle)];
    g = applyAction(g, 0, evolve);
    expect(pick(g).players[0].hand).toHaveLength(0);
    g = pick(g, 0);
    expect(() => choose(g, [g.players[0].deck[2].uid])).toThrow();
    g = pick(g, 0, 1);
    expect(g.players[0].hand).toHaveLength(2);
    invalid(g, { type: "ability", target: g.players[0].active!.uid });
    expect(hit(g).players[1].active!.damage).toBe(60);
  });
  it("绿叶风暴按能量单位计数，苔纹玛瑙只回复己方备战", () => {
    const g = game(leaf, ["GRA", "FIR", "WAT"]);
    g.players[1].bench = [pokemon("023", ["m2b-033"])];
    expect(hit(g).players[1].active!.damage).toBe(240);
    g.players[0].active!.damage = 40;
    g.players[0].bench = [pokemon(bear), pokemon(hoot)];
    g.players[0].bench[0].damage = 130;
    g.players[0].bench[1].damage = 30;
    const r = hit(g, 1);
    expect(r.players[0].bench.map((m) => m.damage)).toEqual([30, 0]);
    expect(r.players[0].active!.damage).toBe(40);
    expect(r.players[1].active!.damage).toBe(230);
    g.players[0].active!.energy.pop();
    invalid(g, { type: "attack", index: 1 });
  });
  it("空手道王的修炼只增加对战斗ex的伤害且受支援者限制", () => {
    const g = play(game(well, ["WAT", "WAT", "FIR"]), "ai-CSVH4EC-044");
    expect(() => play(g, "ai-CSVH4EC-044")).toThrow();
    g.players[1].bench = [pokemon(bear)];
    const r = pick(pick(hit(g, 1), 0, 1, 2), 0);
    expect(r.players[1].active!.damage).toBe(140);
    expect(r.players[1].bench[0].damage).toBe(120);
    g.players[1].active = pokemon("019");
    expect(hit(g).players[1].active!.damage).toBe(20);
    const next = applyAction(applyAction(g, 0, { type: "end" }), 1, {
      type: "end",
    });
    next.players[1].active = pokemon("023");
    expect(hit(next).players[1].active!.damage).toBe(20);
  });
  it("白蕾雅恰好两奖时可用，仅太晶招式击倒战斗宝可梦多取一奖", () => {
    const g = game(rainbow, ["FIR", "WAT", "LIG"]);
    expect(() => play(g, "ai-CSV9C-202")).toThrow();
    g.players[1].prizes.splice(2);
    g.players[1].active = pokemon("012");
    g.players[1].active!.damage = 40;
    g.players[1].bench = [pokemon(hoot)];
    const boost = play(g, "ai-CSV9C-202");
    const result = hit(boost);
    expect(result.pending!.min).toBe(3);
    expect(pick(result, 0, 1, 2).players[0].prizes).toHaveLength(3);
    boost.players[0].active = pokemon(bear, [
      "WAT",
      "WAT",
      "FIR",
      "FIR",
      "GRA",
    ]);
    expect(hit(boost).pending!.min).toBe(2);
  });
  it("重力山立即降低双方二阶HP并结算昏厥，不能重复放置", () => {
    const g = game(bird);
    g.players[1].active!.damage = 300;
    g.players[1].bench = [pokemon(hoot)];
    const r = play(g, mountain);
    expect(maxHp(r.players[0].active!, r)).toBe(250);
    expect(r.players[1].active).toBeNull();
    expect(r.pending!.min).toBe(2);
    const clean = play(game(bird), mountain);
    expect(() => play(clean, mountain)).toThrow();
  });
  it("波波只呼唤最多两只基础，撞击需要两个能量", () => {
    const g = game(basicBird, ["FIR"]);
    g.players[0].deck = [hoot, awake, owl, eevee].map(card);
    invalid(g, { type: "attack", index: 1 });
    const ask = hit(g);
    expect(() => pick(ask, 0, 1, 2)).toThrow();
    expect(() => choose(ask, [g.players[0].deck[2].uid])).toThrow();
    expect(pick(ask, 0, 1).players[0].bench.map((m) => top(m).id)).toEqual([
      hoot,
      awake,
    ]);
    g.players[0].active!.energy.push(card("WAT"));
    expect(hit(g, 1).players[1].active!.damage).toBe(20);
  });
  it("零之大空洞允许八只，移除后由持有者先弃超限备战及附卡", () => {
    let g = play(game(turtle), cave);
    for (let i = 0; i < 8; i++) {
      const c = card(hoot);
      g.players[0].hand.push(c);
      g = applyAction(g, 0, { type: "place", position: "bench", card: c.uid });
    }
    const extra = card(hoot);
    g.players[0].hand.push(extra);
    invalid(g, { type: "place", position: "bench", card: extra.uid });
    g.players[0].bench[0].energy = [card(jet)];
    g.players[1].bench = Array.from({ length: 6 }, () => pokemon(hoot));
    g = applyAction(g, 0, { type: "end" });
    const stadium = card(mountain);
    g.players[1].hand.push(stadium);
    g = applyAction(g, 1, { type: "trainer", card: stadium.uid });
    expect(g.pending!.player).toBe(0);
    expect(() => pick(g, 0, 1)).toThrow();
    g = pick(g, 0, 1, 2);
    expect(g.players[0].discard.some((c) => c.def === jet)).toBe(true);
    expect(g.pending!.player).toBe(1);
    g = pick(g, 0);
    expect(g.players.map((p) => p.bench.length)).toEqual([5, 5]);
  });
  it("神奇糖果跳过比比鸟，拒绝首回合及刚出场的波波", () => {
    const g = game(basicBird);
    g.players[0].hand = [card(bird)];
    g.players[0].turns = 1;
    expect(() => play(g, "ai-CSVH1C-045")).toThrow();
    g.players[0].turns = 2;
    g.players[0].active!.entered = g.turnNo;
    expect(() => play(g, "ai-CSVH1C-045")).toThrow();
    g.players[0].active!.entered = 0;
    const result = pick(pick(play(g, "ai-CSVH1C-045"), 0), 0);
    expect(result.players[0].active!.cards.map((c) => c.def)).toEqual([
      basicBird,
      bird,
    ]);
  });
  it("席蓝最多展示三张ex，不接受普通宝可梦", () => {
    const g = fixture();
    g.players[0].deck = [fire, leaf, bear, well, hoot].map(card);
    const ask = play(g, "ai-CSV9C-198");
    expect(() => pick(ask, 0, 1, 2, 3)).toThrow();
    expect(() => choose(ask, [g.players[0].deck[4].uid])).toThrow();
    const r = pick(ask, 0, 1, 2);
    expect(r.players[0].hand.map((c) => c.def)).toEqual([fire, leaf, bear]);
    expect(r.log.at(-1)).toContain("叶伊布ex");
  });
  it("突进进化只在战斗场生效，突击反伤10", () => {
    const g = game(eevee, ["FIR", "WAT"]);
    const r = hit(g);
    expect(r.players[0].active!.damage).toBe(10);
    expect(r.players[1].active!.damage).toBe(30);
    g.players[0].turns = 1;
    g.players[0].active!.entered = g.turnNo;
    g.players[0].bench = [pokemon(eevee)];
    invalid(g, evolution(g, fire, g.players[0].bench[0].uid));
    const action = evolution(g, leaf);
    expect(top(applyAction(g, 0, action).players[0].active!).id).toBe(leaf);
    g.stadium = { owner: 1, card: card("kx-CSV10C-219") };
    invalid(g, action);
  });
  it("虹色因子只允许从伊布进化的ex且遵守出场回合限制", () => {
    const g = game(rainbow, ["FIR", "WAT", "LIG"]);
    expect(hit(g).players[1].active!.damage).toBe(200);
    invalid(g, evolution(g, "016"));
    const action = evolution(g, fire);
    g.players[0].active!.entered = g.turnNo;
    invalid(g, action);
    g.players[0].active!.entered = 0;
    g.players[0].turns = 1;
    invalid(g, action);
    g.players[0].turns = 2;
    expect(top(applyAction(g, 0, action).players[0].active!).id).toBe(fire);
    g.stadium = { owner: 0, card: card("kx-CSV10C-219") };
    invalid(g, action);
  });
  it("老练招式按对手已取奖减费，血月封锁下一己方回合", () => {
    const g = game(bear, ["FIR"]);
    invalid(g, { type: "attack", index: 0 });
    g.players[1].prizes.splice(2);
    const r = hit(g);
    expect(r.players[1].active!.damage).toBe(240);
    invalid(applyAction(r, 1, { type: "end" }), { type: "attack", index: 0 });
    g.stadium = { owner: 0, card: card("kx-CSV10C-219") };
    invalid(g, { type: "attack", index: 0 });
    delete g.stadium;
    g.suddenDeath = true;
    g.players[1].prizes.splice(1);
    invalid(g, { type: "attack", index: 0 });
  });
  it("风扇呼唤仅首回合共享一次，突击登陆需要竞技场", () => {
    let g = game(fan, ["FIR"]);
    invalid(g, { type: "ability", target: g.players[0].active!.uid });
    expect(hit(g).players[1].active!.damage).toBe(0);
    g.stadium = { owner: 0, card: card(cave) };
    expect(hit(g).players[1].active!.damage).toBe(70);
    g.players[0].turns = 1;
    g.players[0].bench = [pokemon("m2a-012")];
    g.players[0].deck = [hoot, awake, owl, bear, "021"].map(card);
    g = ability(g);
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual([
      hoot,
      awake,
      owl,
    ]);
    expect(() => choose(g, [g.players[0].deck[3].uid])).toThrow();
    g = pick(g, 0, 1, 2);
    expect(g.players[0].hand).toHaveLength(3);
    invalid(g, { type: "ability", target: g.players[0].bench[0].uid });
  });
});

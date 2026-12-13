import { describe, it, expect } from "vitest";
import { CARDS, DECKS, board, top } from "../shared/catalog";
import {
  applyAction,
  legalActions,
  projectGame,
  createGame,
} from "../shared/engine";
import {
  attacks,
  energyUnits,
  hasEnergy,
  benchLimit,
} from "../shared/card-rules";
import {
  card,
  pokemon,
  fixture,
  choose,
  autoChoices,
  started,
} from "./helpers";
import type { Game, DeckId } from "../shared/types";
const play = (g: Game, id: string) => {
  const c = card(id);
  g.players[0].hand.push(c);
  return applyAction(g, 0, { type: "trainer", card: c.uid });
};
const ability = (g: Game, target: string) =>
  applyAction(g, 0, { type: "ability", target });
describe("master strategy decks", () => {
  it("allocates all six Phantom Dive counters atomically across multiple opposing bench Pokémon", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2b-007", ["m2b-033"]);
    const a = pokemon("m2a-001"),
      b = pokemon("m2a-010");
    g.players[1].bench = [a, b];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(projectGame(g, 0).pending!.allocation).toEqual({ total: 6 });
    expect(projectGame(g, 1).pending).toBeNull();
    const ids = [a.uid, a.uid, b.uid, b.uid, b.uid, b.uid];
    expect(choose(g, ids)).toEqual(choose(JSON.parse(JSON.stringify(g)), ids));
    g = choose(g, ids);
    expect(g.players[1].bench.map((m) => m.damage)).toEqual([20, 40]);
    expect(g.turn).toBe(1);
    expect(g.pending).toBeNull();
  });
  it("rejects illegal counter totals and targets without changing the pending attack", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2b-007", ["m2b-033"]);
    g.players[1].bench = [pokemon("m2a-001")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    const target = g.players[1].bench[0].uid;
    for (const count of [0, 2, 5, 7])
      expect(() => choose(g, Array(count).fill(target))).toThrow();
    for (const id of [
      g.players[1].active!.uid,
      g.players[0].active!.uid,
      "unknown",
    ])
      expect(() => choose(g, Array(6).fill(id))).toThrow("备战");
    expect(g.players[1].bench[0].damage).toBe(0);
    expect(g.pending).not.toBeNull();
    const other = fixture();
    other.players[0].hand = [card("042"), card("PSY"), card("PSY")];
    const cost = applyAction(other, 0, {
      type: "trainer",
      card: other.players[0].hand[0].uid,
    });
    expect(() =>
      choose(cost, Array(2).fill(cost.pending!.options[0].id)),
    ).toThrow("重复");
  });
  it("resumes a partially assigned legacy Phantom Dive and commits the remaining counters at once", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2b-007", ["m2b-033"]);
    g.players[1].bench = [pokemon("m2a-001")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    const target = g.players[1].bench[0].uid;
    g = choose(g, [target]);
    expect(projectGame(g, 0).pending!.allocation!.total).toBe(5);
    g = choose(JSON.parse(JSON.stringify(g)), Array(5).fill(target));
    expect(g.players[1].bench[0].damage).toBe(60);
    expect(g.turn).toBe(1);
  });
  it("Sada requires an Ancient target and discard energy, and draws only after attaching", () => {
    let g = fixture();
    g.players[0].discard = [card("GRA")];
    expect(() => play(g, "m2a-026")).toThrow("目标");
    g.players[0].active = pokemon("m2a-008");
    g.players[0].discard = [];
    expect(() => play(g, "m2a-026")).toThrow("目标");
    g.players[0].discard = [card("GRA")];
    g = play(g, "m2a-026");
    g = choose(g, []);
    expect(g.players[0].hand).toHaveLength(2);
    // Previous failed attempts only changed this fixture hand, not any server state.
    g = fixture();
    g.players[0].active = pokemon("m2a-008");
    g.players[0].deck = [];
    g.players[0].discard = [card("GRA")];
    g = autoChoices(play(g, "m2a-026"));
    expect(g.players[0].active!.energy).toHaveLength(1);
  });
  it("resumes a retreat payment saved before master-deck support was installed", () => {
    let g = fixture();
    g.players[0].active = pokemon("023", ["WAT", "WAT", "WAT"]);
    g.players[0].bench = [pokemon("021")];
    g = applyAction(g, 0, { type: "retreat" });
    delete g.pending!.context.amount;
    g = JSON.parse(JSON.stringify(g));
    g = choose(
      g,
      g.pending!.options.slice(0, g.pending!.min).map((o) => o.id),
    );
    g = autoChoices(g);
    expect(top(g.players[0].active!).id).toBe("021");
  });
  it("Hydreigon can discard a Neo Upper card as two energy rather than forcing extra cards", () => {
    for (let seed = 1; seed < 50; seed++) {
      let g = fixture();
      g.seed = seed;
      g.players[0].active = pokemon("30-023", ["30-DAR"]);
      g.players[1].active = pokemon("m2b-007", ["m2b-033", "PSY"]);
      const neo = g.players[1].active.energy[0].uid;
      g = applyAction(g, 0, { type: "attack", index: 0 });
      if (g.pending?.context.amount !== 2) continue;
      g = choose(g, [neo]);
      expect(g.players[1].active!.energy.map((c) => c.def)).toEqual(["PSY"]);
      return;
    }
    throw Error("No two-head seed");
  });
  it("Noctowl searches trainers only on evolution from hand while a Tera Pokémon is in play", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2a-001");
    const owl = pokemon("m2a-010");
    g.players[0].bench = [owl];
    g.players[0].hand = [card("m2a-011")];
    g.players[0].deck = [card("m2a-028"), card("GRA"), card("m2a-031")];
    g = applyAction(g, 0, {
      type: "evolve",
      card: g.players[0].hand[0].uid,
      target: owl.uid,
    });
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual([
      "m2a-028",
      "m2a-031",
    ]);
    g = autoChoices(g);
    expect(() => ability(g, owl.uid)).toThrow("没有可使用");
    g = fixture();
    g.players[0].bench = [pokemon("m2a-010")];
    g.players[0].hand = [card("m2a-011")];
    g.players[0].active = pokemon("m2a-008");
    g = applyAction(g, 0, {
      type: "evolve",
      card: g.players[0].hand[0].uid,
      target: g.players[0].bench[0].uid,
    });
    expect(g.pending).toBeNull();
  });
  it("Rescue Board makes a damaged Pokémon retreat for free and Neo Upper can pay two retreat energy with one card", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2a-008");
    g.players[0].active.damage = 210;
    g.players[0].active.tools = [card("m2b-020")];
    g.players[0].bench = [pokemon("m2a-010")];
    g = autoChoices(applyAction(g, 0, { type: "retreat" }));
    expect(top(g.players[0].active!).id).toBe("m2a-010");
    g = fixture();
    g.players[0].active = pokemon("028", ["m2b-033", "PSY"]);
    g.players[0].bench = [pokemon("m2a-010")];
    const neo = g.players[0].active.energy[0].uid;
    g = applyAction(g, 0, { type: "retreat" });
    g = choose(g, [neo]);
    g = autoChoices(g);
    expect(g.players[0].bench[0].energy.map((c) => c.def)).toEqual(["PSY"]);
    expect(g.players[0].discard[0].def).toBe("m2b-033");
  });
  it("Area Zero replacement resolves both overflowing benches starting with the original owner", () => {
    let g = fixture();
    g.stadium = { card: card("m2a-031"), owner: 1 };
    for (const p of g.players) {
      p.active = pokemon("m2a-001");
      p.bench = Array.from({ length: 8 }, () => pokemon("m2a-010"));
    }
    g = play(g, "m2b-031");
    expect(g.pending!.player).toBe(1);
    g = choose(
      g,
      g.pending!.options.slice(0, 3).map((o) => o.id),
    );
    expect(g.pending!.player).toBe(0);
    g = choose(
      g,
      g.pending!.options.slice(0, 3).map((o) => o.id),
    );
    expect(g.players.map((p) => p.bench.length)).toEqual([5, 5]);
    expect(g.players[1].discard.some((c) => c.def === "m2a-031")).toBe(true);
  });
  it("TM Evolution expires even if the player only ends the turn", () => {
    let g = fixture();
    g.players[0].active!.tools = [card("m2b-022")];
    g = applyAction(g, 0, { type: "end" });
    expect(g.players[0].active!.tools).toEqual([]);
    expect(g.players[0].discard.some((c) => c.def === "m2b-022")).toBe(true);
  });
  it("sudden death clears the previous stadium and its per-turn records", () => {
    let g = fixture();
    g.stadium = { card: card("m2b-031"), owner: 0 };
    g.stadiumPlayedTurn = g.turnNo;
    g.stadiumUsed = { 0: g.turnNo };
    g.players[0].active = pokemon("033", ["PSY", "PSY", "PSY"]);
    g.players[0].active.damage = 100;
    g.players[1].active = pokemon("021");
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 1 }));
    expect(g.suddenDeath).toBe(true);
    expect(g.stadium).toBeUndefined();
    expect(g.stadiumPlayedTurn).toBeUndefined();
    expect(g.stadiumUsed).toBeUndefined();
  });
  it.each(["ragingbolt", "dragapult", "gholdengo"] as DeckId[])(
    "%s starts a real 60-card match and supports mirrors",
    (id) => {
      expect(DECKS[id].cards.reduce((n, [, c]) => n + c, 0)).toBe(60);
      const game = started(42, [id, id]);
      expect(game.phase).toBe("playing");
      for (const p of game.players)
        expect(
          p.deck.length + p.hand.length + p.prizes.length + board(p).length,
        ).toBe(60);
      for (const [cardId] of DECKS[id].cards)
        if (CARDS[cardId].stage! > 0)
          expect(
            DECKS[game.players[0].deckId].cards.some(
              ([c]) => CARDS[c].name === CARDS[cardId].evolvesFrom,
            ),
          ).toBe(true);
    },
  );
  it("Raging Bolt chooses basic energy across its field, pays once, and survives serialization", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2a-008", ["m2a-LIG", "m2a-FIG"]);
    g.players[0].bench = [pokemon("m2a-001", ["m2a-GRA", "m2b-034"])];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(g.pending!.options).toHaveLength(3);
    const before = g.players[1].active!.damage;
    const ids = g.pending!.options.map((o) => o.id);
    const resume = JSON.parse(JSON.stringify(g));
    expect(choose(g, ids)).toEqual(choose(resume, ids));
    g = choose(g, ids);
    expect(g.players[1].active!.damage - before).toBe(210);
    expect(g.players[0].bench[0].energy.map((c) => c.def)).toEqual(["m2b-034"]);
    expect(g.turn).toBe(1);
  });
  it("Gholdengo discards only basic hand energy and does not pay its attached Metal energy", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2c-007", ["m2c-MET"]);
    g.players[0].hand = [card("m2c-MET"), card("m2c-MET"), card("m2b-034")];
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.pending!.max).toBe(2);
    g = autoChoices(g);
    expect(g.players[1].active!.damage).toBe(100);
    expect(g.players[0].active!.energy).toHaveLength(1);
    expect(g.players[0].hand.map((c) => c.def)).toEqual(["m2b-034"]);
  });
  it("Dragapult finishes all six counters before awarding simultaneous prizes, including Tera bench targets", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2b-007", ["m2b-033"]);
    g.players[1].active = pokemon("m2c-007");
    g.players[1].active.damage = 60;
    const tera = pokemon("012");
    tera.damage = 170;
    g.players[1].bench = [tera, pokemon("m2a-010")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(g.players[1].active).not.toBeNull();
    g = choose(g, Array(6).fill(tera.uid));
    expect(g.pending!.effect).toBe("prizes");
    expect(g.pending!.min).toBe(4);
    expect(
      g.players[1].discard.filter((c) => ["012", "m2c-007"].includes(c.def)),
    ).toHaveLength(2);
  });
  it("Ogerpon attaches from hand, draws, and limits each Pokémon separately", () => {
    let g = fixture();
    const a = pokemon("m2a-001"),
      b = pokemon("m2a-001");
    g.players[0].bench = [a, b];
    g.players[0].hand = [card("GRA"), card("GRA")];
    g = autoChoices(ability(g, a.uid));
    expect(g.players[0].bench[0].energy).toHaveLength(1);
    expect(() => ability(g, a.uid)).toThrow("已使用");
    expect(g.players[0].attached).toBe(false);
    g = autoChoices(ability(g, b.uid));
    expect(g.players[0].bench[1].energy).toHaveLength(1);
  });
  it("Fezandipiti and Fan Rotom enforce their shared per-turn limits", () => {
    let g = fixture();
    g.players[0].lastKnockoutTurn = g.turnNo - 1;
    const a = pokemon("m2a-006"),
      b = pokemon("m2c-006");
    g.players[0].bench = [a, b];
    g = ability(g, a.uid);
    expect(g.players[0].hand).toHaveLength(3);
    expect(() => ability(g, b.uid)).toThrow("化危为吉");
    g = fixture();
    g.players[0].turns = 1;
    const fan = pokemon("m2a-012");
    g.players[0].bench = [fan, pokemon("m2a-012")];
    g.players[0].deck = [card("m2a-010"), card("m2a-011"), card("m2c-009")];
    g = ability(g, fan.uid);
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual([
      "m2a-010",
      "m2a-011",
    ]);
    g = autoChoices(g);
    expect(() => ability(g, g.players[0].bench[1].uid)).toThrow("风扇呼唤");
  });
  it("Drakloak exposes its top two only to its player and puts the remainder on the bottom", () => {
    let g = fixture();
    const m = pokemon("m2b-006");
    g.players[0].bench = [m];
    g.players[0].deck = [card("GRA"), card("PSY"), card("FIR")];
    const [a, b, c] = g.players[0].deck;
    g = ability(g, m.uid);
    expect(JSON.stringify(projectGame(g, 1))).not.toContain(a.uid);
    expect(projectGame(g, 0).pending!.options).toHaveLength(2);
    g = choose(g, [a.uid]);
    expect(g.players[0].deck.map((c) => c.uid)).toEqual([c.uid, b.uid]);
    expect(() => ability(g, m.uid)).toThrow("已使用");
  });
  it("Munkidori uses Luminous Darkness energy and its counters bypass attack protection and weakness", () => {
    let g = fixture();
    const m = pokemon("m2b-002", ["m2b-034"]);
    m.damage = 30;
    g.players[0].bench = [m];
    g.players[1].active!.protectedTurn = g.turnNo;
    g = ability(g, m.uid);
    g = choose(g, [m.uid]);
    g = choose(g, ["3"]);
    g = choose(g, [g.players[1].active!.uid]);
    expect(g.players[0].bench[0].damage).toBe(0);
    expect(g.players[1].active!.damage).toBe(30);
    expect(() => ability(g, m.uid)).toThrow("已使用");
  });
  it("special energy counts units, matches different colored costs and deactivates Luminous beside another special", () => {
    const p = pokemon("m2b-007", ["m2b-033"]);
    expect(hasEnergy(p, ["2", "5"])).toBe(true);
    expect(energyUnits(p)).toHaveLength(2);
    p.energy = [card("m2b-034")];
    expect(hasEnergy(p, ["7"])).toBe(true);
    p.energy.push(card("m2b-034"));
    expect(hasEnergy(p, ["2", "5"])).toBe(false);
    expect(hasEnergy(p, ["11", "11"])).toBe(true);
    p.energy = [card("m2b-033"), card("m2b-034")];
    expect(hasEnergy(p, ["2", "5", "7"])).toBe(false);
    const basic = pokemon("m2b-005", ["m2b-033"]);
    expect(hasEnergy(basic, ["5"])).toBe(false);
  });
  it("Superior Energy Retrieval excludes the energy paid as its cost", () => {
    let g = fixture();
    g.players[0].hand = [card("GRA"), card("PSY")];
    g.players[0].discard = [card("FIR"), card("m2b-034")];
    g = play(g, "m2c-012");
    g = choose(
      g,
      g.pending!.options.map((o) => o.id),
    );
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual(["FIR"]);
    g = autoChoices(g);
    expect(g.players[0].hand.map((c) => c.def)).toEqual(["FIR"]);
  });
  it("Crispin rejects duplicate types, keeps one energy and attaches the other without using manual attachment", () => {
    let g = fixture();
    g.players[0].deck = [card("GRA"), card("GRA"), card("PSY")];
    g = play(g, "m2a-025");
    expect(() =>
      choose(
        g,
        g.pending!.options.slice(0, 2).map((o) => o.id),
      ),
    ).toThrow("不同属性");
    const ids = [g.pending!.options[0].id, g.pending!.options[2].id];
    g = choose(g, ids);
    g = choose(g, [ids[0]]);
    g = choose(g, [g.players[0].active!.uid]);
    expect(g.players[0].hand[0].def).toBe("GRA");
    expect(g.players[0].active!.energy.at(-1)!.def).toBe("PSY");
    expect(g.players[0].attached).toBe(false);
  });
  it("Sada attaches once per selected Ancient Pokémon then draws three", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2a-008");
    g.players[0].bench = [pokemon("m2a-008"), pokemon("m2a-001")];
    g.players[0].discard = [card("GRA"), card("PSY")];
    g = play(g, "m2a-026");
    expect(g.pending!.options).toHaveLength(2);
    g = autoChoices(g);
    expect(g.players[0].hand).toHaveLength(3);
    expect(g.players[0].active!.energy).toHaveLength(1);
    expect(g.players[0].bench[0].energy).toHaveLength(1);
  });
  it("Prime Catcher switches the opponent first and then requires the user to switch", () => {
    let g = fixture();
    g.players[0].bench = [pokemon("m2a-001")];
    g.players[1].bench = [pokemon("m2a-010")];
    g = play(g, "m2a-021");
    g = choose(g, [g.players[1].bench[0].uid]);
    expect(top(g.players[1].active!).id).toBe("m2a-010");
    expect(g.pending!.effect).toBe("switch");
    g = autoChoices(g);
    expect(top(g.players[0].active!).id).toBe("m2a-001");
  });
  it("Ciphermaniac sets a private explicit top order and Arven searches item plus tool", () => {
    let g = fixture();
    g.players[0].deck = [card("GRA"), card("FIR"), card("PSY")];
    g = play(g, "m2c-024");
    const ids = g.pending!.options.slice(0, 2).map((o) => o.id);
    g = choose(g, ids);
    expect(JSON.stringify(projectGame(g, 1))).not.toContain(ids[0]);
    g = choose(g, [ids[1]]);
    g = autoChoices(g);
    expect(g.players[0].deck.slice(0, 2).map((c) => c.uid)).toEqual([
      ids[1],
      ids[0],
    ]);
    g = fixture();
    g.players[0].deck = [
      card("m2b-013"),
      card("m2b-022"),
      card("m2b-026"),
      card("m2b-031"),
    ];
    g = play(g, "m2b-029");
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual(["m2b-013"]);
    g = autoChoices(g);
    expect(g.players[0].hand.map((c) => c.def)).toEqual(["m2b-013", "m2b-022"]);
  });
  it("Iono bottoms shuffled hands before drawing prize-count cards", () => {
    let g = fixture();
    g.players[0].deck = Array.from({ length: 10 }, () => card("FIR"));
    g.players[0].hand = [card("GRA")];
    g.players[0].prizes.splice(0, 3);
    g = play(g, "m2a-028");
    expect(g.players[0].hand.map((c) => c.def)).toEqual(["FIR", "FIR", "FIR"]);
    expect(g.players[0].deck.at(-1)!.def).toBe("GRA");
  });
  it("Area Zero expands to eight, then offers a mandatory player choice when the Tera Pokémon leaves", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2a-001");
    g.players[0].bench = Array.from({ length: 8 }, () => pokemon("m2a-010"));
    g = play(g, "m2a-031");
    expect(benchLimit(g, g.players[0])).toBe(8);
    g.players[0].active = pokemon("m2a-008");
    g = applyAction(g, 0, { type: "end" });
    expect(g.pending!.effect).toBe("benchOverflow");
    expect(g.pending!.min).toBe(3);
    g = choose(
      g,
      g.pending!.options.slice(0, 3).map((o) => o.id),
    );
    expect(g.players[0].bench).toHaveLength(5);
    expect(
      g.players[0].discard.filter((c) => c.def === "m2a-010"),
    ).toHaveLength(3);
  });
  it("Artazon works for both players, cannot be used twice in a turn, and a second stadium cannot be played that turn", () => {
    let g = fixture();
    g.players[0].deck = [card("m2a-010"), card("m2a-001"), card("PSY")];
    g = play(g, "m2b-031");
    g = applyAction(g, 0, { type: "stadium" });
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual(["m2a-010"]);
    g = autoChoices(g);
    expect(() => applyAction(g, 0, { type: "stadium" })).toThrow("已使用");
    expect(() => play(g, "m2a-031")).toThrow("每回合");
    g = applyAction(g, 0, { type: "end" });
    expect(legalActions(g, 1).some((a) => a.type === "stadium")).toBe(true);
  });
  it("TM Evolution can evolve newly benched Pokémon on the second player first turn and expires at turn end", () => {
    let g = fixture();
    g.first = 1;
    g.players[0].turns = 1;
    g.players[0].active = pokemon("m2c-004", ["m2c-MET"]);
    const p = pokemon("m2c-004");
    p.entered = g.turnNo;
    g.players[0].bench = [p];
    g.players[0].deck = [card("m2c-007"), card("PSY")];
    g = autoChoices(play(g, "m2c-023"));
    expect(attacks(g.players[0].active!)).toHaveLength(3);
    g = applyAction(g, 0, { type: "attack", index: 2 });
    g = choose(g, [p.uid]);
    g = autoChoices(g);
    expect(top(g.players[0].bench[0]).id).toBe("m2c-007");
    expect(g.players[0].active!.tools).toEqual([]);
    expect(g.turn).toBe(1);
  });
  it("Dudunsparce draws then returns the entire evolution stack and attachments without awarding prizes", () => {
    let g = fixture();
    const m = pokemon("m2c-009", ["PSY"]);
    m.cards.unshift(card("m2c-008"));
    m.tools = [card("m2c-023")];
    g.players[0].bench = [m];
    const count = g.players[0].deck.length;
    g = ability(g, m.uid);
    expect(g.players[0].bench).toHaveLength(0);
    expect(g.players[0].hand).toHaveLength(3);
    expect(g.players[0].deck.length).toBe(count + 1);
    expect(g.players[1].prizes).toHaveLength(6);
  });
  it("Mew copies the opponent attack without needing that attacks colored energy", () => {
    let g = fixture();
    g.players[0].active = pokemon("m2c-003", ["m2c-MET", "m2c-MET", "m2c-MET"]);
    g.players[1].active = pokemon("m2b-007");
    g = applyAction(g, 0, { type: "attack", index: 0 });
    g = choose(g, ["1"]);
    expect(g.players[1].active!.damage).toBe(200);
    expect(g.turn).toBe(1);
  });
});

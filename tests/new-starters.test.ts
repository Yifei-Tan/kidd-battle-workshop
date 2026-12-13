import { describe, it, expect } from "vitest";
import { applyAction, projectGame, legalActions } from "../shared/engine";
import { CARDS, DECKS, board, top } from "../shared/catalog";
import { card, pokemon, fixture, choose, autoChoices } from "./helpers";
import { deckSchema } from "../server/protocol";

describe("Sinistcha and anniversary starters", () => {
  it("Data Push completes energy transfer before resolving its target's knockout", () => {
    for (let seed = 1; seed < 30; seed++) {
      let g = fixture();
      g.seed = seed;
      g.players[0].active = pokemon("026", ["GRA"]);
      g.players[1].active = pokemon("021", ["WAT"]);
      g.players[1].active.damage = 60;
      g.players[1].bench = [pokemon("023")];
      g = applyAction(g, 0, { type: "attack", index: 0 });
      if (g.pending?.effect !== "dataEnergy") continue;
      expect(g.players[1].active?.damage).toBe(70);
      g = autoChoices(g);
      expect(g.players[1].active!.energy).toHaveLength(1);
      expect(g.players[1].discard.some((c) => c.def === "WAT")).toBe(false);
      expect(g.players[0].prizes).toHaveLength(5);
      return;
    }
    throw Error("No heads seed");
  });
  it("counter knockouts award prizes without recording an attack-damage KO", () => {
    let g = fixture();
    g.players[0].active = pokemon("002", ["GRA"]);
    g.players[1].active = pokemon("021");
    g.players[1].active.damage = 30;
    const holder = pokemon("023");
    holder.tools = [card("046")];
    g.players[1].bench = [holder];
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 0 }));
    expect(g.players[0].prizes).toHaveLength(5);
    expect(g.players[1].lastKnockoutTurn).toBe(3);
    expect(g.players[1].lastAttackKnockoutTurn).toBeUndefined();
  });
  it("Miriam recycles only Pokémon and draws three; Brock selects one evolution or two basics", () => {
    let g = fixture();
    g.players[0].hand = [card("056")];
    g.players[0].discard = [card("GRA"), card("028"), card("001")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    expect(g.pending!.options).toHaveLength(2);
    g = autoChoices(g);
    expect(g.players[0].hand).toHaveLength(3);
    expect(g.players[0].discard.map((c) => c.def)).toEqual(["GRA", "056"]);
    for (const mode of ["basic", "evolution"]) {
      g = fixture();
      g.players[0].hand = [card("30-038")];
      g.players[0].deck = [card("30-025"), card("30-014"), card("PSY")];
      g = applyAction(g, 0, {
        type: "trainer",
        card: g.players[0].hand[0].uid,
      });
      g = choose(g, [mode]);
      expect(g.pending!.options.map((o) => o.card!.def)).toEqual([
        mode === "basic" ? "30-025" : "30-014",
      ]);
    }
  });
  it("ships eleven 60-card decks with correct namespaces and evolution chains", () => {
    expect(Object.keys(DECKS)).toHaveLength(11);
    for (const [id, d] of Object.entries(DECKS)) {
      expect(deckSchema.safeParse(id).success).toBe(true);
      expect(d.cards.reduce((n, [, c]) => n + c, 0)).toBe(60);
      for (const [id] of d.cards)
        if (CARDS[id].stage! > 0)
          expect(
            d.cards.some(([c]) => CARDS[c].name === CARDS[id].evolvesFrom),
          ).toBe(true);
    }
    expect(CARDS["30-014"].prizes).toBe(2);
    expect(CARDS["30-014"].tera).toBe(false);
  });
  it.each([0, 1, 2, 3])(
    "tea discards %i energies across the board, then deals 70 each",
    (count) => {
      let g = fixture();
      g.players[0].active = pokemon("002", ["GRA", "GRA"]);
      g.players[0].bench = [pokemon("028", ["GRA", "PSY"])];
      g = applyAction(g, 0, { type: "attack", index: 1 });
      const ids = g.pending!.options.slice(0, count).map((o) => o.id);
      expect(g.turn).toBe(0);
      expect(() => applyAction(g, 0, { type: "end" })).toThrow("选择");
      expect(projectGame(g, 1).pending).toBeNull();
      expect(choose(JSON.parse(JSON.stringify(g)), ids)).toEqual(
        choose(g, ids),
      );
      g = choose(g, ids);
      expect(g.players[1].active!.damage).toBe(count * 70);
      expect(g.players[0].discard).toHaveLength(count);
      expect(board(g.players[0]).flatMap((m) => m.energy)).toHaveLength(
        4 - count,
      );
    },
  );
  it("counters distribute separately, bypass Pressure and Tera, and do not trigger Exp Share", () => {
    let g = fixture();
    g.players[0].active = pokemon("002", ["GRA"]);
    g.players[1].active = pokemon("004");
    g.players[1].bench = [pokemon("012")];
    g = applyAction(g, 0, { type: "attack", index: 0 });
    const a = g.players[1].active!.uid,
      b = g.players[1].bench[0].uid;
    g = choose(g, [a]);
    g = choose(g, [b]);
    g = choose(g, [b]);
    g = choose(g, [b]);
    expect(g.players[1].active!.damage).toBe(10);
    expect(g.players[1].bench[0].damage).toBe(30);
    expect(g.players[1].bench[0].attackDamageTurn).toBeUndefined();
  });
  it("turbo heads recovers up to four energies; tails discards exactly one; use is once per turn", () => {
    const results = new Set<string>();
    for (let seed = 1; seed < 40 && results.size < 2; seed++) {
      let g = fixture();
      g.seed = seed;
      g.players[0].active = pokemon("028", ["GRA"]);
      g.players[0].discard = [
        card("GRA"),
        card("PSY"),
        card("FIR"),
        card("WAT"),
        card("GRA"),
      ];
      const uid = g.players[0].active.uid;
      g = applyAction(g, 0, { type: "ability", target: uid });
      const heads = g.pending!.effect === "turboRecover";
      results.add(heads ? "heads" : "tails");
      expect(projectGame(g, 1).pending).toBeNull();
      g = autoChoices(g);
      expect(g.players[0].active!.energy).toHaveLength(heads ? 5 : 0);
      expect(() => applyAction(g, 0, { type: "ability", target: uid })).toThrow(
        "已使用",
      );
    }
    expect(results.size).toBe(2);
  });
  it("Rare Candy skips stage one, keeps damage and rejects turn-one/newly played targets", () => {
    let g = fixture();
    const base = pokemon("026");
    base.damage = 10;
    base.conditions = ["confused"];
    g.players[0].bench = [base];
    g.players[0].hand = [card("043"), card("028")];
    const original = structuredClone(g);
    g = autoChoices(
      applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid }),
    );
    expect(top(g.players[0].bench[0]).id).toBe("028");
    expect(g.players[0].bench[0].uid).toBe(base.uid);
    expect(g.players[0].bench[0].damage).toBe(10);
    expect(g.players[0].bench[0].conditions).toEqual([]);
    for (const fresh of [true, false]) {
      const bad = structuredClone(original);
      if (fresh) bad.players[0].bench[0].entered = bad.turnNo;
      else bad.players[0].turns = 1;
      expect(() =>
        applyAction(bad, 0, {
          type: "trainer",
          card: bad.players[0].hand[0].uid,
        }),
      ).toThrow();
    }
  });
  it("hammer blocks only its own move next turn and switching clears the restriction", () => {
    let g = fixture();
    g.players[0].active = pokemon("003", ["GRA", "GRA", "GRA"]);
    g = applyAction(g, 0, { type: "attack", index: 1 });
    g = applyAction(g, 1, { type: "end" });
    expect(() => applyAction(g, 0, { type: "attack", index: 1 })).toThrow(
      "不能使用这个招式",
    );
    expect(legalActions(g, 0)).toContainEqual({ type: "attack", index: 0 });
  });
  it.each([1, 3, 6])(
    "Sunlight deals 30 per Pokémon, with %i Pokémon",
    (count) => {
      let g = fixture();
      g.players[0].active = pokemon("30-014", ["PSY", "PSY"]);
      g.players[0].bench = Array.from({ length: count - 1 }, () =>
        pokemon("30-025"),
      );
      g = applyAction(g, 0, { type: "attack", index: 0 });
      expect(g.players[1].active!.damage).toBe(count * 30);
    },
  );
  it.each([0, 10])(
    "Moonlight adds 140 only to a damaged target (%i existing damage)",
    (existing) => {
      let g = fixture();
      g.players[0].active = pokemon("30-017", ["30-DAR", "30-DAR"]);
      g.players[1].active!.damage = existing;
      g = applyAction(g, 0, { type: "attack", index: 0 });
      expect(g.players[1].active!.damage).toBe(
        existing + (existing ? 240 : 100),
      );
    },
  );
  it("electric bullet hits active and bench, while Tera blocks its bench damage", () => {
    for (const id of ["021", "012"]) {
      let g = fixture();
      g.players[0].active = pokemon("30-007", ["LIG", "LIG"]);
      g.players[1].bench = [pokemon(id)];
      g = autoChoices(applyAction(g, 0, { type: "attack", index: 1 }));
      expect(g.players[1].active!.damage).toBe(50);
      expect(g.players[1].bench[0].damage).toBe(id === "012" ? 0 : 20);
    }
  });
  it("Zoroark on the bench reduces retreat by two, active Zoroark does not", () => {
    let g = fixture();
    g.players[0].active = pokemon("012");
    g.players[0].bench = [pokemon("30-020")];
    const uid = g.players[0].active.uid;
    g = autoChoices(applyAction(g, 0, { type: "retreat" }));
    expect(g.players[0].bench[0].uid).toBe(uid);
    expect(g.players[0].discard).toHaveLength(0);
    g.players[0].retreated = false;
    expect(() => applyAction(g, 0, { type: "retreat" })).toThrow("能量不足");
  });
  it("gift lets each selected deck energy go to a separate target and survives reload", () => {
    let g = fixture();
    g.players[0].active = pokemon("30-003", ["GRA"]);
    g.players[0].bench = [pokemon("30-025")];
    g.players[0].deck = [card("GRA"), card("PSY"), card("053")];
    g = applyAction(g, 0, { type: "attack", index: 0 });
    g = choose(
      g,
      g.pending!.options.map((o) => o.id),
    );
    const a = g.players[0].active!.uid,
      b = g.players[0].bench[0].uid;
    g = choose(g, [a]);
    g = choose(JSON.parse(JSON.stringify(g)), [b]);
    expect(g.players[0].active!.energy).toHaveLength(2);
    expect(g.players[0].bench[0].energy).toHaveLength(1);
  });
  it("Mewtwo recovers any basic energies to one Pokémon; Minior discards all energy before sniping", () => {
    let g = fixture();
    g.players[0].active = pokemon("30-010", ["PSY"]);
    g.players[0].discard = [card("GRA"), card("PSY")];
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 0 }));
    expect(g.players[0].active!.energy).toHaveLength(3);
    g = fixture();
    g.players[0].active = pokemon("30-027", ["PSY", "PSY", "PSY"]);
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 0 }));
    expect(g.players[0].discard).toHaveLength(3);
    expect(g.players[1].active!.damage).toBe(120);
  });
  it.each(["051", "30-040"])(
    "%s shuffles hand and respects the relevant prize threshold",
    (id) => {
      for (const bonus of [false, true]) {
        let g = fixture();
        g.players[0].hand = [card(id), card("PSY")];
        if (id === "051") g.players[1].prizes.length = bonus ? 3 : 6;
        else g.players[0].prizes.length = bonus ? 6 : 5;
        g = applyAction(g, 0, {
          type: "trainer",
          card: g.players[0].hand[0].uid,
        });
        expect(g.players[0].hand).toHaveLength(
          bonus ? 8 : id === "051" ? 4 : 6,
        );
      }
    },
  );
  it("Poké Pad excludes ex; Great Ball limits candidates to top seven; Waitress limits to six", () => {
    for (const id of ["038", "30-031", "30-035"]) {
      let g = fixture();
      g.players[0].hand = [card(id)];
      g.players[0].deck = [
        card("30-014"),
        ...Array.from({ length: 5 }, () => card("30-025")),
        card("GRA"),
        card("028"),
      ];
      g = applyAction(g, 0, {
        type: "trainer",
        card: g.players[0].hand[0].uid,
      });
      const defs = g.pending!.options.map((o) => o.card!.def);
      if (id === "038") expect(defs).not.toContain("028");
      if (id === "30-031") expect(defs).not.toContain("30-014");
      if (id === "30-035") expect(defs).toEqual([]);
      expect(projectGame(g, 1).pending).toBeNull();
    }
  });
  it("Iris pays one discarded card before filling hand to six", () => {
    let g = fixture();
    g.players[0].hand = [card("30-034"), card("PSY")];
    g = autoChoices(
      applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid }),
    );
    expect(g.players[0].discard).toHaveLength(2);
    expect(g.players[0].hand).toHaveLength(6);
  });
});

import { describe, expect, it } from "vitest";
import { applyAction, projectGame } from "../shared/engine";
import { board, DECKS } from "../shared/catalog";
import { autoChoices, card, choose, fixture, pokemon } from "./helpers";

describe("Camerupt starter effects", () => {
  it("Fly fails on tails, hits and protects on heads, and protection expires after the opponent turn", () => {
    const outcomes = new Set<string>();
    for (let seed = 1; outcomes.size < 2 && seed < 50; seed++) {
      const g = fixture();
      g.seed = seed;
      g.players[0].active = pokemon("032", ["FIR", "FIR"]);
      g.players[1].active = pokemon("023", ["WAT"]);
      let next = applyAction(g, 0, { type: "attack", index: 1 });
      const heads = next.players[0].active!.protectedTurn !== undefined;
      outcomes.add(heads ? "heads" : "tails");
      expect(next.players[1].active!.damage).toBe(heads ? 60 : 0);
      if (heads) {
        next = applyAction(next, 1, { type: "attack", index: 0 });
        expect(next.players[0].active!.damage).toBe(0);
        next = applyAction(next, 0, { type: "end" });
        next = applyAction(next, 1, { type: "attack", index: 0 });
        expect(next.players[0].active).toBeNull();
      }
    }
    expect(outcomes.size).toBe(2);
  });
  it("records actual attack versus checkup knockouts for later revenge and never triggers Exp Share on poison", () => {
    for (const attack of [false, true]) {
      let g = fixture();
      g.players[0].active = pokemon("009", ["FIR", "FIR"]);
      g.players[1].active = pokemon("005", ["FIR"]);
      g.players[1].active.damage = 70;
      const holder = pokemon("005");
      holder.tools = [card("046")];
      g.players[1].bench = [holder];
      if (attack) g = applyAction(g, 0, { type: "attack", index: 1 });
      else {
        g.players[1].active.conditions = ["poison"];
        g = applyAction(g, 0, { type: "end" });
      }
      expect(g.players[1].lastKnockoutTurn).toBe(3);
      expect(g.players[1].lastAttackKnockoutTurn).toBe(attack ? 3 : undefined);
      expect(g.pending!.effect === "learningDevice").toBe(attack);
    }
  });
  it.each([0, 1, 2])(
    "Eruption counts %i discarded energies and preserves actual card identities",
    (count) => {
      const g = fixture();
      g.players[0].active = pokemon("006", ["FIR", "FIR"]);
      const a = card(count > 0 ? "FIR" : "005"),
        b = card(count > 1 ? "WAT" : "021");
      g.players[0].deck.unshift(a);
      g.players[1].deck.unshift(b);
      const next = applyAction(g, 0, { type: "attack", index: 0 });
      expect(next.players[1].active!.damage).toBe(50 + count * 100);
      expect(next.players[0].discard).toContainEqual(a);
      expect(next.players[1].discard).toContainEqual(b);
    },
  );
  it("deduction keeps the preview private, restores a partial order and supports a short deck", () => {
    let g = fixture();
    const kit = card("039"),
      first = card("FIR"),
      second = card("005");
    g.players[0].hand = [kit];
    g.players[0].deck = [first, second];
    g = applyAction(g, 0, { type: "trainer", card: kit.uid });
    expect(projectGame(g, 0).pending!.preview).toEqual([first, second]);
    expect(
      projectGame(JSON.parse(JSON.stringify(g)), 0).pending!.preview,
    ).toEqual([first, second]);
    expect(projectGame(g, 1).pending).toBeNull();
    expect(JSON.stringify(projectGame(g, 1))).not.toContain(first.uid);
    g = choose(g, ["top"]);
    expect(projectGame(g, 0).pending!.preview).toBeUndefined();
    g = choose(g, [second.uid]);
    expect(choose(JSON.parse(JSON.stringify(g)), [first.uid])).toEqual(
      choose(g, [first.uid]),
    );
    expect(choose(g, [first.uid]).players[0].deck).toEqual([second, first]);
  });
  it("deduction bottom mode shuffles only the preview and does not reveal it", () => {
    let g = fixture();
    const cards = [
      card("FIR"),
      card("005"),
      card("053"),
      card("012"),
      card("PSY"),
    ];
    g.players[0].deck = cards;
    g.players[0].hand = [card("039")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    g = choose(g, ["bottom"]);
    expect(g.players[0].deck.slice(0, 2)).toEqual(cards.slice(3));
    expect(
      g.players[0].deck
        .slice(2)
        .map((c) => c.uid)
        .sort(),
    ).toEqual(
      cards
        .slice(0, 3)
        .map((c) => c.uid)
        .sort(),
    );
    expect(g.randomLog.at(-1)?.kind).toBe("shuffle");
    expect(g.log.at(-1)).toContain("使用 推理套装");
  });
  it("Team Star Grunt moves the selected opposing energy to the top for Eruption", () => {
    let g = fixture();
    g.players[0].active = pokemon("006", ["FIR", "FIR"]);
    g.players[0].hand = [card("050")];
    g.players[0].deck.unshift(card("FIR"));
    const energy = g.players[1].active!.energy[0];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    g = choose(g, [energy.uid]);
    expect(g.players[1].deck[0]).toEqual(energy);
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.players[1].active!.damage).toBe(250);
  });
  it("Armarouge moves only bench Fire energy, can repeat, and does not use the manual attachment", () => {
    let g = fixture();
    const armarouge = pokemon("008", ["FIR", "FIR", "PSY"]);
    g.players[0].bench = [armarouge];
    for (let i = 0; i < 2; i++)
      g = autoChoices(
        applyAction(g, 0, { type: "ability", target: armarouge.uid }),
      );
    expect(
      g.players[0].active!.energy.filter((c) => c.def === "FIR"),
    ).toHaveLength(2);
    expect(g.players[0].bench[0].energy.map((c) => c.def)).toEqual(["PSY"]);
    expect(g.players[0].attached).toBe(false);
    expect(() =>
      applyAction(g, 0, { type: "ability", target: armarouge.uid }),
    ).toThrow();
  });
  it("Entei reduces damage after weakness and also protects its bench from attack damage", () => {
    let g = fixture();
    g.players[0].active = pokemon("010", ["WAT", "WAT", "WAT"]);
    g.players[1].active = pokemon("004");
    g.players[1].bench = [pokemon("005")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    const next = choose(g, [g.players[1].bench[0].uid]);
    expect(next.players[1].bench[0].damage).toBe(40);
    g = fixture();
    g.players[0].active = pokemon("010", ["WAT", "WAT", "WAT"]);
    g.players[1].active = pokemon("004");
    g = choose(applyAction(g, 0, { type: "attack", index: 1 }), [
      g.players[1].active.uid,
    ]);
    expect(g.players[1].active!.damage).toBe(100);
  });
  it("a successful Protect blocks damage and paralysis for the next opposing turn", () => {
    let g = fixture();
    g.players[0].active = pokemon("007", ["FIR"]);
    g.players[1].active = pokemon("013", ["LIG"]);
    // Select a deterministic server seed that gives heads; never roll in the client.
    for (let seed = 1; ; seed++) {
      g.seed = seed;
      const next = applyAction(g, 0, { type: "attack", index: 0 });
      if (next.players[0].active!.protectedTurn) {
        g = next;
        break;
      }
    }
    g = applyAction(g, 1, { type: "attack", index: 0 });
    expect(g.players[0].active!.damage).toBe(0);
    expect(g.players[0].active!.conditions).toEqual([]);
  });
  it("Numel and Armarouge burn while Chi-Yu attaches selected energies to one Pokémon", () => {
    for (const id of ["005", "008"]) {
      const g = fixture();
      g.players[0].active = pokemon(id, ["FIR", "FIR", "FIR"]);
      const next = applyAction(g, 0, { type: "attack", index: 0 });
      expect(next.players[1].active!.damage).toBe((id === "008" ? 90 : 0) + 20);
    }
    let g = fixture();
    g.players[0].active = pokemon("009", ["FIR"]);
    const energies = [card("FIR"), card("FIR")];
    g.players[0].discard = energies;
    g.players[0].bench = [pokemon("005")];
    g = choose(
      applyAction(g, 0, { type: "attack", index: 0 }),
      energies.map((c) => c.uid),
    );
    g = choose(g, [g.players[0].bench[0].uid]);
    expect(g.players[0].bench[0].energy).toEqual(energies);
  });
  it("Exp Share attaches to a Pokémon, rejects a second Tool, and resolves separately for multiple holders", () => {
    let g = fixture();
    const a = pokemon("005"),
      b = pokemon("005");
    g.players[0].bench = [a, b];
    for (const target of [a, b]) {
      const tool = card("046");
      g.players[0].hand.push(tool);
      g = choose(applyAction(g, 0, { type: "trainer", card: tool.uid }), [
        target.uid,
      ]);
    }
    expect(g.players[0].bench[0].tools).toHaveLength(1);
    const tool = card("046");
    g.players[0].hand = [tool];
    g = applyAction(g, 0, { type: "trainer", card: tool.uid });
    expect(g.pending!.options.map((o) => o.id)).not.toContain(a.uid);
    g = choose(g, [g.players[0].active!.uid]);
    g.players[0].active!.damage = 220;
    g.players[1].active = pokemon("023", ["WAT"]);
    g = applyAction(g, 0, { type: "end" });
    g = applyAction(g, 1, { type: "attack", index: 0 });
    g = autoChoices(g);
    expect(board(g.players[0]).flatMap((m) => m.energy)).toHaveLength(2);
    expect(board(g.players[0]).flatMap((m) => m.tools ?? [])).toHaveLength(2);
    expect(g.players[0].discard).toContainEqual(tool);
  });
  it("Mela needs a knockout in the preceding opponent turn and attaches before drawing to six", () => {
    let g = fixture();
    const mela = card("057"),
      fire = card("FIR");
    g.players[0].hand = [mela];
    g.players[0].discard = [fire];
    expect(() =>
      applyAction(g, 0, { type: "trainer", card: mela.uid }),
    ).toThrow("昏厥");
    g.players[0].lastKnockoutTurn = g.turnNo - 1;
    g = autoChoices(applyAction(g, 0, { type: "trainer", card: mela.uid }));
    expect(g.players[0].active!.energy).toContainEqual(fire);
    expect(g.players[0].hand).toHaveLength(6);
  });
  it("Chi-Yu revenge counts attack knockouts, not poison checkup", () => {
    for (const attack of [false, true]) {
      const g = fixture();
      g.players[0].active = pokemon("009", ["FIR", "FIR"]);
      g.players[0].lastKnockoutTurn = g.turnNo - 1;
      if (attack) g.players[0].lastAttackKnockoutTurn = g.turnNo - 1;
      const next = applyAction(g, 0, { type: "attack", index: 1 });
      expect(next.players[1].active!.damage).toBe(attack ? 140 : 50);
    }
    expect(DECKS.camerupt.cards.reduce((n, [, c]) => n + c, 0)).toBe(60);
  });
});

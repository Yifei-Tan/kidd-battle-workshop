import { describe, it, expect } from "vitest";
import { CARDS, DECKS, board, def, top } from "../shared/catalog";
import {
  ATTACK_EFFECTS,
  TRAINER_EFFECTS,
  applyAction,
  createGame,
  legalActions,
  other,
  projectGame,
} from "../shared/engine";
import {
  autoChoices,
  card,
  choose,
  fixture,
  pokemon,
  started,
} from "./helpers";
import type { Action, DeckId, Game, Seat } from "../shared/types";

describe("catalogue", () => {
  it("both decks contain 60 exact-version cards and every effect has a handler", () => {
    for (const deck of Object.values(DECKS)) {
      expect(deck.cards.reduce((n, [, c]) => n + c, 0)).toBe(60);
      for (const [id] of deck.cards) {
        const d = CARDS[id];
        expect(d).toBeTruthy();
        if (d.kind === "pokemon")
          expect(ATTACK_EFFECTS[id]).toHaveLength(d.attacks!.length);
        if (d.kind === "trainer") expect(TRAINER_EFFECTS).toContain(id);
      }
    }
    expect(CARDS["012"].type).toBe("4");
    expect(CARDS["012"].attacks![1].cost).toEqual(["5", "5"]);
    expect(CARDS["023"].tera).toBe(true);
  });
});
describe("opening and restrictions", () => {
  it("is deterministic, never deals an opening without a Basic, supports optional mulligan compensation", () => {
    for (let seed = 1; seed < 60; seed++) {
      const g = createGame("a", ["甲", "乙"], ["mewtwo", "dragonite"], seed);
      expect(g).toEqual(
        createGame("a", ["甲", "乙"], ["mewtwo", "dragonite"], seed),
      );
      for (const p of g.players) {
        expect(p.hand).toHaveLength(7);
        expect(p.hand.some((c) => def(c).stage === 0)).toBe(true);
      }
      const f = started(seed);
      expect(f.phase).toBe("playing");
      expect(f.players[0].hand).toHaveLength(7);
      expect(f.players[0].prizes).toHaveLength(6);
    }
  });
  it("enforces opening placement and conceals it from the opponent", () => {
    let g = createGame("g", ["甲", "乙"], ["mewtwo", "mewtwo"], 1);
    expect(() =>
      applyAction(g, other(g.chooser), { type: "first", first: 0 }),
    ).toThrow();
    g = applyAction(g, g.chooser, { type: "first", first: 0 });
    expect(() => applyAction(g, 0, { type: "setupDone" })).toThrow();
    const c = g.players[0].hand.find((c) => def(c).stage === 0)!;
    g = applyAction(g, 0, { type: "place", card: c.uid, position: "active" });
    expect(projectGame(g, 1).players[0].active).toBe(null);
  });
  it("blocks first-player turn-one attacks/supporters, turn-one evolution and repeated energy attachment", () => {
    let g = started();
    g.players[0].active!.energy = [card("PSY"), card("PSY")];
    g.players[0].hand = [card("053"), card("PSY"), card("PSY")];
    expect(() => applyAction(g, 0, { type: "attack", index: 0 })).toThrow(
      "先攻",
    );
    expect(() =>
      applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid }),
    ).toThrow("先攻");
    g = applyAction(g, 0, {
      type: "attach",
      card: g.players[0].hand[1].uid,
      target: g.players[0].active!.uid,
    });
    expect(() =>
      applyAction(g, 0, {
        type: "attach",
        card: g.players[0].hand.at(-1)!.uid,
        target: g.players[0].active!.uid,
      }),
    ).toThrow("已经");
    expect(() => applyAction(g, 1, { type: "end" })).toThrow("对方");
  });
  it("requires the correct evolution relationship and timing, preserves damage and clears effects", () => {
    let g = fixture();
    g.players[0].active = pokemon("021");
    g.players[0].active.damage = 20;
    g.players[0].active.conditions = ["paralyzed"];
    g.players[0].hand = [card("022"), card("023")];
    g = applyAction(g, 0, {
      type: "evolve",
      card: g.players[0].hand[0].uid,
      target: g.players[0].active.uid,
    });
    expect(top(g.players[0].active!).id).toBe("022");
    expect(g.players[0].active!.damage).toBe(20);
    expect(g.players[0].active!.conditions).toEqual([]);
    expect(() =>
      applyAction(g, 0, {
        type: "evolve",
        card: g.players[0].hand[0].uid,
        target: g.players[0].active!.uid,
      }),
    ).toThrow("本回合");
  });
  it("rejects duplicate and stale choices without mutating the input", () => {
    let g = fixture();
    g.players[0].hand = [card("042"), card("PSY"), card("PSY")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    const snapshot = structuredClone(g),
      id = g.pending!.options[0].id;
    expect(() => choose(g, [id, id])).toThrow("重复");
    expect(() => applyAction(g, 0, { type: "end" })).toThrow("选择");
    expect(() =>
      applyAction(g, 0, { type: "choose", choiceId: "old", ids: [] }),
    ).toThrow("过期");
    expect(g).toEqual(snapshot);
  });
});
describe("attacks and combat", () => {
  for (const [id, effects] of Object.entries(ATTACK_EFFECTS))
    for (const [index, effect] of effects.entries())
      it(`${id} attack ${index}: ${effect} resolves`, () => {
        let g = fixture();
        g.players[0].active = pokemon(id, [
          "m2c-MET",
          "m2a-FIG",
          "m2a-FIG",
          "PSY",
          "PSY",
          "PSY",
          "LIG",
          "LIG",
          "WAT",
          "WAT",
          "FIR",
          "FIR",
          "FIR",
          "GRA",
          "GRA",
          "GRA",
          "30-DAR",
          "30-DAR",
          "30-DAR",
        ]);
        g.players[0].hand = [card("PSY")];
        g.players[0].discard = [card("PSY"), card("PSY")];
        g.players[0].bench = [pokemon("021")];
        g.players[1].bench = [pokemon("023")];
        if (id === "ai-CSV10C-085") {
          g.players[0].bench = [
            "ai-CSV10C-018",
            "ai-CSV10C-086",
            "ai-CSV10C-136",
          ].map((id) => pokemon(id));
        }
        g = applyAction(g, 0, { type: "attack", index });
        g = autoChoices(g);
        expect(g.phase === "finished" || g.turn === 1).toBe(true);
      });
  it("Photon Kinesis counts Psychic energy on all own Pokémon", () => {
    let g = fixture();
    g.players[0].bench = [pokemon("014", ["PSY"])];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(g.players[1].active!.damage).toBe(100);
  });
  it("takes weakness and resistance into account", () => {
    let g = fixture();
    g.players[0].active = pokemon("016", ["PSY", "PSY"]);
    g.players[1].active = pokemon("015");
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.players[1].active!.damage).toBe(30);
    g = fixture();
    g.players[0].active = pokemon("013", ["LIG", "LIG", "PSY"]);
    g.players[1].active = pokemon("010");
    g.players[1].bench = [pokemon("021")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(g.log.some((l) => l.includes("240 伤害"))).toBe(true);
  });
  it("protects benched Tera Pokémon from attack damage", () => {
    let g = fixture();
    g.players[0].active = pokemon("010", ["WAT", "PSY", "PSY"]);
    g.players[1].bench = [pokemon("012")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    g = choose(g, [g.players[1].bench[0].uid]);
    expect(g.players[1].bench[0].damage).toBe(0);
  });
  it("Meteor tails prevents attacking next own turn and switching clears it", () => {
    let found = false;
    for (let seed = 1; seed < 20 && !found; seed++) {
      let g = fixture();
      g.seed = seed;
      g.players[0].active = pokemon("023", ["WAT", "LIG"]);
      g.players[0].bench = [pokemon("021")];
      g = applyAction(g, 0, { type: "attack", index: 1 });
      if (g.players[0].active!.blockedTurn) {
        found = true;
        g = applyAction(g, 1, { type: "end" });
        expect(() => applyAction(g, 0, { type: "attack", index: 0 })).toThrow(
          "不能",
        );
        g.players[0].hand = [card("044")];
        g = applyAction(g, 0, {
          type: "trainer",
          card: g.players[0].hand[0].uid,
        });
        g = choose(g, [g.players[0].bench[0].uid]);
        expect(g.players[0].bench[0].blockedTurn).toBeUndefined();
      }
    }
    expect(found).toBe(true);
  });
  it("paralysis prevents attack and retreat then clears after affected turn", () => {
    let g = fixture();
    g.players[0].active!.conditions = ["paralyzed"];
    g.players[0].active!.paralyzedOn = 2;
    g.players[0].bench = [pokemon("021")];
    expect(() => applyAction(g, 0, { type: "attack", index: 0 })).toThrow(
      "麻痹",
    );
    expect(() => applyAction(g, 0, { type: "retreat" })).toThrow("麻痹");
    g = applyAction(g, 0, { type: "end" });
    expect(g.players[0].active!.conditions).toEqual([]);
  });
  it("awards two prizes for ex, asks for prizes and replacement before continuing", () => {
    let g = fixture();
    g.players[1].active!.damage = 300;
    g.players[1].bench = [pokemon("021")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(g.pending!.title).toContain("2 张");
    g = choose(g, ["0", "1"]);
    expect(g.pending!.player).toBe(1);
    g = choose(g, [g.players[1].bench[0].uid]);
    expect(top(g.players[1].active!).id).toBe("021");
    expect(g.players[0].prizes).toHaveLength(4);
    expect(g.turn).toBe(1);
  });
  it("wins on final prizes, no remaining Pokémon, or draw failure", () => {
    let g = fixture();
    g.players[1].active!.damage = 300;
    g.players[0].prizes = g.players[0].prizes.slice(0, 1);
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 1 }));
    expect(g.winner).toBe(0);
    expect(g.phase).toBe("finished");
    g = fixture();
    g.players[1].deck = [];
    g = applyAction(g, 0, { type: "end" });
    expect(g.winner).toBe(0);
    expect(g.reason).toContain("无牌");
  });
  it("resolves simultaneous knockouts with a sudden-death restart", () => {
    let g = fixture();
    g.players[0].active = pokemon("033", ["PSY", "PSY", "PSY"]);
    g.players[0].active.damage = 100;
    g.players[1].active = pokemon("021");
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 1 }));
    expect(g.suddenDeath).toBe(true);
    expect(g.phase).toBe("first");
    expect(g.log.join()).toContain("骤死");
  });
  it("selects retreat payment once and retains remaining attached energy", () => {
    let g = fixture();
    g.players[0].bench = [pokemon("021")];
    g.players[0].active!.energy.push(card("WAT"));
    g = applyAction(g, 0, { type: "retreat" });
    g = choose(
      g,
      g.pending!.options.slice(0, 2).map((o) => o.id),
    );
    g = choose(g, [g.players[0].bench[0].uid]);
    expect(g.players[0].bench[0].energy).toHaveLength(1);
    expect(() => applyAction(g, 0, { type: "retreat" })).toThrow("已撤退");
  });
});
describe("trainers and abilities", () => {
  for (const id of TRAINER_EFFECTS)
    it(`${id} ${CARDS[id].name} resolves`, () => {
      let g = fixture();
      g.players[0].hand = [card(id), card("PSY"), card("PSY")];
      g.players[0].active!.damage = 60;
      g.players[0].bench = [pokemon("021")];
      g.players[1].bench = [pokemon("021")];
      g.players[0].discard = [
        card("PSY"),
        card("014"),
        card("WAT"),
        card("FIR"),
        card("053"), // 妮莫，供朋友手册等回收支援者的物品使用
      ];
      g.players[0].lastKnockoutTurn = g.turnNo - 1;
      if (CARDS[id].name === "反击捕捉器") g.players[1].prizes.pop();
      if (CARDS[id].name === "秘密箱") g.players[0].hand.push(card("PSY"));
      if (id === "ai-CSV10C-210")
        (g.players[0].sharedAbilities ??= {}).rocketKnockout = g.turnNo - 1;
      if (id === "ai-CSV10C-211") {
        g.players[0].active = pokemon("ai-CSV10C-086");
        g.players[0].bench = [pokemon("ai-CSV10C-018")];
      }
      if (id === "ai-CSV9C-178") g.players[0].bench = [pokemon("ai-151C-016")];
      if (id === "ai-CSV9C-202")
        g.players[1].prizes = g.players[1].prizes.slice(0, 2);
      if (id === "043" || CARDS[id].ruleId === "043") {
        g.players[0].bench = [pokemon("026")];
        g.players[0].hand.push(card("028"));
      }
      if (CARDS[id].name === "赤松")
        g.players[0].deck = [card("GRA"), card("FIR")];
      if (id === "m2a-026") g.players[0].active = pokemon("m2a-008");
      g = autoChoices(
        applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid }),
      );
      expect(g.pending).toBeNull();
      expect(g.turn).toBe(0);
      expect(
        [
          ...(g.stadium ? [g.stadium.card] : []),
          ...g.players[0].discard,
          ...board(g.players[0]).flatMap((m) => m.tools ?? []),
        ].some((c) => c.def === id),
      ).toBe(true);
    });
  it("Xatu attaches to the bench, draws two, and is once per Pokémon per turn", () => {
    let g = fixture();
    const x = pokemon("015");
    g.players[0].bench = [x];
    g.players[0].hand = [card("PSY")];
    g = autoChoices(applyAction(g, 0, { type: "ability", target: x.uid }));
    expect(g.players[0].bench[0].energy).toHaveLength(1);
    expect(g.players[0].hand).toHaveLength(2);
    expect(g.players[0].attached).toBe(false);
    expect(() => applyAction(g, 0, { type: "ability", target: x.uid })).toThrow(
      "已使用",
    );
  });
  it("Ultra Ball pays exactly two and allows failing the hidden search", () => {
    let g = fixture();
    g.players[0].hand = [card("042"), card("PSY"), card("PSY")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    g = choose(
      g,
      g.pending!.options.map((o) => o.id),
    );
    g = choose(g, []);
    expect(g.players[0].discard).toHaveLength(3);
    expect(g.players[0].hand).toHaveLength(0);
  });
  it("rejects effects with no target and more than one supporter", () => {
    let g = fixture();
    g.players[0].hand = [card("037"), card("053"), card("053")];
    expect(() =>
      applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid }),
    ).toThrow("目标");
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[1].uid });
    expect(() =>
      applyAction(g, 0, { type: "trainer", card: g.players[0].hand[1].uid }),
    ).toThrow("一张支援者");
  });
});
describe("state projections", () => {
  it("never sends hidden cards, RNG, effect context, or the opponent choice options", () => {
    let g = fixture();
    g.players[0].hand = [card("042"), card("PSY"), card("PSY")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    const v = projectGame(g, 1),
      json = JSON.stringify(v);
    for (const c of [
      ...g.players[0].hand,
      ...g.players[0].deck,
      ...g.players[0].prizes,
    ])
      expect(json).not.toContain(c.uid);
    expect(v.pending).toBeNull();
    expect(v.players[0].hand).toEqual([]);
    expect(v).not.toHaveProperty("seed");
    expect(v).not.toHaveProperty("randomLog");
    expect(JSON.stringify(projectGame(g, 0).pending)).not.toContain("context");
  });
  it("restores pending choices exactly through JSON snapshot serialization", () => {
    let g = fixture();
    g.players[0].hand = [card("042"), card("PSY"), card("PSY")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    const restored: Game = JSON.parse(JSON.stringify(g));
    const ids = g.pending!.options.map((o) => o.id);
    expect(choose(restored, ids)).toEqual(choose(g, ids));
  });
});

describe("complete matches", () => {
  for (const d0 of Object.keys(DECKS) as DeckId[])
    for (const d1 of Object.keys(DECKS) as DeckId[])
      it(`${d0} vs ${d1} reaches a result without card loss or duplicate cards`, () => {
        let g = started(78, [d0, d1]);
        for (let step = 0; step < 450 && g.phase !== "finished"; step++) {
          if (g.pending) {
            g = choose(
              g,
              g.pending.options.slice(0, g.pending.min).map((o) => o.id),
            );
            continue;
          }
          const s = g.turn;
          const actions = legalActions(g, s);
          const preference = ["evolve", "place", "attach", "attack", "end"];
          let a: Action | undefined;
          for (const type of preference) {
            a = actions.find((a) => a.type === type);
            if (a) break;
          }
          if (!a) throw Error("stalled");
          g = applyAction(g, s, a);
          for (const p of g.players) {
            const all = [
              ...p.hand,
              ...p.deck,
              ...p.discard,
              ...p.prizes,
              ...board(p).flatMap((m) => [...m.cards, ...m.energy]),
            ];
            expect(all).toHaveLength(60);
            expect(new Set(all.map((c) => c.uid)).size).toBe(60);
          }
        }
        expect(g.phase).toBe("finished");
      }, 20000);
});

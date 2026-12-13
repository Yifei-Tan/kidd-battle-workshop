import { describe, it, expect } from "vitest";
import { collectBattleEffects } from "../src/battle-effects";
import { applyAction, projectGame } from "../shared/engine";
import { card, fixture, pokemon, choose } from "./helpers";

describe("public snapshot animation events", () => {
  it("shows authoritative damage to the same stable Pokémon from both perspectives", () => {
    const g = fixture();
    g.players[1].active!.cards.push(card("023"));
    const next = applyAction(g, 0, { type: "attack", index: 1 });
    for (const seat of [0, 1] as const)
      expect(
        collectBattleEffects(
          projectGame(g, seat),
          projectGame(next, seat),
          seat,
        ).filter((e) => e.kind === "hit"),
      ).toMatchObject([
        { target: g.players[1].active!.uid, amount: 70, player: 1 },
      ]);
  });
  it("keeps a knockout impact for the removed Pokémon without guessing its damage", () => {
    const g = fixture();
    g.players[1].active = pokemon("021");
    const next = applyAction(g, 0, { type: "attack", index: 1 });
    expect(next.players[1].active).toBeNull();
    expect(
      collectBattleEffects(projectGame(g, 0), projectGame(next, 0), 0).filter(
        (e) => e.kind === "hit",
      ),
    ).toMatchObject([{ target: g.players[1].active!.uid, amount: null }]);
  });
  it("includes poison damage without a named attack log", () => {
    const g = fixture();
    g.players[0].active!.conditions = ["poison"];
    const next = applyAction(g, 0, { type: "end" });
    expect(
      collectBattleEffects(projectGame(g, 0), projectGame(next, 0), 0).filter(
        (e) => e.kind === "hit",
      ),
    ).toMatchObject([{ target: g.players[0].active!.uid, amount: 10 }]);
  });
  it("does not confuse healing, switching or returning a card to hand with a hit", () => {
    const before = projectGame(fixture(), 0);
    before.players[0].active!.damage = 50;
    before.players[0].bench = [pokemon("014")];
    const next = structuredClone(before);
    next.version++;
    next.players[0].active!.damage = 20;
    [next.players[0].active, next.players[0].bench[0]] = [
      next.players[0].bench[0],
      next.players[0].active!,
    ];
    next.players[1].hand.push(...next.players[1].active!.cards);
    next.players[1].active = null;
    expect(
      collectBattleEffects(before, next, 0).filter((e) => e.kind === "hit"),
    ).toEqual([]);
  });
  it("announces the first turn after opening choices finish even when the designated player is unchanged", () => {
    const view = projectGame(fixture(), 0);
    const before = { ...view, version: 0, turnNo: 0 };
    const next = { ...view, version: 1, turnNo: 1 };
    expect(
      collectBattleEffects(before, next, 0).filter((e) => e.kind === "turn"),
    ).toMatchObject([{ kind: "turn", player: 0, turnNo: 1 }]);
  });
  it("announces each real turn transition with the correct acting player for both perspectives", () => {
    const g = fixture(),
      next = applyAction(g, 0, { type: "end" });
    for (const seat of [0, 1] as const)
      expect(
        collectBattleEffects(
          projectGame(g, seat),
          projectGame(next, seat),
          seat,
        ).filter((e) => e.kind === "turn"),
      ).toMatchObject([
        { kind: "turn", player: 1, turnNo: 4, name: next.players[1].name },
      ]);
    const current = projectGame(next, 0);
    expect(collectBattleEffects(current, structuredClone(current), 0)).toEqual(
      [],
    );
  });
  it("never announces another turn after a draw failure or concession finishes the game", () => {
    const g = fixture();
    g.players[1].deck = [];
    const lost = applyAction(g, 0, { type: "end" });
    expect(
      collectBattleEffects(projectGame(g, 0), projectGame(lost, 0), 0).some(
        (e) => e.kind === "turn",
      ),
    ).toBe(false);
    const conceded = applyAction(g, 0, { type: "concede" });
    expect(
      collectBattleEffects(projectGame(g, 0), projectGame(conceded, 0), 0).some(
        (e) => e.kind === "turn",
      ),
    ).toBe(false);
  });
  it("animates real draws for each player without disclosing opponent cards", () => {
    const g = fixture();
    g.players[0].hand = [card("053")];
    const before = projectGame(g, 0);
    const next = applyAction(g, 0, {
      type: "trainer",
      card: g.players[0].hand[0].uid,
    });
    const own = collectBattleEffects(before, projectGame(next, 0), 0);
    expect(own.find((e) => e.kind === "draw")).toMatchObject({
      kind: "draw",
      player: 0,
      count: 3,
    });
    expect(own.find((e) => e.kind === "play")).toMatchObject({
      kind: "play",
      label: "出牌",
    });
    const observer = collectBattleEffects(
      projectGame(g, 1),
      projectGame(next, 1),
      1,
    );
    const draw = observer.find((e) => e.kind === "draw");
    expect(draw).toMatchObject({ kind: "draw", cards: [] });
    for (const c of next.players[0].hand)
      expect(JSON.stringify(observer)).not.toContain(c.uid);
  });
  it("does not animate duplicate acknowledgements, stale snapshots, or a different game", () => {
    const view = projectGame(fixture(), 0);
    expect(collectBattleEffects(view, structuredClone(view), 0)).toEqual([]);
    expect(
      collectBattleEffects(view, { ...view, version: view.version - 1 }, 0),
    ).toEqual([]);
    expect(
      collectBattleEffects(view, { ...view, id: "different", version: 999 }, 0),
    ).toEqual([]);
  });
  it("uses every published coin result in order, including consecutive equal faces", () => {
    const g = fixture();
    g.players[0].active = pokemon("014", ["PSY"]);
    const next = applyAction(g, 0, { type: "attack", index: 0 });
    for (const seat of [0, 1] as const) {
      const effects = collectBattleEffects(
        projectGame(g, seat),
        projectGame(next, seat),
        seat,
      ).filter((e) => e.kind === "coin");
      expect(effects.map((e) => e.result)).toEqual(
        next.log
          .slice(g.log.length)
          .filter((l) => l.startsWith("硬币："))
          .map((l) => (l === "硬币：正面" ? "heads" : "tails")),
      );
      expect(effects).toHaveLength(3);
      expect(new Set(effects.map((e) => e.id)).size).toBe(3);
    }
  });
  it("animates an evolved top card and newly attached energy without replaying the old stack", () => {
    let g = fixture();
    const base = pokemon("014"),
      evolution = card("015");
    g.players[0].bench = [base];
    g.players[0].hand = [evolution, card("PSY")];
    const evolved = applyAction(g, 0, {
      type: "evolve",
      card: evolution.uid,
      target: base.uid,
    });
    expect(
      collectBattleEffects(projectGame(g, 0), projectGame(evolved, 0), 0),
    ).toMatchObject([
      { kind: "play", label: "进化", target: base.uid, card: evolution },
    ]);
    const attached = applyAction(evolved, 0, {
      type: "attach",
      card: evolved.players[0].hand[0].uid,
      target: base.uid,
    });
    expect(
      collectBattleEffects(
        projectGame(evolved, 0),
        projectGame(attached, 0),
        0,
      ),
    ).toMatchObject([{ kind: "play", label: "附能", target: base.uid }]);
  });
  it("does not confuse a Pokémon searched directly onto the bench with a draw", () => {
    let g = fixture();
    g.players[0].hand = [card("041")];
    g = applyAction(g, 0, { type: "trainer", card: g.players[0].hand[0].uid });
    const next = choose(g, [g.pending!.options[0].id]);
    const events = collectBattleEffects(
      projectGame(g, 1),
      projectGame(next, 1),
      1,
    );
    expect(events.some((e) => e.kind === "draw")).toBe(false);
    expect(events).toMatchObject([{ kind: "play", label: "出场" }]);
  });
  it("does not show every discarded trainer as played when Research discards your hand", () => {
    const g = fixture();
    const research = card("054");
    g.players[0].hand = [research, card("053"), card("045")];
    const next = applyAction(g, 0, { type: "trainer", card: research.uid });
    expect(
      collectBattleEffects(projectGame(g, 0), projectGame(next, 0), 0).filter(
        (e) => e.kind === "play",
      ),
    ).toHaveLength(1);
  });
});

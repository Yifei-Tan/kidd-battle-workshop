import { describe, it, expect } from "vitest";
import { createGame, applyAction, projectGame } from "../shared/engine";
import { board, def } from "../shared/catalog";
import { inspectedCardActions } from "../src/card-actions";
import { actionSchema } from "../server/protocol";
import type { Game, Seat } from "../shared/types";

function setup() {
  const g = createGame("setup-undo", ["甲", "乙"], ["mewtwo", "dragonite"], 42);
  return applyAction(g, g.chooser, { type: "first", first: 0 });
}
function firstBasic(g: Game, s: Seat) {
  return g.players[s].hand.find((c) => def(c).stage === 0)!;
}
function conserved(g: Game) {
  for (const p of g.players) {
    const cards = [
      ...p.deck,
      ...p.hand,
      ...p.prizes,
      ...p.discard,
      ...board(p).flatMap((m) => [...m.cards, ...m.energy]),
    ];
    expect(cards).toHaveLength(60);
    expect(new Set(cards.map((c) => c.uid)).size).toBe(60);
  }
}

describe("reversible private opening placement", () => {
  it("returns the active Pokémon to the hand and permits placing the same card on the bench", () => {
    let g = setup();
    const c = firstBasic(g, 0),
      deck = structuredClone(g.players[0].deck),
      rng = structuredClone(g.randomLog);
    g = applyAction(g, 0, { type: "place", card: c.uid, position: "active" });
    expect(inspectedCardActions(projectGame(g, 0), 0, c)).toContainEqual({
      type: "setupReturn",
      target: c.uid,
    });
    g = applyAction(g, 0, { type: "setupReturn", target: c.uid });
    expect(g.players[0].active).toBeNull();
    expect(g.players[0].hand).toContainEqual(c);
    expect(() => applyAction(g, 0, { type: "setupDone" })).toThrow(
      "战斗宝可梦",
    );
    expect(() =>
      applyAction(g, 0, { type: "setupReturn", target: c.uid }),
    ).toThrow("不在场上");
    g = applyAction(g, 0, { type: "place", card: c.uid, position: "bench" });
    expect(g.players[0].bench[0].uid).toBe(c.uid);
    expect(g.players[0].deck).toEqual(deck);
    expect(g.randomLog).toEqual(rng);
    conserved(g);
  });
  it("returns a bench Pokémon without disturbing the active Pokémon or revealing its identity", () => {
    let g = setup();
    const c = firstBasic(g, 0);
    g = applyAction(g, 0, { type: "place", card: c.uid, position: "bench" });
    const logs = [...g.log];
    g = applyAction(g, 0, { type: "setupReturn", target: c.uid });
    expect(g.players[0].bench).toHaveLength(0);
    expect(g.players[0].hand).toHaveLength(7);
    expect(g.log).toEqual(logs);
    const opponent = projectGame(g, 1);
    expect(opponent.players[0].hand).toEqual([]);
    expect(JSON.stringify(opponent)).not.toContain(c.uid);
    conserved(g);
  });
  it("can return the whole board at once, then redo placement and finish setup normally", () => {
    let g = setup();
    const p = g.players[0],
      basic = firstBasic(g, 0);
    // Arrange a second Basic from the same deck while conserving all 60 instances.
    const secondIndex = p.deck.findIndex((c) => def(c).stage === 0);
    const second = p.deck.splice(secondIndex, 1)[0];
    p.hand.push(second);
    const spare = p.hand.find(
      (c) => c.uid !== basic.uid && c.uid !== second.uid,
    )!;
    p.deck.push(p.hand.splice(p.hand.indexOf(spare), 1)[0]);
    g = applyAction(g, 0, {
      type: "place",
      card: basic.uid,
      position: "active",
    });
    g = applyAction(g, 0, {
      type: "place",
      card: second.uid,
      position: "bench",
    });
    g = applyAction(g, 0, { type: "setupReset" });
    expect(board(g.players[0])).toHaveLength(0);
    expect(g.players[0].hand).toHaveLength(7);
    expect(() => applyAction(g, 0, { type: "setupReset" })).toThrow(
      "没有可收回",
    );
    g = applyAction(g, 0, {
      type: "place",
      card: second.uid,
      position: "active",
    });
    g = applyAction(g, 0, { type: "setupDone" });
    expect(g.players[0].setupDone).toBe(true);
    conserved(g);
  });
  it("requires reopening your confirmation and preserves the opponent confirmation", () => {
    let g = setup();
    const a = firstBasic(g, 0),
      b = firstBasic(g, 1);
    g = applyAction(g, 0, { type: "place", card: a.uid, position: "active" });
    g = applyAction(g, 0, { type: "setupDone" });
    expect(() =>
      applyAction(g, 0, { type: "setupReturn", target: a.uid }),
    ).toThrow("已完成");
    expect(projectGame(g, 0).legal).toContainEqual({ type: "setupEdit" });
    g = applyAction(g, 0, { type: "setupEdit" });
    expect(g.players[0].setupDone).toBe(false);
    g = applyAction(g, 1, { type: "place", card: b.uid, position: "active" });
    g = applyAction(g, 1, { type: "setupDone" });
    expect(g.phase).toBe("setup");
    g = applyAction(g, 0, { type: "setupReset" });
    expect(g.players[1].setupDone).toBe(true);
    g = applyAction(g, 0, { type: "place", card: a.uid, position: "active" });
    g = applyAction(g, 0, { type: "setupDone" });
    expect(g.phase).toBe("playing");
    expect(g.players.every((p) => p.prizes.length === 6)).toBe(true);
    conserved(g);
  });
  it("rejects another player’s card, invalid targets, and all rollback commands after play starts", () => {
    let g = setup();
    const b = firstBasic(g, 1);
    g = applyAction(g, 1, { type: "place", card: b.uid, position: "active" });
    expect(() =>
      applyAction(g, 0, { type: "setupReturn", target: b.uid }),
    ).toThrow("不在场上");
    const a = firstBasic(g, 0);
    g = applyAction(g, 0, { type: "place", card: a.uid, position: "active" });
    g = applyAction(g, 0, { type: "setupDone" });
    g = applyAction(g, 1, { type: "setupDone" });
    for (const action of [
      { type: "setupReturn", target: a.uid },
      { type: "setupReset" },
      { type: "setupEdit" },
    ] as const)
      expect(() => applyAction(g, 0, action)).toThrow();
    expect(
      projectGame(g, 0).legal.some((a) =>
        ["setupReturn", "setupReset", "setupEdit"].includes(a.type),
      ),
    ).toBe(false);
    conserved(g);
  });
  it("validates the new commands at the network boundary", () => {
    expect(
      actionSchema.parse({ type: "setupReturn", target: "0-014-0" }),
    ).toEqual({ type: "setupReturn", target: "0-014-0" });
    expect(actionSchema.safeParse({ type: "setupReturn" }).success).toBe(false);
    expect(actionSchema.safeParse({ type: "setupReset" }).success).toBe(true);
    expect(actionSchema.safeParse({ type: "setupEdit" }).success).toBe(true);
  });
});

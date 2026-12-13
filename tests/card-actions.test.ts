import { describe, it, expect } from "vitest";
import { applyAction, projectGame } from "../shared/engine";
import { top } from "../shared/catalog";
import { inspectedCardActions, unavailableCardHint } from "../src/card-actions";
import { card, fixture, pokemon, choose } from "./helpers";

describe("drawn evolution and evolved Pokémon controls", () => {
  it("allows the evolution drawn at turn start from either the hand or the existing Pokémon", () => {
    let g = fixture();
    const base = pokemon("014"),
      evolution = card("015");
    g.players[0].bench = [base];
    g.players[0].turns = 1;
    g.turn = 1;
    g.turnNo = 2;
    g.players[0].deck.unshift(evolution);
    g = applyAction(g, 1, { type: "end" });
    const view = projectGame(g, 0),
      expected = { type: "evolve" as const, card: evolution.uid, target: base.uid };
    expect(g.players[0].hand).toContainEqual(evolution);
    expect(inspectedCardActions(view, 0, evolution)).toContainEqual(expected);
    expect(inspectedCardActions(view, 0, base.cards[0])).toContainEqual(
      expected,
    );
    g = applyAction(g, 0, expected);
    expect(top(g.players[0].bench[0]).id).toBe("015");
  });

  it("maps a freshly evolved Xatu card back to its stable board ID and immediately uses the ability", () => {
    let g = fixture();
    const base = pokemon("014"),
      evolution = card("015"),
      energy = card("PSY");
    g.players[0].bench = [base];
    g.players[0].hand = [evolution, energy];
    g = applyAction(g, 0, {
      type: "evolve",
      card: evolution.uid,
      target: base.uid,
    });
    expect(evolution.uid).not.toBe(base.uid);
    const actions = inspectedCardActions(projectGame(g, 0), 0, evolution);
    const ability = actions.find((a) => a.type === "ability")!;
    expect(ability).toEqual({ type: "ability", target: base.uid });
    g = applyAction(g, 0, ability);
    g = choose(g, [energy.uid]);
    g = choose(g, [base.uid]);
    expect(g.players[0].bench[0].energy).toContainEqual(energy);
    expect(g.players[0].hand).toHaveLength(2);
    expect(g.players[0].attached).toBe(false);
    expect(
      inspectedCardActions(projectGame(g, 0), 0, evolution),
    ).not.toContainEqual(ability);
    expect(unavailableCardHint(projectGame(g, 0), 0, evolution)).toContain(
      "已使用过",
    );
  });

  it("offers second-stage evolution from an already evolved card without changing its board identity", () => {
    let g = fixture();
    const base = pokemon("021"),
      stage1 = card("022"),
      stage2 = card("023");
    base.cards.push(stage1);
    base.evolved = 1;
    g.players[0].bench = [base];
    g.players[0].hand = [stage2];
    expect(inspectedCardActions(projectGame(g, 0), 0, stage1)).toContainEqual({
      type: "evolve",
      card: stage2.uid,
      target: base.uid,
    });
  });

  it("still blocks newly placed Pokémon and explains the target restriction", () => {
    const g = fixture(),
      base = pokemon("014"),
      evolution = card("015");
    base.entered = g.turnNo;
    g.players[0].bench = [base];
    g.players[0].hand = [evolution];
    expect(inspectedCardActions(projectGame(g, 0), 0, evolution)).toEqual([]);
    expect(unavailableCardHint(projectGame(g, 0), 0, evolution)).toContain(
      "目标宝可梦本回合刚入场",
    );
    expect(() =>
      applyAction(g, 0, {
        type: "evolve",
        card: evolution.uid,
        target: base.uid,
      }),
    ).toThrow("不能进化");
  });

  it("never shows your evolution or ability commands when inspecting the opponent's card", () => {
    let g = fixture();
    const base = pokemon("014"),
      evolution = card("015");
    base.cards.push(evolution);
    g.players[1].bench = [base];
    g.players[0].hand = [card("PSY")];
    expect(inspectedCardActions(projectGame(g, 0), 0, evolution)).toEqual([]);
  });

  it("explains why Xatu cannot use its ability without Psychic energy or a bench", () => {
    const g = fixture(),
      xatu = pokemon("015");
    g.players[0].active = xatu;
    const view = projectGame(g, 0);
    expect(unavailableCardHint(view, 0, xatu.cards[0])).toContain("基本超能量");
    g.players[0].hand = [card("PSY")];
    expect(unavailableCardHint(projectGame(g, 0), 0, xatu.cards[0])).toContain(
      "备战区",
    );
  });

  it("waits for Roark's remaining recovery before evolving a card just drawn", () => {
    let g = fixture();
    const base = pokemon("014"),
      evolution = card("015"),
      roark = card("055"),
      energy = card("PSY");
    g.players[0].bench = [base];
    g.players[0].hand = [roark];
    g.players[0].deck.unshift(evolution);
    g.players[0].discard = [energy];
    g = applyAction(g, 0, { type: "trainer", card: roark.uid });
    expect(inspectedCardActions(projectGame(g, 0), 0, evolution)).toEqual([]);
    expect(unavailableCardHint(projectGame(g, 0), 0, evolution)).toContain(
      "先完成当前选牌",
    );
    g = choose(g, [energy.uid]);
    expect(
      inspectedCardActions(projectGame(g, 0), 0, evolution),
    ).toContainEqual({ type: "evolve", card: evolution.uid, target: base.uid });
  });
});

import { createGame, applyAction } from "../../shared/engine";
import type { Card, Game, Pokemon, Seat } from "../../shared/types";

export { EVOLUTION_TOKENS } from "./tokens";

export function openingGame(chooser: Seat): Game {
  for (let seed = 1; seed < 100; seed++) {
    const g = createGame(
      `opening-${chooser}`,
      ["开局甲", "开局乙"],
      ["mewtwo", "dragonite"],
      seed,
    );
    if (g.chooser === chooser) return g;
  }
  throw Error("Missing opening seed");
}

// A fully conserved 60-card setup immediately after drawing Xatu on turn two.
export function drawnEvolutionGame(): Game {
  const g = createGame(
    "drawn-evolution-regression",
    ["回归甲", "回归乙"],
    ["mewtwo", "dragonite"],
    42,
  );
  for (const p of g.players) {
    p.deck.push(...p.hand.splice(0));
    p.setupDone = true;
    p.turns = 1;
  }
  const take = (seat: 0 | 1, def: string) => {
    const cards = g.players[seat].deck;
    const index = cards.findIndex((c) => c.def === def);
    if (index < 0) throw Error("Missing fixture card");
    return cards.splice(index, 1)[0];
  };
  const place = (card: Card): Pokemon => ({
    uid: card.uid,
    cards: [card],
    energy: [],
    damage: 0,
    entered: 0,
    evolved: -1,
    conditions: [],
  });
  const evolution = take(0, "015");
  g.players[0].active = place(take(0, "012"));
  g.players[0].bench = [place(take(0, "014"))];
  g.players[0].hand = [take(0, "PSY")];
  g.players[1].active = place(take(1, "021"));
  for (const p of g.players) p.prizes = p.deck.splice(-6);
  g.players[0].deck.unshift(evolution);
  g.phase = "playing";
  g.turn = 1;
  g.first = 0;
  g.turnNo = 2;
  g.log = [];
  return applyAction(g, 1, { type: "end" });
}

export function effectsGame(): Game {
  const g = drawnEvolutionGame();
  g.id = "visual-effects-regression";
  g.log = [];
  const p = g.players[0],
    old = p.active!;
  p.active = p.bench[0];
  p.bench = [old];
  const energy = p.hand.findIndex((c) => c.def === "PSY");
  p.active.energy.push(p.hand.splice(energy, 1)[0]);
  for (const def of ["053", "014"]) {
    const i = p.deck.findIndex((c) => c.def === def);
    p.hand.push(p.deck.splice(i, 1)[0]);
  }
  return g;
}

export function damageGame(): Game {
  const g = drawnEvolutionGame();
  g.id = "damage-regression";
  const p = g.players[0],
    q = g.players[1];
  for (const id of ["PSY", "PSY"]) {
    const hand = p.hand.findIndex((c) => c.def === id);
    if (hand >= 0) p.active!.energy.push(p.hand.splice(hand, 1)[0]);
    else {
      const index = p.deck.findIndex((c) => c.def === id);
      if (index < 0) throw Error("Missing damage fixture energy");
      p.active!.energy.push(p.deck.splice(index, 1)[0]);
    }
  }
  for (const id of ["022", "023"]) {
    const index = q.deck.findIndex((c) => c.def === id);
    if (index < 0) throw Error("Missing damage fixture evolution");
    q.active!.cards.push(q.deck.splice(index, 1)[0]);
  }
  q.active!.damage = 240;
  return g;
}

export function cameruptGame(): Game {
  const g = createGame(
    "camerupt-effects",
    ["喷火甲", "喷火乙"],
    ["camerupt", "dragonite"],
    42,
  );
  for (const p of g.players) {
    p.deck.push(...p.hand.splice(0));
    p.setupDone = true;
    p.turns = 2;
  }
  const take = (seat: 0 | 1, id: string) => {
    const p = g.players[seat],
      index = p.deck.findIndex((c) => c.def === id);
    if (index < 0) throw Error(`Missing Camerupt fixture card ${id}`);
    return p.deck.splice(index, 1)[0];
  };
  const place = (
    seat: 0 | 1,
    ids: string[],
    energies: string[] = [],
  ): Pokemon => {
    const cards = ids.map((id) => take(seat, id));
    return {
      uid: cards[0].uid,
      cards,
      energy: energies.map((id) => take(seat, id)),
      damage: 0,
      conditions: [],
      entered: 0,
      evolved: 0,
    };
  };
  g.players[0].active = place(0, ["005", "006"], ["FIR", "FIR"]);
  g.players[0].bench = [place(0, ["007", "008"], ["FIR"])];
  g.players[1].active = place(1, ["021", "022", "023"]);
  g.players[0].hand = ["039", "046"].map((id) => take(0, id));
  const ordered = ["005", "FIR", "053"].map((id) => take(0, id));
  g.players[0].deck.unshift(...ordered);
  g.players[1].deck.unshift(take(1, "WAT"));
  for (const p of g.players) p.prizes = p.deck.splice(-6);
  g.turn = 0;
  g.turnNo = 3;
  g.phase = "playing";
  g.log = [];
  return g;
}

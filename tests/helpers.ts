import { applyAction, createGame, other } from "../shared/engine";
import { def } from "../shared/catalog";
import type { Card, DeckId, Game, Pokemon, Seat } from "../shared/types";
let uid = 0;
export const card = (id: string): Card => ({ uid: `test-${++uid}`, def: id });
export const pokemon = (id: string, energies: string[] = []): Pokemon => ({
  uid: `mon-${++uid}`,
  cards: [card(id)],
  energy: energies.map(card),
  damage: 0,
  entered: 0,
  evolved: -1,
  conditions: [],
});
export function started(
  seed = 42,
  decks: [DeckId, DeckId] = ["mewtwo", "dragonite"],
) {
  let g = createGame("test-game", ["甲", "乙"], decks, seed);
  g = applyAction(g, g.chooser, { type: "first", first: 0 });
  for (const s of [0, 1] as Seat[]) {
    const c = g.players[s].hand.find(
      (c) => def(c).kind === "pokemon" && def(c).stage === 0,
    )!;
    g = applyAction(g, s, { type: "place", card: c.uid, position: "active" });
    g = applyAction(g, s, { type: "setupDone" });
  }
  while (g.pending) {
    g = applyAction(g, g.pending.player, {
      type: "choose",
      choiceId: g.pending.id,
      ids: ["0"],
    });
  }
  return g;
}
export function fixture() {
  const g = started();
  g.players.forEach((p) => {
    p.turns = 2;
    p.hand = [];
    p.bench = [];
    p.attached = false;
    p.supporter = false;
    p.retreated = false;
  });
  g.turn = 0;
  g.turnNo = 3;
  g.players[0].active = pokemon("012", ["PSY", "PSY"]);
  g.players[1].active = pokemon("023", ["WAT", "LIG"]);
  return g;
}
export function choose(g: Game, ids: string[]) {
  if (!g.pending) throw Error("No choice");
  return applyAction(g, g.pending.player, {
    type: "choose",
    choiceId: g.pending.id,
    ids,
  });
}
export function autoChoices(g: Game) {
  let count = 0;
  while (g.pending) {
    if (++count > 100) throw Error("Choice loop");
    g = choose(
      g,
      g.pending.options.slice(0, g.pending.max).map((o) => o.id),
    );
  }
  return g;
}

import { createGame } from "../../shared/engine";
import type { Card, Pokemon } from "../../shared/types";
export { MASTER_TOKENS } from "./tokens";
export function masterGame(wide = false) {
  const g = createGame(
    "master-regression",
    ["大师甲", "大师乙"],
    ["ragingbolt", "dragapult"],
    42,
  );
  for (const p of g.players) {
    p.deck.push(...p.hand.splice(0));
    p.turns = 2;
    p.setupDone = true;
  }
  const take = (seat: 0 | 1, id: string) => {
    const p = g.players[seat],
      c = p.deck.find((c) => c.def === id);
    if (!c) throw Error("Missing " + id);
    p.deck.splice(p.deck.indexOf(c), 1);
    return c;
  };
  const place = (c: Card): Pokemon => ({
    uid: c.uid,
    cards: [c],
    energy: [],
    damage: 0,
    entered: 0,
    evolved: -1,
    conditions: [],
  });
  const bolt = place(take(0, "m2a-008"));
  bolt.energy = [take(0, "m2a-LIG"), take(0, "m2a-FIG")];
  g.players[0].active = bolt;
  const ogerpon = place(take(0, "m2a-001"));
  ogerpon.energy = [take(0, "m2a-GRA")];
  g.players[0].bench = [ogerpon];
  const dragon = place(take(1, "m2b-005"));
  dragon.cards.push(take(1, "m2b-006"), take(1, "m2b-007"));
  dragon.energy = [take(1, "m2b-033")];
  g.players[1].active = dragon;
  g.players[1].bench = [place(take(1, "m2b-002"))];
  if (wide) {
    for (const id of [
      "m2a-001",
      "m2a-001",
      "m2a-010",
      "m2a-010",
      "m2a-010",
      "m2a-012",
      "m2a-012",
    ])
      g.players[0].bench.push(place(take(0, id)));
    g.stadium = { card: take(0, "m2a-031"), owner: 0 };
    g.players[1].hand = [take(1, "m2b-031")];
  }
  for (const p of g.players) p.prizes = p.deck.splice(-6);
  g.phase = "playing";
  g.turn = 0;
  g.first = 0;
  g.turnNo = 3;
  g.log = [];
  return g;
}

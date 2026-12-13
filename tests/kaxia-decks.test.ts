import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CARDS, DECKS, top } from "../shared/catalog";
import { parseKaxiaBackup } from "../shared/kaxia-import";
import { validateCustomDeck } from "../shared/custom-deck";
import { applyAction, legalActions, projectGame } from "../shared/engine";
import { attacks, energyUnits, maxHp } from "../shared/card-rules";
import { deckSchema } from "../server/protocol";
import {
  card,
  pokemon,
  fixture,
  choose,
  autoChoices,
  started,
} from "./helpers";
import type { Game, Seat } from "../shared/types";
const id = (s: string) => `kx-${s}`;
const play = (g: Game, key: string, seat: Seat = 0) => {
  const c = card(key);
  g.players[seat].hand.push(c);
  return applyAction(g, seat, { type: "trainer", card: c.uid });
};
const ability = (g: Game, target = g.players[0].active!.uid) =>
  applyAction(g, 0, { type: "ability", target });
describe("Kaxia original decks", () => {
  it("imports precisely the two saved 60-card lists with exact non-energy printings", () => {
    const previews = parseKaxiaBackup(
      readFileSync("docs/sources/kaxia-decks.json", "utf8"),
    );
    for (const [i, key] of ["cynthiaKaxia", "dragapultDusknoir"].entries()) {
      expect(previews[i].errors).toEqual([]);
      const normalize = (cards: [string, number][]) =>
        cards.map(([id, count]) => [
          CARDS[id].kind === "energy" && !CARDS[id].special
            ? CARDS[id].name
            : id,
          count,
        ]);
      expect(normalize(previews[i].deck!.cards)).toEqual(
        normalize(DECKS[key as keyof typeof DECKS].cards),
      );
      expect(previews[i].total).toBe(60);
      expect(deckSchema.safeParse(key).success).toBe(true);
    }
    expect(DECKS.dragapult.name).toContain("大师");
    for (const key of ["cynthiaKaxia", "dragapultDusknoir"] as const)
      expect(started(42, [key, key]).phase).toBe("playing");
  });
  it("preserves the complete effects of verified reprints", () => {
    for (const c of Object.values(CARDS).filter(
      (c) => c.ruleId && c.kind === "pokemon",
    )) {
      const original = CARDS[c.ruleId!];
      for (const field of [
        "hp",
        "type",
        "stage",
        "weakness",
        "resistance",
        "retreat",
        "prizes",
        "evolvesFrom",
        "attacks",
        "abilities",
      ] as const)
        expect(c[field], `${c.id}: ${field}`).toEqual(original[field]);
    }
  });
  it("enforces ACE SPEC across different names", () => {
    const cards = structuredClone(DECKS.dragapultDusknoir.cards);
    cards.find(([c]) => c === id("CSV7C-177"))![1]--;
    cards.push([id("CSV8C-176"), 1]);
    expect(() => validateCustomDeck({ name: "test", cards })).toThrow(
      "ACE SPEC",
    );
  });
  it("Budew blocks items on the next turn, even after switching, but permits tools and supporters", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV9.5C-004"));
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.turn).toBe(1);
    g.players[1].bench = [pokemon("021")];
    expect(() => play(g, id("CSV7C-177"), 1)).toThrow("物品");
    const locked = g.players[1].hand.at(-1)!;
    expect(legalActions(g, 1)).not.toContainEqual({
      type: "trainer",
      card: locked.uid,
    });
    g = autoChoices(play(g, id("CSV10C-200"), 1));
    g = play(g, "30-040", 1);
    g = applyAction(g, 1, { type: "end" });
    g = applyAction(g, 0, { type: "end" });
    expect(() => play(g, id("CSV7C-177"), 1)).not.toThrow();
  });
  it("Gabite searches Cynthia Pokémon once per turn and keeps choices private across restore", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV10C-112"));
    g.players[0].deck = [
      card(id("CSV10C-113")),
      card("023"),
      card(id("CSV10C-200")),
    ];
    g = ability(g);
    expect(g.pending!.options.map((o) => o.card!.def)).toEqual([
      id("CSV10C-113"),
    ]);
    expect(projectGame(g, 1).pending).toBeNull();
    const ids = [g.pending!.options[0].id];
    expect(choose(JSON.parse(JSON.stringify(g)), ids)).toEqual(choose(g, ids));
    g = choose(g, ids);
    expect(() => ability(g)).toThrow("已使用");
  });
  it("Garchomp draws optionally, stacks Roserade bonuses, and discards every attached energy", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV10C-113"), ["h6-FIG", "h6-FIG"]);
    g.players[0].bench = [pokemon(id("CSV10C-005")), pokemon(id("CSV10C-005"))];
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.players[1].active!.damage).toBe(160);
    g = choose(g, ["draw"]);
    expect(g.players[0].hand).toHaveLength(6);
    g = fixture();
    g.players[0].active = pokemon(id("CSV10C-113"), [
      "h6-FIG",
      "h6-FIG",
      id("CSV1C-127"),
    ]);
    g = applyAction(g, 0, { type: "attack", index: 1 });
    expect(g.players[0].active!.energy).toHaveLength(0);
    expect(
      g.players[0].discard.filter((c) => CARDS[c.def].kind === "energy"),
    ).toHaveLength(3);
  });
  it("Gible ignores resistance and Spiritomb counts only Cynthia bench counters without weakness", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV10C-111"), ["h6-FIG"]);
    g.players[1].active = pokemon("015"); // fighting resistance
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.players[1].active!.damage).toBe(20);
    g = fixture();
    g.players[0].active = pokemon(id("CSV10C-138"), ["PSY"]);
    const rose = pokemon(id("CSV10C-005"));
    rose.damage = 40;
    const unrelated = pokemon("012");
    unrelated.damage = 90;
    g.players[0].bench = [rose, unrelated];
    g.players[1].active = pokemon("30-014");
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(g.players[1].active!.damage).toBe(70);
  });
  it("Power Weight raises HP, Jamming Tower removes it and immediately resolves knockouts", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV10C-113"));
    g.players[0].active.tools = [card(id("CSV10C-200"))];
    g.players[0].active.damage = 350;
    g.players[0].bench = [pokemon("012")];
    expect(maxHp(g.players[0].active, g)).toBe(400);
    g = play(g, id("CSV8C-203"));
    expect(g.players[0].active).toBeNull();
    expect(g.pending!.player).toBe(1);
    expect(g.pending!.min).toBe(2);
  });
  it("Jamming Tower suppresses TM Evolution and its expiry until the stadium is replaced", () => {
    let g = fixture();
    g.players[0].active!.tools = [card(id("CSV5C-119"))];
    g.stadium = { card: card(id("CSV8C-203")), owner: 0 };
    expect(attacks(g.players[0].active!, g)).toHaveLength(2);
    expect(() => applyAction(g, 0, { type: "attack", index: 2 })).toThrow(
      "招式不存在",
    );
    g = applyAction(g, 0, { type: "end" });
    expect(g.players[0].active!.tools).toHaveLength(1);
    g = applyAction(g, 1, { type: "end" });
    g = play(g, id("CSV10C-219"));
    expect(attacks(g.players[0].active!, g)).toHaveLength(3);
    g = applyAction(g, 0, { type: "end" });
    expect(g.players[0].active!.tools).toHaveLength(0);
  });
  it("Watchtower disables Colorless abilities but preserves Darkness passive abilities", () => {
    let g = fixture();
    g.stadium = { card: card(id("CSV10C-219")), owner: 0 };
    g.players[0].active = pokemon("m2c-009");
    expect(() => ability(g)).toThrow("监视塔");
    g.players[0].active = pokemon("m2a-001");
    g.players[0].bench = [pokemon("m2a-010")];
    g.players[0].hand = [card("m2a-011")];
    g = applyAction(g, 0, {
      type: "evolve",
      card: g.players[0].hand[0].uid,
      target: g.players[0].bench[0].uid,
    });
    expect(g.pending).toBeNull();
    g.players[0].active = pokemon("012");
    g.players[0].bench = [pokemon("30-020")];
    expect(() => applyAction(g, 0, { type: "retreat" })).not.toThrow();
  });
  it.each([
    ["CSV8C-082", 50],
    ["CSV8C-083", 130],
  ] as const)(
    "Cursed Bomb %s places counters and awards the opponent a prize for its own KO",
    (key, amount) => {
      let g = fixture();
      g.players[0].active = pokemon(id(key));
      g.players[0].bench = [pokemon("012")];
      g.players[1].active!.protectedTurn = g.turnNo;
      g = ability(g);
      const target = g.players[1].active!.uid;
      g = choose(g, [target]);
      expect(g.players[1].active!.damage).toBe(amount); // ability bypasses attack protection
      expect(g.players[0].active).toBeNull();
      expect(g.pending!.player).toBe(1);
      expect(g.pending!.min).toBe(1);
      expect(g.players[0].lastAttackKnockoutTurn).toBeUndefined();
    },
  );
  it("Cursed Bomb resolves simultaneous KOs before prizes and restores pending choices", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV8C-083"));
    g.players[0].bench = [pokemon("012")];
    g.players[1].bench = [pokemon("021")];
    g = ability(g);
    const target = g.players[1].bench[0].uid;
    expect(choose(g, [target])).toEqual(
      choose(JSON.parse(JSON.stringify(g)), [target]),
    );
    g = autoChoices(choose(g, [target]));
    expect(g.players.map((p) => p.prizes.length)).toEqual([5, 5]);
    expect(g.turn).toBe(0);
  });
  it("Hawlucha triggers only when benched from hand, hits distinct targets, and may be skipped", () => {
    let g = fixture();
    g.players[1].bench = [pokemon("012"), pokemon("023")];
    const hawk = card(id("CSV1C-079"));
    g.players[0].hand = [hawk];
    g = applyAction(g, 0, { type: "place", card: hawk.uid, position: "bench" });
    expect(() => choose(g, [g.pending!.options[0].id])).toThrow("2只");
    g = choose(
      g,
      g.pending!.options.map((o) => o.id),
    );
    expect(g.players[1].bench.map((m) => m.damage)).toEqual([10, 10]);
    expect(() => ability(g, g.players[0].bench[0].uid)).toThrow("没有可使用");
    g = fixture();
    g.players[1].bench = [pokemon("012")];
    g.players[0].deck = [card(id("CSV1C-079"))];
    g = autoChoices(play(g, id("CSV7C-177")));
    expect(g.players[1].bench[0].damage).toBe(0);
  });
  it("Duskull recovers to the bench and Dusknoir prevents retreat on the following turn", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV8C-081"), ["PSY"]);
    g.players[0].discard = [
      card(id("CSV8C-081")),
      card(id("CSV8C-081")),
      card("012"),
    ];
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 0 }));
    expect(g.players[0].bench.map(top).map((c) => c.name)).toEqual([
      "夜巡灵",
      "夜巡灵",
    ]);
    g = fixture();
    g.players[0].active = pokemon(id("CSV8C-083"), ["PSY", "PSY", "PSY"]);
    g.players[1].bench = [pokemon("021")];
    g = applyAction(g, 0, { type: "attack", index: 0 });
    expect(() => applyAction(g, 1, { type: "retreat" })).toThrow("不能撤退");
  });
  it("Secret Box pays three cards, searches one of each category and permits search failure", () => {
    let g = fixture();
    g.players[0].hand = [card("PSY"), card("PSY")];
    expect(() => play(g, id("CSV8C-176"))).toThrow("目标");
    g = fixture();
    g.players[0].hand = [card("PSY"), card("PSY"), card("PSY")];
    g.players[0].deck = [
      "CSV7C-177",
      "CSV10C-200",
      "CSV10C-212",
      "CSV10C-219",
    ].map((k) => card(id(k)));
    g = autoChoices(play(g, id("CSV8C-176")));
    expect(g.players[0].hand).toHaveLength(4);
    expect(g.players[0].discard).toHaveLength(4);
    expect(new Set(g.players[0].hand.map((c) => c.def)).size).toBe(4);
  });
  it("Unfair Stamp requires a previous-turn KO and draws 5/2; Lambda searches any trainer", () => {
    let g = fixture();
    expect(() => play(g, id("CSV8C-173"))).toThrow("昏厥");
    g = fixture();
    g.players[0].lastKnockoutTurn = g.turnNo - 1;
    g = play(g, id("CSV8C-173"));
    expect(g.players.map((p) => p.hand.length)).toEqual([5, 2]);
    g = fixture();
    g.players[0].deck = [
      card("012"),
      card(id("CSV10C-200")),
      card(id("CSV10C-219")),
    ];
    g = play(g, id("CSV10C-212"));
    expect(g.pending!.options.map((o) => CARDS[o.card!.def].kind)).toEqual([
      "trainer",
      "trainer",
    ]);
  });
  it("reprinted Dragapult, Drakloak, Munkidori, Luminous Energy and TM Evolution use existing effects", () => {
    let g = fixture();
    g.players[0].active = pokemon(id("CSV8C-158"));
    g = autoChoices(ability(g));
    expect(g.players[0].hand).toHaveLength(1);
    g = fixture();
    g.players[0].active = pokemon(id("CSV8C-159"), ["FIR", "PSY"]);
    g.players[1].bench = [pokemon("012")];
    g = applyAction(g, 0, { type: "attack", index: 1 });
    g = choose(g, Array(6).fill(g.players[1].bench[0].uid));
    expect(g.players[1].active!.damage).toBe(200);
    expect(g.players[1].bench[0].damage).toBe(60);
    const m = pokemon(id("CSV8C-094"), [id("CSV1C-127")]);
    expect(energyUnits(m)[0]).toContain("7");
    g = fixture();
    g.players[0].active = m;
    m.damage = 30;
    expect(() => ability(g)).not.toThrow();
    g = fixture();
    g.players[0].active!.tools = [card(id("CSV5C-119"))];
    g.players[0].bench = [pokemon(id("CSV8C-157"))];
    g.players[0].deck = [card(id("CSV8C-158"))];
    g = autoChoices(applyAction(g, 0, { type: "attack", index: 2 }));
    expect(top(g.players[0].bench[0]).name).toBe("多龙奇");
  });
});

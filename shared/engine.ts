import type { CustomDeck } from "./types";
import { validateCustomDeck } from "./custom-deck";
import { board, CARDS, DECKS, def, top } from "./catalog";
import {
  attacks,
  ruleId,
  toolsEnabled,
  abilityEnabled,
  maxHp,
  benchLimit,
  energyUnits,
  canPayAttack,
  rocketPokemon,
  rocketEnergy,
  MASTER_ATTACK_EFFECTS,
  MASTER_TRAINER_ALIASES,
} from "./card-rules";
import type {
  Action,
  Attack,
  Card,
  Choice,
  ChoiceOption,
  DeckId,
  Game,
  GameView,
  Player,
  PlayerView,
  Pokemon,
  Seat,
} from "./types";

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const optCard = (c: Card): ChoiceOption => ({
  id: c.uid,
  label: def(c).name,
  card: c,
});
const optMon = (p: Pokemon): ChoiceOption => ({
  id: p.uid,
  label: top(p).name,
  pokemon: p.uid,
  card: p.cards.at(-1),
});
const mons = (g: Game, s: Seat) => board(g.players[s]);
function log(g: Game, t: string) {
  g.log.push(t);
}
function rand(g: Game, kind: string) {
  let t = (g.seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const result = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  g.seed >>>= 0;
  g.randomLog.push({ kind, result });
  return result;
}
function coin(g: Game) {
  const heads = rand(g, "coin") >= 0.5;
  log(g, "硬币：" + (heads ? "正面" : "反面"));
  return heads;
}
function shuffle(g: Game, cards: Card[]) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rand(g, "shuffle") * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}
function draw(p: Player, n: number) {
  p.hand.push(...p.deck.splice(0, n));
}
function remove(cards: Card[], id: string) {
  const i = cards.findIndex((c) => c.uid === id);
  assert(i >= 0, "卡牌不在指定区域");
  return cards.splice(i, 1)[0];
}
function mon(g: Game, s: Seat, id: string) {
  const p = mons(g, s).find((p) => p.uid === id);
  assert(p, "目标宝可梦不在场上");
  return p;
}
function place(p: Player, c: Card, t: number): Pokemon {
  return {
    uid: c.uid,
    cards: [c],
    energy: [],
    damage: 0,
    entered: t,
    evolved: -1,
    conditions: [],
  };
}
function finish(g: Game, winner: Seat | null, reason: string) {
  g.phase = "finished";
  g.winner = winner;
  g.reason = reason;
  g.pending = null;
  g.queue = [];
  g.after = "none";
  log(g, reason);
}
function ask(
  g: Game,
  s: Seat,
  title: string,
  options: ChoiceOption[],
  min: number,
  max: number,
  effect: string,
  context: Record<string, any> = {},
) {
  const choice: Choice = {
    id: `${g.id}:${g.version}:${g.randomLog.length}:${g.log.length}:${g.queue.length}:${effect}`,
    player: s,
    title,
    options,
    min,
    max: Math.min(max, options.length),
    effect,
    context,
  };
  assert(choice.max >= min, "没有可选择的目标");
  g.queue.push(choice);
}
function askMons(
  g: Game,
  s: Seat,
  title: string,
  targets: Pokemon[],
  effect: string,
  context: Record<string, any> = {},
  optional = false,
) {
  const options = targets.map((m) => {
    const option = optMon(m);
    const owner = g.players.find((p) => board(p).some((b) => b.uid === m.uid))!;
    const position =
      owner.active?.uid === m.uid
        ? "战斗场"
        : `备战 ${owner.bench.findIndex((b) => b.uid === m.uid) + 1}`;
    option.label += ` · ${position} · HP ${maxHp(m, g) - m.damage} · 附能 ${m.energy.length}`;
    return option;
  });
  ask(g, s, title, options, optional ? 0 : 1, 1, effect, context);
}
function reveal(g: Game, cards: Card[]) {
  if (cards.length) log(g, "展示：" + cards.map((c) => def(c).name).join("、"));
}
function switchMon(p: Player, id: string) {
  const i = p.bench.findIndex((p) => p.uid === id);
  assert(i >= 0, "请选择备战宝可梦");
  const incoming = p.bench.splice(i, 1)[0];
  if (p.active) {
    p.active.conditions = [];
    delete p.active.blockedTurn;
    delete p.active.paralyzedOn;
    delete p.active.protectedTurn;
    delete p.active.blockedAttack;
    delete p.active.trappedTurn;
    delete (p.active as BattlePokemon).opalTurn;
    p.bench.push(p.active);
  }
  p.active = incoming;
}
type BattlePokemon = Pokemon & { opalTurn?: number; festivalIndex?: number };
const festivalInPlay = (g: Game) => g.stadium?.card.def === "ai-CSV8C-201";
const hasFestivalLead = (g: Game, m: Pokemon) =>
  ["ai-CSV8C-024", "ai-CSV8C-050", "ai-CSVNC-015"].includes(top(m).id) &&
  abilityEnabled(g, m);
function sphericalShield(g: Game, target: Pokemon) {
  const defending = g.players[other(g.turn)];
  return defending.bench.includes(target) && board(defending).some((m) =>
    top(m).id === "ai-CSV7C-031" && abilityEnabled(g, m),
  );
}
const festivalImmunity = (g: Game, m: Pokemon) =>
  festivalInPlay(g) && m.energy.length > 0;
const isEx = (d: ReturnType<typeof def>) =>
  d.kind === "pokemon" && d.name.endsWith("ex");
function attackEffectAllowed(g: Game, target: Pokemon) {
  if (target.protectedTurn === g.turnNo || sphericalShield(g, target)) return false;
  const defending = mons(g, other(g.turn));
  return !(defending.includes(target) && top(target).stage === 0 &&
    rocketPokemon(target) && defending.some((m) =>
      top(m).id === "ai-CSV10C-052" && abilityEnabled(g, m)));
}
function discardInvalidRocketEnergy(g: Game) {
  for (const p of g.players) {
    for (const m of board(p)) {
      if (rocketPokemon(m)) continue;
      for (const c of m.energy.filter((e) => rocketEnergy(e.def))) {
        p.discard.push(remove(m.energy, c.uid));
        log(g, `${top(m).name} 身上的火箭队能量被放入弃牌区`);
      }
    }
  }
}
function enforceConditions(g: Game) {
  for (const player of g.players)
    for (const m of board(player)) {
      if (festivalImmunity(g, m)) {
        m.conditions = [];
        delete m.paralyzedOn;
        continue;
      }
      if (
        top(m).id === "ai-CSV9.5C-141" &&
        abilityEnabled(g, m) &&
        m.conditions.includes("sleep")
      )
        m.conditions = m.conditions.filter(
          (condition) => condition !== "sleep",
        );
    }
}
function attachHandEnergy(p: Player, target: Pokemon, id: string) {
  const c = remove(p.hand, id);
  assert(!rocketEnergy(c.def) || rocketPokemon(target), "火箭队能量只能附着于火箭队的宝可梦");
  target.energy.push(c);
  if (c.def === "ai-CSV4C-129" && p.bench.includes(target))
    switchMon(p, target.uid);
}
function discardStadium(g: Game) {
  if (!g.stadium) return;
  const { owner, card } = g.stadium;
  if (ruleId(card.def) === "m2a-031") g.benchOverflowFirst = owner;
  g.players[owner].discard.push(card);
  delete g.stadium;
  delete g.stadiumUsed;
}
function damage(
  g: Game,
  attacker: Pokemon,
  target: Pokemon,
  n: number,
  bench = false,
  ignoreWeakness = false,
  ignoreResistance = false,
) {
  if (n <= 0) return;
  if ((bench && top(target).tera) || sphericalShield(g, target)) return;
  const defending = g.players[other(g.turn)];
  // 花之纱幔只防止招式伤害，放置伤害指示物等效果仍照常结算。
  if (defending.bench.includes(target) && top(target).prizes === 1 &&
      !top(target).tera && board(defending).some((m) =>
        top(m).id === "ai-CSV10C-007" && abilityEnabled(g, m)))
    return;
  if (target.protectedTurn === g.turnNo) return;
  if (
    (target as BattlePokemon).opalTurn === g.turnNo &&
    top(attacker).stage === 0 &&
    top(attacker).type !== "11"
  )
    return;
  if (
    !bench &&
    g.players[other(g.turn)].active === target &&
    isEx(top(target)) &&
    g.players[g.turn].sharedAbilities?.karate === g.turnNo
  )
    n += 40;
  if (!bench && g.players[other(g.turn)].active === target && isEx(top(target)) &&
      toolsEnabled(g) && attacker.tools?.some((c) => c.def === "ai-CSV7C-189"))
    n += 50;
  if (!bench && g.players[other(g.turn)].active === target) {
    const defender = top(target);
    const attacking = g.players[g.turn];
    if (top(attacker).type === "2" && (top(attacker).stage ?? 0) > 0)
      n += 10 * board(attacking).filter((m) =>
        top(m).id === "ai-CSV9C-023" && abilityEnabled(g, m),
      ).length;
    if (g.players[g.turn].sharedAbilities?.kieran === g.turnNo &&
        (isEx(defender) || /V(?:MAX|STAR|[-－]UNION)?$/.test(defender.name)))
      n += 30;
    if (toolsEnabled(g)) {
      if (attacker.tools?.some((c) => c.def === "ai-CSVH1C-050")) n += 10;
      if (attacking.prizes.length > defending.prizes.length &&
          attacker.tools?.some((c) => c.def === "ai-CSV1C-117"))
        n += 30;
      if (attacker.tools?.some((c) => c.def === "ai-CSV10.6C-082") &&
          top(attacker).prizes === 1 && !top(attacker).tera && isEx(defender))
        n += 30;
    }
  }
  if (!bench && top(attacker).name.startsWith("竹兰的")) {
    const owner = g.players.find((p) =>
      board(p).some((m) => m.uid === attacker.uid),
    );
    n +=
      (owner
        ? board(owner).filter(
            (m) => top(m).name === "竹兰的罗丝雷朵" && abilityEnabled(g, m),
          ).length
        : 0) * 30;
  }
  if (!bench) {
    const weakness = top(target).type === "10" &&
      mons(g, g.turn).some((m) => top(m).id === "ai-CSV10C-082" && abilityEnabled(g, m))
      ? "5" : top(target).weakness;
    if (!ignoreWeakness && weakness === top(attacker).type) n *= 2;
    if (!ignoreResistance && top(target).resistance === top(attacker).type)
      n = Math.max(0, n - 30);
  }
  const owner = g.players.find((p) =>
    board(p).some((m) => m.uid === target.uid),
  );
  if (owner?.active && top(owner.active).id === "004") n = Math.max(0, n - 20);
  target.damage += n;
  if (n > 0) target.attackDamageTurn = g.turnNo;
  log(g, `${top(target).name} 受到 ${n} 伤害`);
}
const psychic = (p: Pokemon) =>
  energyUnits(p).filter((u) => u.includes("5")).length;

export function createGame(
  id: string,
  names: [string, string],
  decks: [DeckId, DeckId],
  seed: number,
  suddenDeath = false,
  customDecks: [CustomDeck | undefined, CustomDeck | undefined] = [
    undefined,
    undefined,
  ],
): Game {
  const players = names.map((name, s): Player => ({
    name,
    deckId: decks[s],
    customDeck: customDecks[s] ? validateCustomDeck(customDecks[s]) : undefined,
    deck: (customDecks[s]
      ? validateCustomDeck(customDecks[s]).cards
      : DECKS[decks[s]].cards
    ).flatMap(([id, count]) =>
      Array.from({ length: count }, (_, i) => ({
        uid: `${s}-${id}-${i}`,
        def: id,
      })),
    ),
    hand: [],
    discard: [],
    prizes: [],
    active: null,
    bench: [],
    setupDone: false,
    mulligans: 0,
    turns: 0,
    attached: false,
    supporter: false,
    retreated: false,
  })) as [Player, Player];
  const g: Game = {
    id,
    version: 0,
    phase: "first",
    players,
    turn: 0,
    first: 0,
    chooser: 0,
    turnNo: 0,
    pending: null,
    queue: [],
    after: "none",
    log: [],
    randomLog: [],
    winner: null,
    reason: null,
    prizeClaims: [0, 0],
    suddenDeath,
    seed,
  };
  g.chooser = rand(g, "first-player") < 0.5 ? 0 : 1;
  for (const p of players) {
    let tries = 0;
    do {
      p.deck.push(...p.hand.splice(0));
      shuffle(g, p.deck);
      draw(p, 7);
      if (p.hand.some((c) => def(c).kind === "pokemon" && def(c).stage === 0))
        break;
      log(
        g,
        `${p.name} 起手无基础宝可梦，展示：${p.hand.map((c) => def(c).name).join("、")}`,
      );
      p.mulligans++;
      assert(++tries < 1000, "起手随机异常");
    } while (true);
    if (p.mulligans) log(g, `${p.name} 起手重抽 ${p.mulligans} 次`);
  }
  log(g, `${players[g.chooser].name} 获得先后攻选择权`);
  return g;
}

function beginTurn(g: Game) {
  const p = g.players[g.turn];
  g.turnNo++;
  p.turns++;
  for (const m of mons(g, g.turn))
    if (m.blockedTurn !== undefined && m.blockedTurn < p.turns)
      delete m.blockedTurn;
  p.attached = false;
  p.supporter = false;
  p.retreated = false;
  if (!p.deck.length) {
    finish(g, other(g.turn), `${p.name} 回合开始时无牌可抽`);
    return;
  }
  draw(p, 1);
  log(g, `第 ${g.turnNo} 回合 · ${p.name}`);
}
function startAfterSetup(g: Game) {
  g.phase = "playing";
  g.turn = g.first;
  for (const s of [0, 1] as Seat[]) {
    const p = g.players[s];
    p.prizes = p.deck.splice(0, g.suddenDeath ? 1 : 6);
    const bonus = Math.max(0, g.players[other(s)].mulligans - p.mulligans);
    if (bonus)
      ask(
        g,
        s,
        "选择因对手起手重抽而额外抽取的张数",
        Array.from({ length: Math.min(bonus, p.deck.length) + 1 }, (_, i) => ({
          id: String(i),
          label: `抽 ${i} 张`,
        })),
        1,
        1,
        "mulligan",
      );
  }
  g.after = "startTurn";
}

function learningDevice(
  g: Game,
  s: Seat,
  targets: string[],
  energies: string[],
) {
  const p = g.players[s];
  const available = p.discard.filter((c) => energies.includes(c.uid));
  const remaining = targets.filter((id) =>
    mons(g, s).some((m) => m.uid === id),
  );
  if (!available.length || !remaining.length) return;
  ask(
    g,
    s,
    `学习装置：是否给 ${top(mon(g, s, remaining[0])).name} 转附1张基本能量？`,
    available.map(optCard),
    0,
    1,
    "learningDevice",
    { target: remaining[0], targets: remaining.slice(1), energies },
  );
}
function checkKnockouts(g: Game, attackDamage = false) {
  const attacking = g.players[g.turn];
  const briar =
    attackDamage &&
    attacking.sharedAbilities?.briar === g.turnNo &&
    !!attacking.active &&
    !!top(attacking.active).tera;
  const knocked: [Pokemon[], Pokemon[]] = [[], []];
  for (const s of [0, 1] as Seat[])
    knocked[s] = mons(g, s).filter((m) => m.damage >= maxHp(m, g));
  for (const s of [0, 1] as Seat[]) {
    const p = g.players[s];
    for (const m of knocked[s]) {
      const wasActive = p.active?.uid === m.uid;
      const byAttack =
        attackDamage && s !== g.turn && m.attackDamageTurn === g.turnNo;
      p.lastKnockoutTurn = g.turnNo;
      if (s !== g.turn && g.after !== "startTurn" && rocketPokemon(m))
        (p.sharedAbilities ??= {}).rocketKnockout = g.turnNo;
      if (byAttack) p.lastAttackKnockoutTurn = g.turnNo;
      p.discard.push(...m.cards, ...m.energy, ...(m.tools ?? []));
      if (p.active?.uid === m.uid) p.active = null;
      else p.bench = p.bench.filter((b) => b.uid !== m.uid);
      g.prizeClaims[other(s)] +=
        top(m).prizes! + Number(briar && byAttack && wasActive);
      log(g, `${p.name} 的 ${top(m).name} 昏厥`);
      if (byAttack && wasActive)
        learningDevice(
          g,
          s,
          p.bench
            .filter(
              (b) =>
                !knocked[s].includes(b) &&
                toolsEnabled(g) &&
                b.tools?.some((c) =>
                  ["046", "m2b-019"].includes(ruleId(c.def)),
                ),
            )
            .map((b) => b.uid),
          m.energy
            .filter((c) => energy(c) && !def(c).special)
            .map((c) => c.uid),
        );
    }
  }
  if (knocked.some((k) => k.length)) {
    for (const s of [g.turn, other(g.turn)] as Seat[]) {
      const count = Math.min(g.prizeClaims[s], g.players[s].prizes.length);
      g.prizeClaims[s] = 0;
      if (count)
        ask(
          g,
          s,
          `领取 ${count} 张奖赏卡`,
          g.players[s].prizes.map((_, i) => ({
            id: String(i),
            label: `奖赏卡 ${i + 1}`,
          })),
          count,
          count,
          "prizes",
        );
    }
  }
}
function decideVictory(g: Game) {
  const counts = ([0, 1] as Seat[]).map(
    (s) =>
      (g.players[s].prizes.length === 0 ? 1 : 0) +
      (mons(g, other(s)).length === 0 ? 1 : 0),
  );
  if (!counts[0] && !counts[1]) return false;
  if (counts[0] !== counts[1]) {
    const s: Seat = counts[0] > counts[1] ? 0 : 1;
    finish(
      g,
      s,
      `${g.players[s].name} 获胜（${g.players[s].prizes.length === 0 ? "领取全部奖赏卡" : "对手场上没有宝可梦"}）`,
    );
  } else {
    const oldLog = g.log,
      version = g.version,
      oldRandom = g.randomLog;
    const next = createGame(
      g.id,
      [g.players[0].name, g.players[1].name],
      [g.players[0].deckId, g.players[1].deckId],
      g.seed,
      true,
      [g.players[0].customDeck, g.players[1].customDeck],
    );
    delete g.stadium;
    delete g.stadiumPlayedTurn;
    delete g.stadiumUsed;
    delete g.benchOverflowFirst;
    Object.assign(g, next, {
      version,
      log: [
        ...oldLog,
        "同时满足相同数量胜利条件，开始 1 张奖赏卡的骤死赛",
        ...next.log,
      ],
      randomLog: [...oldRandom, ...next.randomLog],
    });
  }
  return true;
}
function endTurn(g: Game) {
  for (const m of mons(g, g.turn)) {
    if (!toolsEnabled(g)) continue;
    const tools = m.tools ?? [];
    const expired = tools.filter((c) =>
      ["m2b-022", "m2c-023"].includes(ruleId(c.def)),
    );
    g.players[g.turn].discard.push(...expired);
    for (const c of expired)
      log(
        g,
        `回合结束：${top(m).name} 身上的 ${def(c).name} 按卡牌效果放入弃牌区`,
      );
    m.tools = tools.filter(
      (c) => !["m2b-022", "m2c-023"].includes(ruleId(c.def)),
    );
  }
  // Pokémon Checkup happens for both players before the next player's turn.
  for (const s of [0, 1] as Seat[]) {
    const m = g.players[s].active;
    if (!m) continue;
    if (m.conditions.includes("poison")) m.damage += 10;
    if (m.conditions.includes("burn")) {
      m.damage += 20;
      if (coin(g)) m.conditions = m.conditions.filter((c) => c !== "burn");
    }
    if (m.conditions.includes("sleep") && coin(g))
      m.conditions = m.conditions.filter((c) => c !== "sleep");
    if (
      s === g.turn &&
      m.conditions.includes("paralyzed") &&
      m.paralyzedOn !== g.turnNo
    )
      m.conditions = m.conditions.filter((c) => c !== "paralyzed");
  }
  g.after = "startTurn";
  g.turn = other(g.turn);
  checkKnockouts(g);
}
function settle(g: Game) {
  for (let guard = 0; guard < 30; guard++) {
    discardInvalidRocketEnergy(g);
    enforceConditions(g);
    if (g.phase === "finished" || g.pending) return;
    if (g.queue.length) {
      g.pending = g.queue.shift()!;
      return;
    }
    if (g.phase !== "playing") return;
    const overflowFirst = g.benchOverflowFirst ?? g.stadium?.owner ?? g.turn;
    const overflowSeat = ([overflowFirst, other(overflowFirst)] as Seat[]).find(
      (s) => g.players[s].bench.length > benchLimit(g, g.players[s]),
    );
    if (overflowSeat !== undefined) {
      const p = g.players[overflowSeat],
        count = p.bench.length - benchLimit(g, p);
      ask(
        g,
        overflowSeat,
        `备战区上限恢复为5只：弃掉${count}只备战宝可梦`,
        p.bench.map(optMon),
        count,
        count,
        "benchOverflow",
      );
      continue;
    }
    delete g.benchOverflowFirst;
    if (decideVictory(g)) return;
    for (const s of [g.turn, other(g.turn)] as Seat[]) {
      const p = g.players[s];
      if (!p.active && p.bench.length) {
        askMons(g, s, "选择新的战斗宝可梦", p.bench, "promote");
        break;
      }
    }
    if (g.queue.length) continue;
    if (g.after === "endTurn") {
      // Finish attack choices, knockouts, prizes and promotion before offering a second attack.
      const lead = g.players[g.turn].active as BattlePokemon | null;
      if (lead && lead.festivalIndex !== undefined) {
        const index = lead.festivalIndex;
        delete lead.festivalIndex;
        const move = top(lead).attacks?.[index];
        if (move && festivalInPlay(g) && hasFestivalLead(g, lead) &&
            canPayAttack(g, lead, index, move.cost)) {
          ask(g, g.turn, "祭典乐舞：选择第2次招式，或跳过",
            [{ id: String(index), label: move.name }], 0, 1, "festivalAttack",
            { source: lead.uid });
          continue;
        }
      }
      g.after = "none";
      endTurn(g);
      continue;
    }
    if (g.after === "startTurn") {
      g.after = "none";
      beginTurn(g);
    }
    return;
  }
  throw Error("结算步骤异常");
}

function search(
  g: Game,
  s: Seat,
  title: string,
  predicate: (c: Card) => boolean,
  max: number,
  effect = "searchHand",
  context: Record<string, any> = {},
) {
  ask(
    g,
    s,
    title,
    g.players[s].deck.filter(predicate).map(optCard),
    0,
    max,
    effect,
    context,
  );
}
const basic = (c: Card) => def(c).kind === "pokemon" && def(c).stage === 0;
const energy = (c: Card) => def(c).kind === "energy";
const basicEnergy = (c: Card) => energy(c) && !def(c).special;
const ethanAdventure = (c: Card) =>
  !!def(c).supporter && def(c).name === "阿响的冒险";
function recover(
  g: Game,
  s: Seat,
  title: string,
  predicate: (c: Card) => boolean,
  max: number,
  effect = "recoverHand",
) {
  ask(
    g,
    s,
    title,
    g.players[s].discard.filter(predicate).map(optCard),
    0,
    max,
    effect,
  );
}
function requireSome(ok: boolean) {
  assert(ok, "这张卡牌当前没有可产生效果的目标");
}
function leaveBoard(
  g: Game,
  s: Seat,
  m: Pokemon,
  destination: "deck" | "discard",
) {
  const p = g.players[s];
  p[destination].push(...m.cards, ...m.energy, ...(m.tools ?? []));
  if (p.active?.uid === m.uid) p.active = null;
  else p.bench = p.bench.filter((b) => b.uid !== m.uid);
}
function masterTrainer(g: Game, s: Seat, card: Card) {
  const p = g.players[s],
    o = g.players[other(s)],
    d = def(card);
  if (d.tool) {
    requireSome(mons(g, s).some((m) => !m.tools?.length));
  } else if (d.stadium) {
    assert(g.stadiumPlayedTurn !== g.turnNo, "每回合只能使用1张竞技场");
    assert(
      !g.stadium || def(g.stadium.card).name !== d.name,
      "不能使用与场上同名的竞技场",
    );
  } else
    switch (d.name) {
      case "秘密箱":
        requireSome(p.hand.length >= 4 && p.deck.length > 0);
        break;
      case "不公印章":
        assert(
          p.lastKnockoutTurn === g.turnNo - 1,
          "上一个对手回合没有己方宝可梦昏厥",
        );
        break;
      case "火箭队的拉姆达":
        requireSome(p.deck.length > 0);
        break;
      case "大地容器":
        requireSome(p.hand.length >= 2 && p.deck.length > 0);
        break;
      case "超级能量回收":
        requireSome(p.hand.length >= 3 && p.discard.some(basicEnergy));
        break;
      case "夜间担架":
        requireSome(
          p.discard.some((c) => basicEnergy(c) || def(c).kind === "pokemon"),
        );
        break;
      case "反击捕捉器":
        assert(p.prizes.length > o.prizes.length, "剩余奖赏卡必须多于对手");
        requireSome(o.bench.length > 0);
        break;
      case "顶尖捕捉器":
        requireSome(o.bench.length > 0 && p.bench.length > 0);
        break;
      case "友好宝芬":
        requireSome(p.deck.length > 0 && p.bench.length < benchLimit(g, p));
        break;
      case "奇树":
        break;
      case "赤松":
      case "派帕":
      case "暗码迷的解读":
        requireSome(p.deck.length > 0);
        break;
      case "奥琳博士的气魄":
        requireSome(
          mons(g, s).some((m) => top(m).ancient) && p.discard.some(basicEnergy),
        );
        break;
      default:
        throw Error("大师卡牌处理器未实现：" + d.name);
    }
  const played = remove(p.hand, card.uid);
  p.discard.push(played);
  if (d.supporter) p.supporter = true;
  log(g, `${p.name} 使用 ${d.name}`);
  if (d.tool) {
    askMons(
      g,
      s,
      "选择附加" + d.name + "的宝可梦",
      mons(g, s).filter((m) => !m.tools?.length),
      "attachTool",
      { card: played },
    );
    return;
  }
  if (d.stadium) {
    remove(p.discard, played.uid);
    discardStadium(g);
    g.stadium = { card: played, owner: s };
    g.stadiumPlayedTurn = g.turnNo;
    checkKnockouts(g);
    return;
  }
  switch (d.name) {
    case "秘密箱":
      ask(
        g,
        s,
        "秘密箱：弃掉3张手牌",
        p.hand.map(optCard),
        3,
        3,
        "secretBoxCost",
      );
      break;
    case "不公印章":
      for (const player of g.players) {
        player.deck.push(...player.hand.splice(0));
        shuffle(g, player.deck);
        draw(player, player === p ? 5 : 2);
      }
      break;
    case "火箭队的拉姆达":
      search(
        g,
        s,
        "火箭队的拉姆达：选择1张训练家",
        (c) => def(c).kind === "trainer",
        1,
      );
      break;
    case "大地容器":
    case "超级能量回收":
      ask(
        g,
        s,
        `${d.name}：弃掉${d.name === "大地容器" ? 1 : 2}张手牌`,
        p.hand.map(optCard),
        d.name === "大地容器" ? 1 : 2,
        d.name === "大地容器" ? 1 : 2,
        "masterCost",
        {
          vessel: d.name === "大地容器",
          eligible: p.discard.filter(basicEnergy).map((c) => c.uid),
        },
      );
      break;
    case "夜间担架":
      recover(
        g,
        s,
        "夜间担架：选择1张宝可梦或基本能量",
        (c) => basicEnergy(c) || def(c).kind === "pokemon",
        1,
      );
      break;
    case "反击捕捉器":
      askMons(g, s, "反击捕捉器：选择对手换入的宝可梦", o.bench, "catcher");
      break;
    case "顶尖捕捉器":
      askMons(
        g,
        s,
        "顶尖捕捉器：选择对手换入的宝可梦",
        o.bench,
        "primeOpponent",
      );
      break;
    case "友好宝芬":
      search(
        g,
        s,
        "友好宝芬：选择最多2只HP不超过70的基础宝可梦",
        (c) => basic(c) && def(c).hp! <= 70,
        Math.min(2, benchLimit(g, p) - p.bench.length),
        "searchBench",
      );
      break;
    case "奇树":
      for (const player of g.players) {
        const hand = player.hand.splice(0);
        shuffle(g, hand);
        player.deck.push(...hand);
        draw(player, player.prizes.length);
      }
      break;
    case "赤松":
      search(
        g,
        s,
        "赤松：选择最多2张不同属性的基本能量",
        basicEnergy,
        2,
        "crispin",
      );
      break;
    case "派帕":
      search(
        g,
        s,
        "派帕：选择1张物品",
        (c) =>
          def(c).kind === "trainer" &&
          !def(c).supporter &&
          !def(c).stadium &&
          !def(c).tool,
        1,
        "arvenItem",
      );
      break;
    case "暗码迷的解读":
      ask(
        g,
        s,
        "暗码迷的解读：选择2张卡牌放到牌库上方",
        p.deck.map(optCard),
        Math.min(2, p.deck.length),
        Math.min(2, p.deck.length),
        "cipherCards",
      );
      break;
    case "奥琳博士的气魄": {
      const targets = mons(g, s).filter((m) => top(m).ancient);
      if (targets.length && p.discard.some(basicEnergy))
        ask(
          g,
          s,
          "奥琳博士的气魄：选择最多2只古代宝可梦",
          targets.map(optMon),
          0,
          2,
          "sadaTargets",
        );
      break;
    }
  }
}
function masterAbility(g: Game, s: Seat, m: Pokemon) {
  const p = g.players[s],
    id = ruleId(top(m).id);
  assert(m.abilityTurn !== g.turnNo, "这只宝可梦本回合已使用特性");
  switch (id) {
    case "ai-CSV10C-029":
      requireSome(p.deck.length > 0);
      search(g, s, "旅途牵绊：选择1张阿响的冒险", ethanAdventure, 1);
      break;
    case "ai-CSV8C-021":
      assert(p.active && hasFestivalLead(g, p.active), "战斗宝可梦需要拥有祭典乐舞特性");
      requireSome(p.deck.length > 0);
      ask(g, s, "咚咚大鼓：选择任意1张卡牌加入手牌",
        p.deck.map(optCard), 1, 1, "quickSearch");
      break;
    case "ai-CSV10C-019":
      requireSome(p.discard.some(basicEnergy));
      ask(g, s, "充能：选择1张基本能量附着于自身",
        p.discard.filter(basicEnergy).map(optCard), 1, 1, "turboRecover", { source: m.uid });
      break;
    case "ai-CSV4C-101":
      assert(
        p.sharedAbilities?.quickSearch !== g.turnNo,
        "本回合已使用音速搜索",
      );
      requireSome(p.deck.length > 0);
      (p.sharedAbilities ??= {}).quickSearch = g.turnNo;
      ask(
        g,
        s,
        "音速搜索：选择1张卡牌加入手牌",
        p.deck.map(optCard),
        1,
        1,
        "quickSearch",
      );
      break;
    case "kx-CSV10C-112":
      requireSome(p.deck.length > 0);
      search(
        g,
        s,
        "王者呼声：选择1张竹兰的宝可梦",
        (c) => def(c).kind === "pokemon" && def(c).name.startsWith("竹兰的"),
        1,
      );
      break;
    case "kx-CSV8C-082":
    case "kx-CSV8C-083":
      askMons(
        g,
        s,
        "咒怨炸弹：选择对手的1只宝可梦",
        mons(g, other(s)),
        "cursedBomb",
        { source: m.uid, amount: id === "kx-CSV8C-083" ? 130 : 50 },
      );
      break;
    case "m2a-001":
      requireSome(p.hand.some((c) => basicEnergy(c) && def(c).type === "1"));
      ask(
        g,
        s,
        "碧草之舞：选择手牌中的基本草能量",
        p.hand
          .filter((c) => basicEnergy(c) && def(c).type === "1")
          .map(optCard),
        1,
        1,
        "ogerponEnergy",
        { source: m.uid },
      );
      break;
    case "m2a-006":
    case "m2b-004":
    case "m2c-006":
      assert(
        p.lastKnockoutTurn === g.turnNo - 1,
        "上一个对手回合没有己方宝可梦昏厥",
      );
      assert(p.sharedAbilities?.fez !== g.turnNo, "本回合已使用化危为吉");
      requireSome(p.deck.length > 0);
      (p.sharedAbilities ??= {}).fez = g.turnNo;
      draw(p, 3);
      break;
    case "m2a-012":
      assert(p.turns === 1, "风扇呼唤只能在自己的首个回合使用");
      assert(p.sharedAbilities?.fan !== g.turnNo, "本回合已使用风扇呼唤");
      requireSome(p.deck.length > 0);
      (p.sharedAbilities ??= {}).fan = g.turnNo;
      search(
        g,
        s,
        "风扇呼唤：选择最多3张HP不超过100的无色宝可梦",
        (c) =>
          def(c).kind === "pokemon" &&
          def(c).type === "11" &&
          def(c).hp! <= 100,
        3,
      );
      break;
    case "m2b-006":
      requireSome(p.deck.length > 0);
      ask(
        g,
        s,
        "侦察指令：查看上方2张，选择1张加入手牌",
        p.deck.slice(0, 2).map(optCard),
        1,
        1,
        "drakloak",
        { cards: p.deck.slice(0, 2).map((c) => c.uid) },
      );
      break;
    case "m2b-008":
      assert(p.active?.uid === m.uid, "揽客只能在战斗场使用");
      requireSome(p.deck.length > 0);
      ask(
        g,
        s,
        "揽客：查看上方6张，选择最多1张支援者",
        p.deck
          .slice(0, 6)
          .filter((c) => def(c).supporter)
          .map(optCard),
        0,
        1,
        "searchHand",
      );
      break;
    case "m2b-002":
      assert(
        energyUnits(m).some((u) => u.includes("7")),
        "亢奋脑力需要附着恶能量",
      );
      requireSome(mons(g, s).some((m) => m.damage > 0));
      askMons(
        g,
        s,
        "亢奋脑力：选择转出伤害指示物的宝可梦",
        mons(g, s).filter((m) => m.damage > 0),
        "munkSource",
      );
      break;
    case "m2c-003":
      requireSome(p.hand.length < 3 && p.deck.length > 0);
      draw(p, 3 - p.hand.length);
      break;
    case "m2c-007":
      requireSome(p.deck.length > 0);
      draw(p, p.active?.uid === m.uid ? 2 : 1);
      break;
    case "m2c-009":
      draw(p, 3);
      leaveBoard(g, s, m, "deck");
      shuffle(g, p.deck);
      break;
    default:
      throw Error("这只宝可梦没有可使用的特性");
  }
  m.abilityTurn = g.turnNo;
  log(g, `${p.name} 的 ${top(m).name} 使用 ${top(m).abilities![0].name}`);
}
function clearEvolution(g: Game, m: Pokemon) {
  m.evolved = g.turnNo;
  m.conditions = [];
  delete m.blockedTurn;
  delete m.blockedAttack;
  delete m.trappedTurn;
  delete m.paralyzedOn;
  delete m.protectedTurn;
  delete (m as BattlePokemon).opalTurn;
  delete m.abilityTurn;
}
function retreatEnergyCount(m: Pokemon, ids: string[]) {
  return m.energy.reduce(
    (n, c) =>
      n +
      (ids.includes(c.uid)
        ? (ruleId(c.def) === "m2b-033" && top(m).stage === 2) ||
          (rocketEnergy(c.def) && rocketPokemon(m))
          ? 2
          : 1
        : 0),
    0,
  );
}
function candyTargets(g: Game, s: Seat, card: Card) {
  if (def(card).stage !== 2 || g.players[s].turns <= 1) return [];
  const middle = Object.values(CARDS).filter(
    (d) => d.name === def(card).evolvesFrom,
  );
  return mons(g, s).filter(
    (m) =>
      top(m).stage === 0 &&
      m.entered < g.turnNo &&
      m.evolved < g.turnNo &&
      (middle.some((d) => d.evolvesFrom === top(m).name) ||
        (card.def === "ai-CSV4C-101" && top(m).name === "波波")),
  );
}
const TRAINER_ALIASES: Record<string, string> = {
  ...MASTER_TRAINER_ALIASES,
  "h6-031": "035",
  "30-028": "037",
  "30-030": "042",
  "30-032": "044",
  "30-033": "045",
  "30-036": "053",
  "30-037": "049",
};

function trainer(g: Game, s: Seat, card: Card) {
  const p = g.players[s],
    o = g.players[other(s)],
    d = def(card),
    id = TRAINER_ALIASES[ruleId(d.id)] ?? ruleId(d.id);
  if (!d.supporter && !d.tool && !d.stadium)
    assert(p.itemLockTurn !== g.turnNo, "受到痒痒花粉影响，本回合不能使用物品");
  if (d.supporter) {
    assert(!p.supporter, "每回合只能使用一张支援者");
    assert(d.id === "ai-CSV10C-213" || !(s === g.first && p.turns === 1), "先攻第一个回合不能使用支援者");
  }
  if (
    (d.id.startsWith("ai-") && (d.tool || d.stadium)) ||
    (ruleId(d.id).startsWith("m2") && !MASTER_TRAINER_ALIASES[ruleId(d.id)]) ||
    (d.id.startsWith("kx-") &&
      !TRAINER_ALIASES[ruleId(d.id)] &&
      !["036", "040", "042", "054", "30-031", "30-039", "30-040"].includes(id))
  ) {
    masterTrainer(g, s, card);
    return;
  }
  switch (id) {
    case "ai-CSV10C-192":
      requireSome(p.discard.some((c) => def(c).kind === "pokemon"));
      break;
    case "ai-CSV1C-111":
      requireSome(p.discard.some((c) => !!def(c).supporter));
      break;
    case "ai-CSV8C-198":
      break;
    case "ai-CSV10C-193":
      requireSome(p.prizes.length > 0);
      break;
    case "ai-CSV10C-208":
    case "ai-CSV10C-199":
    case "ai-CSV10C-213":
      requireSome(p.deck.length > 0);
      break;
    case "ai-CSV10C-209":
      requireSome(p.deck.length > 0 && p.hand.length - 1 < (board(p).every(rocketPokemon) ? 8 : 5));
      break;
    case "ai-CSV10C-210":
      assert(p.sharedAbilities?.rocketKnockout === g.turnNo - 1, "上一个对手回合没有己方火箭队的宝可梦昏厥");
      break;
    case "ai-CSV10C-211":
      requireSome(!!p.active && rocketPokemon(p.active) && p.bench.some(rocketPokemon));
      break;
    case "ai-CSV9C-178":
      assert(
        board(p).some((m) => top(m).tera),
        "玻璃喇叭需要己方场上有太晶宝可梦",
      );
      requireSome(
        p.bench.some((m) => top(m).type === "11") &&
          p.discard.some(basicEnergy),
      );
      break;
    case "ai-CSV9C-202":
      assert(o.prizes.length === 2, "白蕾雅需要对手恰好剩余2张奖赏卡");
      break;
    case "ai-CSVH4EC-044":
      break;
    case "ai-CSV10.6C-085":
    case "ai-CSV9C-198":
    case "038":
    case "30-031":
    case "30-035":
    case "30-038":
      requireSome(p.deck.length > 0);
      break;
    case "043":
      requireSome(p.hand.some((c) => candyTargets(g, s, c).length > 0));
      break;
    case "056":
      requireSome(
        p.deck.length > 0 || p.discard.some((c) => def(c).kind === "pokemon"),
      );
      break;
    case "30-034":
      requireSome(p.hand.length >= 2 && p.deck.length > 0);
      break;
    case "30-029":
      requireSome(mons(g, other(s)).some((m) => m.energy.length > 0));
      break;
    case "30-039":
      requireSome(o.bench.length > 0);
      break;
    case "051":
    case "30-040":
      break;
    case "039":
      requireSome(p.deck.length > 0);
      break;
    case "046":
      requireSome(mons(g, s).some((m) => !m.tools?.length));
      break;
    case "050":
      requireSome(!!o.active?.energy.length);
      break;
    case "057":
      assert(
        p.lastKnockoutTurn === g.turnNo - 1,
        "上一个对手回合没有己方宝可梦昏厥",
      );
      requireSome(
        p.deck.length > 0 ||
          p.discard.some((c) => energy(c) && def(c).type === "2"),
      );
      break;
    case "034":
      requireSome(p.discard.some(basicEnergy));
      break;
    case "035":
      requireSome(
        mons(g, s).length >= 2 &&
          mons(g, s).some((m) => m.energy.some(basicEnergy)),
      );
      break;
    case "036":
      requireSome(p.deck.length > 0);
      break;
    case "037":
      requireSome(mons(g, s).some((m) => m.damage > 0));
      break;
    case "040":
      requireSome(
        p.discard.some((c) => basicEnergy(c) || def(c).kind === "pokemon"),
      );
      break;
    case "041":
      requireSome(p.bench.length < benchLimit(g, p) && p.deck.length > 0);
      break;
    case "042":
      requireSome(p.hand.length >= 3 && p.deck.length > 0);
      break;
    case "044":
    case "048":
      requireSome(p.bench.length > 0);
      break;
    case "045":
      requireSome(o.bench.length > 0);
      break;
    case "047":
      requireSome(!!p.active && p.active.damage > 0);
      break;
    case "053":
    case "054":
      requireSome(p.deck.length > 0);
      break;
    case "055":
      requireSome(p.deck.length > 0 || p.discard.some(basicEnergy));
      break;
    case "058":
      requireSome(
        p.discard.some(
          (c) =>
            def(c).type === "5" && (energy(c) || def(c).kind === "pokemon"),
        ),
      );
      break;
    case "049":
    case "052":
      break;
    default:
      throw Error("卡牌处理器未实现");
  }
  const played = remove(p.hand, card.uid);
  p.discard.push(played);
  if (d.supporter) p.supporter = true;
  log(g, `${p.name} 使用 ${d.name}`);
  switch (id) {
    case "ai-CSV10C-208":
      search(g, s, "阿响的冒险：选择阿响的宝可梦和基本火能量合计最多3张",
        (c) => (def(c).kind === "pokemon" && def(c).name.startsWith("阿响的")) ||
          (basicEnergy(c) && def(c).type === "2"), 3);
      break;
    case "ai-CSV10C-193": {
      const count = p.prizes.length;
      const previous = p.prizes.splice(0);
      shuffle(g, previous);
      p.deck.push(...previous);
      p.prizes = p.deck.splice(0, count);
      log(g, `${p.name} 重新放置了${count}张奖赏卡`);
      break;
    }
    case "ai-CSV10C-192":
    case "ai-CSV1C-111": {
      const ash = id === "ai-CSV10C-192";
      const eligible = p.discard.filter((c) =>
        ash ? def(c).kind === "pokemon" : !!def(c).supporter,
      );
      ask(g, s, ash ? "圣灰：选择最多5张宝可梦放回牌库" : "朋友手册：选择最多2张支援者放回牌库",
        eligible.map(optCard), 1, ash ? 5 : 2, "recoverDeck");
      break;
    }
    case "ai-CSV8C-198":
      ask(g, s, "乌栗：选择1个效果", [
        ...(p.bench.length ? [{ id: "switch", label: "将自己的战斗宝可梦与备战宝可梦互换" }] : []),
        { id: "damage", label: "本回合对战斗场上的宝可梦ex或V的招式伤害+30" },
      ], 1, 1, "kieranMode");
      break;
    case "ai-CSV10C-199":
      search(g, s, "火箭队的接收器：选择1张火箭队的支援者",
        (c) => !!def(c).supporter && def(c).name.includes("火箭队"), 1);
      break;
    case "ai-CSV10C-213":
      search(g, s, "火箭队的兰斯：选择最多3张火箭队的基础宝可梦",
        (c) => basic(c) && def(c).name.startsWith("火箭队的"), 3);
      break;
    case "ai-CSV10C-209":
      draw(p, (board(p).every(rocketPokemon) ? 8 : 5) - p.hand.length);
      break;
    case "ai-CSV10C-210":
      for (const player of [p, o]) {
        player.deck.push(...player.hand.splice(0));
        shuffle(g, player.deck);
      }
      draw(p, 5);
      draw(o, 3);
      break;
    case "ai-CSV10C-211":
      askMons(g, s, "火箭队的坂木：选择己方换入的火箭队的宝可梦",
        p.bench.filter(rocketPokemon), "rocketSwitch");
      break;
    case "ai-CSV10.6C-085":
      search(
        g,
        s,
        "斗子：选择1张进化宝可梦",
        (c) => def(c).kind === "pokemon" && def(c).stage! > 0,
        1,
        "hildaPokemon",
      );
      break;
    case "ai-CSV9C-198":
      search(g, s, "席蓝：选择最多3张宝可梦ex", (c) => isEx(def(c)), 3);
      break;
    case "ai-CSV9C-178":
      ask(
        g,
        s,
        "玻璃喇叭：选择最多2只无属性备战宝可梦",
        p.bench.filter((m) => top(m).type === "11").map(optMon),
        0,
        Math.min(2, p.discard.filter(basicEnergy).length),
        "trumpetTargets",
      );
      break;
    case "ai-CSVH4EC-044":
      (p.sharedAbilities ??= {}).karate = g.turnNo;
      break;
    case "ai-CSV9C-202":
      (p.sharedAbilities ??= {}).briar = g.turnNo;
      break;
    case "038":
      ask(
        g,
        s,
        "超级球：查看上方7张，选择最多1张宝可梦",
        p.deck
          .slice(0, 7)
          .filter((c) => def(c).kind === "pokemon")
          .map(optCard),
        0,
        1,
        "searchHand",
      );
      break;
    case "043":
      ask(
        g,
        s,
        "神奇糖果：选择2阶进化宝可梦",
        p.hand.filter((c) => candyTargets(g, s, c).length).map(optCard),
        1,
        1,
        "candyCard",
      );
      break;
    case "056":
      recover(
        g,
        s,
        "米莫莎：选择最多5张宝可梦放回牌库，然后抽3张",
        (c) => def(c).kind === "pokemon",
        5,
        "miriam",
      );
      break;
    case "051":
    case "30-040": {
      const count =
        id === "051"
          ? o.prizes.length <= 3
            ? 8
            : 4
          : p.prizes.length === 6
            ? 8
            : 6;
      p.deck.push(...p.hand.splice(0));
      shuffle(g, p.deck);
      draw(p, count);
      break;
    }
    case "30-029":
      if (coin(g))
        ask(
          g,
          s,
          "粉碎之锤：选择对手场上的1个能量",
          mons(g, other(s)).flatMap((m) => m.energy.map(optCard)),
          1,
          1,
          "opponentDiscard",
        );
      break;
    case "30-031":
      search(
        g,
        s,
        "宝可平板：选择不拥有规则的宝可梦",
        (c) => def(c).kind === "pokemon" && def(c).prizes === 1,
        1,
      );
      break;
    case "30-034":
      ask(
        g,
        s,
        "艾莉丝的斗志：弃掉1张手牌",
        p.hand.map(optCard),
        1,
        1,
        "drawSixCost",
      );
      break;
    case "30-035":
      ask(
        g,
        s,
        "女服务生：查看上方6张，选择最多1张基本能量",
        p.deck.slice(0, 6).filter(basicEnergy).map(optCard),
        0,
        1,
        "deckEnergy",
        { same: false },
      );
      break;
    case "30-038":
      ask(
        g,
        s,
        "小刚的发掘：选择检索方式",
        [
          { id: "basic", label: "最多2张基础宝可梦" },
          { id: "evolution", label: "最多1张进化宝可梦" },
        ],
        1,
        1,
        "brockMode",
      );
      break;
    case "30-039":
      askMons(
        g,
        s,
        "老大的指令：选择对手换入战斗场的宝可梦",
        o.bench,
        "catcher",
      );
      break;
    case "039":
      ask(
        g,
        s,
        `推理套装：查看牌库上方${Math.min(3, p.deck.length)}张（${p.deck
          .slice(0, 3)
          .map((c) => def(c).name)
          .join("、")}），选择放回方式`,
        [
          { id: "top", label: "按指定顺序放回牌库上方" },
          { id: "bottom", label: "将这些卡牌重洗后放到牌库下方" },
        ],
        1,
        1,
        "deductionMode",
      );
      break;
    case "046":
      askMons(
        g,
        s,
        "选择附加学习装置的宝可梦",
        mons(g, s).filter((m) => !m.tools?.length),
        "attachTool",
        { card: played },
      );
      break;
    case "050":
      ask(
        g,
        s,
        "选择对手战斗宝可梦的1个能量放回其牌库上方",
        o.active!.energy.map(optCard),
        1,
        1,
        "grunts",
      );
      break;
    case "057": {
      const available = p.discard.filter(
        (c) => energy(c) && def(c).type === "2",
      );
      if (available.length)
        ask(
          g,
          s,
          "梅洛可：选择1张基本火能量",
          available.map(optCard),
          1,
          1,
          "melaEnergy",
        );
      else draw(p, Math.max(0, 6 - p.hand.length));
      break;
    }
    case "034":
      recover(g, s, "选择最多 2 张基本能量", basicEnergy, 2);
      break;
    case "035":
      askMons(
        g,
        s,
        "选择要转移的能量所在的宝可梦",
        mons(g, s).filter((m) => m.energy.some(basicEnergy)),
        "energySource",
      );
      break;
    case "036":
      search(g, s, "选择基本能量", basicEnergy, 1);
      break;
    case "037":
      askMons(
        g,
        s,
        "选择回复 30 HP 的宝可梦",
        mons(g, s).filter((m) => m.damage > 0),
        "heal",
        { amount: 30 },
      );
      break;
    case "040":
      recover(
        g,
        s,
        "选择最多 3 张宝可梦或基本能量放回牌库",
        (c) => basicEnergy(c) || def(c).kind === "pokemon",
        3,
        "recoverDeck",
      );
      break;
    case "041":
      search(g, s, "选择 1 张基础宝可梦放入备战区", basic, 1, "searchBench");
      break;
    case "042":
      ask(
        g,
        s,
        "弃掉 2 张手牌以支付高级球费用",
        p.hand.map(optCard),
        2,
        2,
        "ultraCost",
      );
      break;
    case "044":
      askMons(g, s, "选择换入战斗场的宝可梦", p.bench, "switch");
      break;
    case "045":
      if (coin(g))
        askMons(g, s, "选择对手换入战斗场的宝可梦", o.bench, "catcher");
      break;
    case "047":
      p.active!.damage = Math.max(0, p.active!.damage - 70);
      break;
    case "048":
      askMons(g, s, "选择换入的宝可梦，然后将手牌补至 5 张", p.bench, "surfer");
      break;
    case "049":
      for (const t of [p, o]) {
        t.deck.push(...t.hand.splice(0));
        shuffle(g, t.deck);
        draw(t, 4);
      }
      break;
    case "052":
      p.deck.push(...p.hand.splice(0));
      shuffle(g, p.deck);
      draw(p, 5);
      break;
    case "053":
      draw(p, 3);
      break;
    case "054":
      p.discard.push(...p.hand.splice(0));
      draw(p, 7);
      break;
    case "055":
      draw(p, 2);
      if (p.discard.some(basicEnergy))
        ask(
          g,
          s,
          "选择 1 张基本能量加入手牌",
          p.discard.filter(basicEnergy).map(optCard),
          1,
          1,
          "recoverHand",
        );
      break;
    case "058":
      recover(
        g,
        s,
        "选择最多 4 张超属性宝可梦或基本超能量",
        (c) => def(c).type === "5" && (energy(c) || def(c).kind === "pokemon"),
        4,
      );
      break;
  }
}

// Explicit attack handlers keyed by card number and attack index. Card text is display-only.
export const ATTACK_EFFECTS: Record<string, string[]> = {
  "ai-CSV10C-028": ["ember"],
  "ai-CSV10C-029": ["hit"],
  "ai-CSV10C-030": ["buddyBlast", "hit"],
  "ai-CSV9C-023": ["hit"],
  "ai-151C-017": ["hit"],
  "ai-CSV10C-007": ["hit"],
  "ai-CSV8C-024": ["friendCircle"],
  "ai-CSV7C-031": ["psychic30"],
  "ai-CSV8C-050": ["whirlpool"],
  "ai-CSV8C-155": ["searchPokemon", "hit"],
  "ai-CSV8C-021": ["hit"],
  "ai-CSV8C-020": ["hit", "hit"],
  "ai-CSVNC-015": ["draw2"],
  "ai-CSV7C-030": ["recoil10"],
  "ai-CSV10C-043": ["hit"],
  "ai-CSV10C-018": ["recoil10"],
  "ai-CSV10C-019": ["rocketRush"],
  "ai-CSV10C-052": ["darkFrost"],
  "ai-CSV10C-082": ["fullMoon"],
  "ai-CSV10C-085": ["erasureBall"],
  "ai-CSV10C-086": ["rocketMirror", "hit"],
  "ai-CSV10C-095": ["mimicGem"],
  "ai-CSV10C-136": ["hit", "rocketSnipe"],
  "ai-CSV8C-067": ["shadowBind", "torrentPump"],
  "ai-CSV9.5C-023": ["burningCharge", "block"],
  "ai-CSV9C-175": ["unifiedBeatdown", "crownOpal"],
  "ai-CSV9.5C-141": ["hit"],
  "ai-CSV4C-101": ["blusteryWind"],
  "ai-CSV9.5C-006": ["leafStorm", "mossAgate"],
  "ai-151C-016": ["call", "hit"],
  "ai-CSV9C-153": ["recoil10"],
  "ai-CSV9.5C-140": ["hit"],
  "ai-CSV8C-172": ["block"],
  "kx-CSV9.5C-004": ["itemLock"],
  "kx-CSV10C-111": ["noResistance"],
  "kx-CSV10C-112": ["hit"],
  "kx-CSV10C-113": ["cynthiaDraw", "discardAllEnergy"],
  "kx-CSV10C-004": ["hit"],
  "kx-CSV10C-005": ["hit"],
  "kx-CSV10C-138": ["cynthiaCurse"],
  "kx-CSV1C-079": ["hit"],
  "kx-CSV8C-081": ["duskullRecover", "hit"],
  "kx-CSV8C-082": ["hit"],
  "kx-CSV8C-083": ["shadowBind"],
  ...MASTER_ATTACK_EFFECTS,
  "001": ["teaRecover", "coinHit"],
  "002": ["counters", "teaDiscard"],
  "003": ["grassCharge", "hammer"],
  "026": ["dataPush"],
  "027": ["discard1"],
  "028": ["energyCount"],
  "030": ["fruit", "hit"],
  "031": ["call3", "hit"],
  "30-001": ["revenge30", "hit"],
  "30-002": ["protect", "hit"],
  "30-003": ["gift", "hit"],
  "30-004": ["coinHit"],
  "30-005": ["hit"],
  "30-006": ["call", "hit"],
  "30-007": ["draw1", "bullet"],
  "30-008": ["hit"],
  "30-009": ["hit"],
  "30-010": ["anyRecharge", "discard1"],
  "30-011": ["enemyEnergy"],
  "30-012": ["hit"],
  "30-013": ["paralyze"],
  "30-014": ["sun"],
  "30-015": ["heal30", "hit"],
  "30-016": ["benchHeal", "hit"],
  "30-017": ["moon"],
  "30-018": ["trap"],
  "30-019": ["hit"],
  "30-020": ["hit"],
  "30-021": ["hit", "hit"],
  "30-022": ["hit", "hit"],
  "30-023": ["tripleDiscard", "hit"],
  "30-024": ["rage", "hit"],
  "30-025": ["quick"],
  "30-026": ["quick"],
  "30-027": ["meteorSnipe"],
  "004": ["fireball"],
  "005": ["burn", "hit"],
  "006": ["eruption", "hit"],
  "007": ["protect", "hit"],
  "008": ["burn"],
  "009": ["fireRecharge", "vengeance"],
  "032": ["call", "fly"],
  "010": ["rage", "snipe"],
  "011": ["draw2", "hit"],
  "012": ["recharge", "photon"],
  "013": ["paralyze", "discard1"],
  "014": ["triple10"],
  "015": ["hit"],
  "016": ["wound", "paralyze"],
  "017": ["psychicBite"],
  "018": ["hit", "discard3"],
  "019": ["heal30", "block"],
  "020": ["call", "hit"],
  "021": ["hit"],
  "022": ["hit", "double70"],
  "023": ["hit", "meteor"],
  "024": ["hit", "strategy"],
  "025": ["cheer", "hit"],
  "029": ["slashes"],
  "033": ["hit", "recoil20"],
};
// Reprints keep their exact identity while sharing verified effect handlers.
for (const c of Object.values(CARDS))
  if (c.ruleId && c.kind === "pokemon")
    ATTACK_EFFECTS[c.id] = ATTACK_EFFECTS[c.ruleId];
export const TRAINER_EFFECTS = [
  "ai-CSV10C-208", "ai-CSV10C-193", "ai-CSV1C-117",
  "ai-CSV10.6C-082", "ai-CSV8C-201", "ai-CSV10C-192", "ai-CSV10.5C-082",
  "ai-CSV1C-111", "ai-CSV8C-198", "ai-CSVH1C-050",
  "ai-CSV10C-220", "ai-CSV7C-189", "ai-CSV10C-199", "ai-CSV10C-213",
  "ai-CSV1C-118", "ai-CSV6C-115", "ai-CSV10C-209", "ai-CSV10C-210", "ai-CSV10C-211",
  "h6-031",
  "ai-CSV10.6C-085",
  "ai-CSV8C-186",
  "ai-CSVH1C-043",
  "ai-CSV9C-178",
  "ai-CSVH4EC-044",
  "ai-CSV9C-202",
  "ai-CSV7C-201",
  "ai-CSV9C-207",
  "ai-CSVH1C-045",
  "ai-CSV9C-198",
  ...Object.values(CARDS)
    .filter((c) => c.id.startsWith("kx-") && c.kind === "trainer")
    .map((c) => c.id),
  ...Object.keys(MASTER_TRAINER_ALIASES),
  "m2a-017",
  "m2a-021",
  "m2a-023",
  "m2a-025",
  "m2a-026",
  "m2a-028",
  "m2a-031",
  "m2b-011",
  "m2b-012",
  "m2b-013",
  "m2b-018",
  "m2b-020",
  "m2b-022",
  "m2b-026",
  "m2b-029",
  "m2b-031",
  "m2c-012",
  "m2c-013",
  "m2c-014",
  "m2c-018",
  "m2c-021",
  "m2c-023",
  "m2c-024",
  "m2c-026",
  "m2c-028",
  "m2c-031",
  "038",
  "043",
  "051",
  "056",
  "30-028",
  "30-029",
  "30-030",
  "30-031",
  "30-032",
  "30-033",
  "30-034",
  "30-035",
  "30-036",
  "30-037",
  "30-038",
  "30-039",
  "30-040",
  "039",
  "046",
  "050",
  "057",
  "034",
  "035",
  "036",
  "037",
  "040",
  "041",
  "042",
  "044",
  "045",
  "047",
  "048",
  "049",
  "052",
  "053",
  "054",
  "055",
  "058",
];
function attack(
  g: Game,
  s: Seat,
  index: number,
  copied?: { ad: Attack; effect: string },
) {
  const p = g.players[s],
    a = p.active!,
    target = g.players[other(s)].active!;
  assert(Number.isInteger(index) && index >= 0, "招式无效");
  const ad = copied ? copied.ad : attacks(a, g)[index];
  assert(ad, "招式不存在");
  if (top(a).id === "ai-CSV10C-085" && abilityEnabled(g, a))
    assert(board(p).filter(rocketPokemon).length >= 4, "力量抑制者需要至少4只火箭队的宝可梦");
  assert(!(s === g.first && p.turns === 1), "先攻第一个回合不能使用招式");
  assert(a.blockedTurn !== p.turns, "这只宝可梦本回合不能使用招式");
  assert(
    !(a.blockedAttack?.turn === p.turns && a.blockedAttack.index === index),
    "这只宝可梦本回合不能使用这个招式",
  );
  assert(
    !a.conditions.includes("sleep") && !a.conditions.includes("paralyzed"),
    "睡眠或麻痹时不能使用招式",
  );
  if (!copied) assert(canPayAttack(g, a, index, ad.cost), "招式所需能量不足");
  const chosenEffect =
    copied?.effect ?? ATTACK_EFFECTS[ruleId(top(a).id)]?.[index];
  assert(
    !(chosenEffect === "unifiedBeatdown" && s !== g.first && p.turns === 1),
    "后攻首回合不能使用同盟打击",
  );
  if (chosenEffect === "mimicGem" && !copied)
    assert(top(target).tera, "谜拟宝石只能选择对手战斗场上的太晶宝可梦的招式");
  log(g, `${p.name} 的 ${top(a).name} 使用 ${ad.name}`);
  g.after = "endTurn";
  if (!copied && a.conditions.includes("confused") && !coin(g)) {
    a.damage += 30;
    checkKnockouts(g);
    return;
  }
  const effect = copied
    ? copied.effect
    : index === top(a).attacks?.length
      ? "tmEvolution"
      : ATTACK_EFFECTS[ruleId(top(a).id)]?.[index];
  let n = parseInt(ad.damage) || 0;
  switch (effect) {
    case "ember":
      damage(g, a, target, n);
      if (a.energy.length)
        ask(g, s, "火花：选择自身附着的1个能量放于弃牌区",
          a.energy.map(optCard), 1, 1, "attackDiscard",
          { source: a.uid, finishAttack: true });
      else checkKnockouts(g, true);
      return;
    case "buddyBlast":
      n += p.discard.filter(ethanAdventure).length * 60;
      break;
    case "friendCircle":
      n = p.bench.length * 20;
      break;
    case "psychic30":
      n += energyUnits(target).length * 30;
      break;
    case "whirlpool":
      damage(g, a, target, n);
      if (coin(g) && target.energy.length && attackEffectAllowed(g, target))
        ask(g, s, "潮旋：选择对手战斗宝可梦的1个能量放于弃牌区",
          target.energy.map(optCard), 1, 1, "opponentDiscard",
          { amount: 1, target: target.uid, whirlpool: true });
      else checkKnockouts(g, true);
      return;
    case "rocketRush":
      n = board(p).filter(rocketPokemon).length * 30;
      break;
    case "darkFrost":
      if (a.energy.some((c) => rocketEnergy(c.def))) n += 60;
      break;
    case "fullMoon":
      n += (p.bench.length + g.players[other(s)].bench.length) * 20;
      break;
    case "erasureBall": {
      const options = p.bench.flatMap((m, i) => m.energy.map((c) => ({
        ...optCard(c), pokemon: m.uid,
        label: `${def(c).name} · 备战 ${i + 1} ${top(m).name}`,
      })));
      if (options.length) {
        ask(g, s, "擦除球：弃掉最多2张备战宝可梦的能量卡", options,
          0, 2, "masterDamage", { source: a.uid, hand: false, amount: 60, base: 160 });
        return;
      }
      break;
    }
    case "rocketMirror": {
      const sources = p.bench.filter(rocketPokemon);
      if (sources.length) {
        askMons(g, s, "火箭镜面：选择转出全部伤害指示物的宝可梦", sources, "rocketMirror");
        return;
      }
      break;
    }
    case "rocketSnipe":
      if (g.players[other(s)].bench.length) {
        askMons(g, s, "暗算：选择对手的备战宝可梦", g.players[other(s)].bench,
          "rocketSnipe", { source: a.uid });
        return;
      }
      break;
    case "unifiedBeatdown":
      n = p.bench.length * 30;
      break;
    case "crownOpal":
      (a as BattlePokemon).opalTurn = g.turnNo + 1;
      break;
    case "leafStorm":
      n = mons(g, other(s)).reduce(
        (total, m) => total + energyUnits(m).length * 60,
        0,
      );
      break;
    case "mossAgate":
      for (const m of p.bench) m.damage = Math.max(0, m.damage - 100);
      break;
    case "recoil10":
      a.damage += 10;
      break;
    case "burningCharge":
      damage(g, a, target, n);
      search(
        g,
        s,
        "燃烧充能：选择最多2张基本能量",
        basicEnergy,
        2,
        "burningEnergy",
      );
      return;
    case "torrentPump":
      damage(g, a, target, n);
      if (energyUnits(a).length >= 3)
        ask(
          g,
          s,
          "激流水泵：选择3个能量放回牌库，或跳过",
          a.energy.map(optCard),
          0,
          3,
          "torrentEnergy",
          { source: a.uid },
        );
      else checkKnockouts(g, true);
      return;
    case "blusteryWind":
      damage(g, a, target, n);
      if (g.stadium)
        ask(
          g,
          s,
          "狂风呼啸：是否弃掉竞技场？",
          [optCard(g.stadium.card)],
          0,
          1,
          "windStadium",
        );
      else checkKnockouts(g, true);
      return;
    case "itemLock":
      g.players[other(s)].itemLockTurn = g.turnNo + 1;
      break;
    case "noResistance":
      break;
    case "cynthiaDraw":
      damage(g, a, target, n);
      if (p.hand.length < 6 && p.deck.length)
        ask(
          g,
          s,
          "螺旋俯冲：是否将手牌补至6张？",
          [{ id: "draw", label: "抽牌至6张" }],
          0,
          1,
          "cynthiaDraw",
        );
      else checkKnockouts(g, true);
      return;
    case "discardAllEnergy":
      p.discard.push(...a.energy.splice(0));
      break;
    case "cynthiaCurse":
      n = p.bench
        .filter((m) => top(m).name.startsWith("竹兰的"))
        .reduce((n, m) => n + m.damage, 0);
      break;
    case "duskullRecover":
      recover(
        g,
        s,
        "渡魂：选择最多3张夜巡灵放于备战区",
        (c) => def(c).name === "夜巡灵" && basic(c),
        Math.min(3, benchLimit(g, p) - p.bench.length),
        "duskullBench",
      );
      return;
    case "shadowBind":
      if (attackEffectAllowed(g, target)) target.trappedTurn = g.turnNo + 1;
      break;
    case "ogerpon":
      n = 30 + (energyUnits(a).length + energyUnits(target).length) * 30;
      break;
    case "rotomHit":
      if (!g.stadium) n = 0;
      break;
    case "confuseHit":
      if (attackEffectAllowed(g, target) && !festivalImmunity(g, target)) {
        target.conditions = target.conditions.filter(
          (c) => !["sleep", "paralyzed", "confused"].includes(c),
        );
        target.conditions.push("confused");
      }
      break;
    case "boltDraw":
      p.discard.push(...p.hand.splice(0));
      draw(p, 6);
      break;
    case "boltDamage":
    case "goldDamage":
      ask(
        g,
        s,
        effect === "boltDamage"
          ? "极雷轰：弃掉场上任意数量基本能量，每张70伤害"
          : "淘金潮：弃掉手牌中任意数量基本能量，每张50伤害",
        (effect === "boltDamage" ? mons(g, s).flatMap((m) => m.energy) : p.hand)
          .filter(basicEnergy)
          .map(optCard),
        0,
        60,
        "masterDamage",
        {
          source: a.uid,
          hand: effect === "goldDamage",
          amount: effect === "goldDamage" ? 50 : 70,
        },
      );
      return;
    case "fezSnipe":
      askMons(
        g,
        s,
        "残忍箭矢：选择受到100伤害的对手宝可梦",
        mons(g, other(s)),
        "extraDamage",
        { source: a.uid, amount: 100 },
      );
      return;
    case "phantom":
      damage(g, a, target, 200);
      if (g.players[other(s)].bench.length)
        askMons(
          g,
          s,
          "幻影潜袭：分配6个伤害指示物",
          g.players[other(s)].bench,
          "phantomCounters",
          { remaining: 6 },
        );
      else checkKnockouts(g, true);
      return;
    case "searchEnergy2":
      search(g, s, "选择最多2张基本能量", basicEnergy, 2);
      break;
    case "searchPokemon":
      search(g, s, "选择1张宝可梦", (c) => def(c).kind === "pokemon", 1);
      break;
    case "tmEvolution":
      askMons(
        g,
        s,
        "进化：选择最多2只备战宝可梦，或不进化",
        p.bench,
        "tmTarget",
        { used: [] },
        true,
      );
      return;
    case "mimicGem":
    case "copyAttack":
      if (!copied && (effect !== "mimicGem" || top(target).tera))
        ask(
          g,
          s,
          `${ad.name}：选择对手战斗宝可梦的招式`,
          attacks(target, g)
            .map((a, i) => ({ id: String(i), label: a.name }))
            .filter(
              (option) =>
                !(
                  s !== g.first &&
                  p.turns === 1 &&
                  ATTACK_EFFECTS[ruleId(top(target).id)]?.[
                    Number(option.id)
                  ] === "unifiedBeatdown"
                ),
            ),
          1,
          1,
          "copyAttack",
          {
            attacks: attacks(target, g),
            effects: [...ATTACK_EFFECTS[ruleId(top(target).id)], "tmEvolution"],
          },
        );
      return;
    case "sun":
      n = mons(g, s).length * 30;
      break;
    case "moon":
      n = 100 + (target.damage > 0 ? 140 : 0);
      break;
    case "enemyEnergy":
      n = 10 + energyUnits(target).length * 40;
      break;
    case "energyCount":
      n = energyUnits(a).length * 40;
      break;
    case "revenge30":
      n = 30 + (p.lastAttackKnockoutTurn === g.turnNo - 1 ? 90 : 0);
      break;
    case "quick":
      if (coin(g)) n += 20;
      break;
    case "coinHit":
      if (!coin(g)) n = 0;
      break;
    case "draw1":
      draw(p, 1);
      break;
    case "hammer":
      a.blockedAttack = { index, turn: p.turns + 1 };
      break;
    case "trap":
      if (coin(g) && attackEffectAllowed(g, target))
        target.trappedTurn = g.turnNo + 1;
      break;
    case "teaRecover":
      recover(
        g,
        s,
        "上茶：选择最多1张基本草能量加入手牌",
        (c) => energy(c) && def(c).type === "1",
        1,
      );
      break;
    case "grassCharge":
      search(
        g,
        s,
        "草之神乐：选择最多1张基本草能量附着于自身",
        (c) => energy(c) && def(c).type === "1",
        1,
        "deckEnergy",
        { target: a.uid },
      );
      break;
    case "gift":
      search(
        g,
        s,
        "能量馈赠：选择最多2张基本能量",
        basicEnergy,
        2,
        "deckEnergy",
      );
      break;
    case "anyRecharge":
      recover(
        g,
        s,
        "给予力量：选择最多2张基本能量附着于同1只宝可梦",
        basicEnergy,
        2,
        "fireRecharge",
      );
      break;
    case "teaDiscard":
      ask(
        g,
        s,
        "泼洒热茶：弃掉场上最多3张草能量，每张70伤害",
        mons(g, s).flatMap((m) =>
          m.energy.filter((c) => def(c).type === "1").map(optCard),
        ),
        0,
        3,
        "teaDamage",
        { source: a.uid },
      );
      return;
    case "counters":
      askMons(
        g,
        s,
        "咒术水滴：放置第1个伤害指示物（共4个）",
        mons(g, other(s)),
        "counters",
        { remaining: 4 },
      );
      return;
    case "fruit":
      if (p.hand.length)
        ask(
          g,
          s,
          "果实成熟：弃掉1张手牌，然后抽3张",
          p.hand.map(optCard),
          1,
          1,
          "fruitCost",
        );
      break;
    case "call3":
      if (p.bench.length < benchLimit(g, p))
        search(
          g,
          s,
          "选择最多3张基础宝可梦放入备战区",
          basic,
          Math.min(3, benchLimit(g, p) - p.bench.length),
          "searchBench",
        );
      break;
    case "benchHeal":
      if (p.bench.some((m) => m.damage))
        askMons(
          g,
          s,
          "安抚香氛：选择备战宝可梦回复80HP",
          p.bench.filter((m) => m.damage > 0),
          "heal",
          { amount: 80 },
        );
      break;
    case "dataPush":
      if (
        coin(g) &&
        attackEffectAllowed(g, target) &&
        target.energy.length &&
        g.players[other(s)].bench.length
      )
        ask(
          g,
          s,
          "数据排斥：选择对手战斗宝可梦的1个能量",
          target.energy.map(optCard),
          1,
          1,
          "dataEnergy",
        );
      break;
    case "bullet":
      if (g.players[other(s)].bench.length)
        askMons(
          g,
          s,
          "电气子弹：选择受到20伤害的备战宝可梦",
          g.players[other(s)].bench,
          "extraDamage",
          { source: a.uid, amount: 20 },
        );
      break;
    case "meteorSnipe":
      p.discard.push(...a.energy.splice(0));
      askMons(
        g,
        s,
        "流星射击：选择受到120伤害的宝可梦",
        mons(g, other(s)),
        "extraDamage",
        { source: a.uid, amount: 120 },
      );
      return;
    case "tripleDiscard": {
      const count = Math.min(
        energyUnits(target).length,
        Number(coin(g)) + Number(coin(g)) + Number(coin(g)),
      );
      const options = [...target.energy].sort(
        (a, b) =>
          retreatEnergyCount(target, [b.uid]) -
          retreatEnergyCount(target, [a.uid]),
      );
      let minimum = 0;
      while (
        minimum < options.length &&
        retreatEnergyCount(
          target,
          options.slice(0, minimum).map((c) => c.uid),
        ) < count
      )
        minimum++;
      if (count && attackEffectAllowed(g, target))
        ask(
          g,
          s,
          `三首撕咬：弃掉对手战斗宝可梦的${count}个能量`,
          options.map(optCard),
          minimum,
          Math.min(count, options.length),
          "opponentDiscard",
          { amount: count, target: target.uid },
        );
      break;
    }
    case "fireball":
      n = 60 + a.energy.filter((c) => def(c).type === "2").length * 20;
      break;
    case "burn":
      if (
        attackEffectAllowed(g, target) &&
        !festivalImmunity(g, target) &&
        !target.conditions.includes("burn")
      )
        target.conditions.push("burn");
      break;
    case "eruption": {
      const discarded = g.players.flatMap((p) => {
        const cards = p.deck.splice(0, 1);
        p.discard.push(...cards);
        return cards;
      });
      reveal(g, discarded);
      n = 50 + discarded.filter(energy).length * 100;
      break;
    }
    case "protect":
      if (coin(g)) a.protectedTurn = g.turnNo + 1;
      break;
    case "fly":
      if (coin(g)) a.protectedTurn = g.turnNo + 1;
      else n = 0;
      break;
    case "vengeance":
      n = 50 + (p.lastAttackKnockoutTurn === g.turnNo - 1 ? 90 : 0);
      break;
    case "fireRecharge":
      recover(
        g,
        s,
        "选择最多2张基本火能量附着于同1只宝可梦",
        (c) => energy(c) && def(c).type === "2",
        2,
        "fireRecharge",
      );
      break;
    case "photon":
      n = 10 + mons(g, s).reduce((n, m) => n + psychic(m), 0) * 30;
      break;
    case "psychicBite":
      n = 30 * psychic(a);
      break;
    case "wound":
      n = 30 + target.damage;
      break;
    case "rage":
      n = 20 + a.damage;
      break;
    case "triple10":
      n = Array.from({ length: 3 }, () => (coin(g) ? 10 : 0)).reduce<number>(
        (a, b) => a + b,
        0,
      );
      break;
    case "double70":
      n = (Number(coin(g)) + Number(coin(g))) * 70;
      break;
    case "slashes": {
      const heads = Number(coin(g)) + Number(coin(g)) + Number(coin(g));
      n = 10 + [0, 20, 50, 80][heads];
      break;
    }
    case "meteor":
      if (coin(g)) n = 280;
      else a.blockedTurn = p.turns + 1;
      break;
    case "paralyze":
      if (coin(g) && attackEffectAllowed(g, target) && !festivalImmunity(g, target)) {
        target.conditions = target.conditions.filter(
          (c) => c !== "sleep" && c !== "confused" && c !== "paralyzed",
        );
        target.conditions.push("paralyzed");
        target.paralyzedOn = g.turnNo;
      }
      break;
    case "heal30":
      a.damage = Math.max(0, a.damage - 30);
      break;
    case "block":
      a.blockedTurn = p.turns + 1;
      break;
    case "recoil20":
      a.damage += 20;
      break;
    case "draw2":
      draw(p, 2);
      break;
    case "recharge":
      recover(
        g,
        s,
        "选择最多 2 张基本超能量附着于己方宝可梦",
        (c) => energy(c) && def(c).type === "5",
        2,
        "recharge",
      );
      break;
    case "call":
      if (p.bench.length < benchLimit(g, p))
        search(
          g,
          s,
          "选择最多 2 张基础宝可梦放入备战区",
          basic,
          Math.min(2, benchLimit(g, p) - p.bench.length),
          "searchBench",
        );
      break;
    case "strategy":
      search(g, s, "选择最多 2 张任意卡牌加入手牌", () => true, 2, "strategy");
      break;
    case "cheer": {
      const attachable = p.hand.filter((c) => energy(c) &&
        (!rocketEnergy(c.def) || board(p).some(rocketPokemon)));
      if (attachable.length)
        ask(
          g,
          s,
          "选择手牌中的 1 张能量",
          attachable.map(optCard),
          1,
          1,
          "attachFromHand",
        );
      break;
    }
    case "snipe":
      askMons(
        g,
        s,
        "选择受到水之俯冲 60 伤害的对手宝可梦",
        mons(g, other(s)),
        "snipe",
        { attacker: a.uid },
      );
      break;
    case "discard1":
    case "discard3": {
      const count = effect === "discard1" ? 1 : 3;
      ask(
        g,
        s,
        `选择弃掉 ${count} 个能量`,
        a.energy.map(optCard),
        count,
        count,
        "attackDiscard",
        { source: a.uid },
      );
      break;
    }
    case "hit":
      break;
    default:
      throw Error("招式处理器未实现");
  }
  damage(
    g,
    a,
    target,
    n,
    false,
    effect === "cynthiaCurse",
    effect === "noResistance",
  );
  // The active defender's shield remains in play through the bench damage step.
  if (effect === "bullet" && g.queue.some((c) => c.effect === "extraDamage"))
    return;
  // Data Push must finish moving the energy before its damaged target is removed.
  if (effect === "dataPush" && g.queue.some((c) => c.effect === "dataEnergy"))
    return;
  checkKnockouts(g, true);
}

function resolveChoice(g: Game, c: Choice, ids: string[]) {
  const s = c.player,
    p = g.players[s],
    ctx = c.context;
  const picked = () => ids.map((id) => c.options.find((o) => o.id === id)!);
  switch (c.effect) {
    case "festivalAttack": {
      if (!ids.length) break;
      const lead = p.active;
      assert(s === g.turn && g.after === "endTurn" && lead && lead.uid === ctx.source &&
        festivalInPlay(g) && hasFestivalLead(g, lead), "无法继续使用祭典乐舞");
      const index = Number(ids[0]);
      assert(top(lead).attacks?.[index], "只能使用这只宝可梦拥有的招式");
      // Calling attack directly keeps the second attack from scheduling a third.
      attack(g, s, index);
      break;
    }
    case "kieranMode":
      if (ids[0] === "switch") {
        log(g, "乌栗：互换自己的战斗宝可梦与备战宝可梦");
        askMons(g, s, "乌栗：选择换入战斗场的宝可梦", p.bench, "switch");
      } else {
        (p.sharedAbilities ??= {}).kieran = g.turnNo;
        log(g, "乌栗：本回合对战斗场上的宝可梦ex或V的招式伤害+30");
      }
      break;
    case "rocketSwitch": {
      switchMon(p, ids[0]);
      const targets = g.players[other(s)].bench;
      if (targets.length) askMons(g, s, "火箭队的坂木：选择对手换入的宝可梦", targets, "catcher");
      break;
    }
    case "rocketMirror": {
      const source = mon(g, s, ids[0]), target = g.players[other(s)].active!;
      if (attackEffectAllowed(g, target)) {
        log(g, `火箭镜面转移${source.damage / 10}个伤害指示物`);
        target.damage += source.damage;
        source.damage = 0;
      }
      checkKnockouts(g);
      break;
    }
    case "rocketSnipe": {
      const target = mon(g, other(s), ids[0]);
      damage(g, mon(g, s, ctx.source), target, Math.floor(target.damage / 10) * 20, true);
      checkKnockouts(g, true);
      break;
    }
    case "quickSearch":
      p.hand.push(remove(p.deck, ids[0]));
      shuffle(g, p.deck);
      break;
    case "hildaPokemon": {
      const selected = ids.map((id) => remove(p.deck, id));
      reveal(g, selected);
      p.hand.push(...selected);
      search(g, s, "斗子：选择1张能量", energy, 1);
      break;
    }
    case "trumpetTargets":
      if (ids.length)
        ask(
          g,
          s,
          `玻璃喇叭：给${top(mon(g, s, ids[0])).name}附着1张基本能量`,
          p.discard.filter(basicEnergy).map(optCard),
          1,
          1,
          "trumpetEnergy",
          { targets: ids },
        );
      break;
    case "trumpetEnergy": {
      const [target, ...remaining] = ctx.targets as string[];
      mon(g, s, target).energy.push(remove(p.discard, ids[0]));
      if (remaining.length)
        ask(
          g,
          s,
          `玻璃喇叭：给${top(mon(g, s, remaining[0])).name}附着1张基本能量`,
          p.discard.filter(basicEnergy).map(optCard),
          1,
          1,
          "trumpetEnergy",
          { targets: remaining },
        );
      break;
    }
    case "burningEnergy":
      if (ids.length)
        askMons(
          g,
          s,
          "燃烧充能：选择同1只宝可梦附着所选能量",
          mons(g, s),
          "burningTarget",
          { cards: ids },
        );
      else {
        shuffle(g, p.deck);
        checkKnockouts(g, true);
      }
      break;
    case "burningTarget":
      mon(g, s, ids[0]).energy.push(
        ...(ctx.cards as string[]).map((id) => remove(p.deck, id)),
      );
      shuffle(g, p.deck);
      checkKnockouts(g, true);
      break;
    case "torrentEnergy": {
      const source = mon(g, s, ctx.source);
      if (ids.length) {
        assert(
          retreatEnergyCount(source, ids) >= 3 &&
            ids.every(
              (id) =>
                retreatEnergyCount(
                  source,
                  ids.filter((v) => v !== id),
                ) < 3,
            ),
          "必须选择3个能量或跳过",
        );
        p.deck.push(...ids.map((id) => remove(source.energy, id)));
        shuffle(g, p.deck);
        if (g.players[other(s)].bench.length) {
          askMons(
            g,
            s,
            "激流水泵：选择受到120伤害的备战宝可梦",
            g.players[other(s)].bench,
            "extraDamage",
            { source: source.uid, amount: 120 },
          );
          break;
        }
      }
      checkKnockouts(g, true);
      break;
    }
    case "windStadium":
      if (ids.length) discardStadium(g);
      checkKnockouts(g, true);
      break;
    case "jewelOffer":
      if (ids.length)
        search(
          g,
          s,
          "寻找宝石：选择最多2张训练家",
          (card) => def(card).kind === "trainer",
          2,
        );
      break;
    case "cynthiaDraw":
      if (ids.length) draw(p, Math.max(0, 6 - p.hand.length));
      checkKnockouts(g, true);
      break;
    case "duskullBench": {
      const cards = ids.map((id) => remove(p.discard, id));
      reveal(g, cards);
      p.bench.push(...cards.map((c) => place(p, c, g.turnNo)));
      break;
    }
    case "cursedBomb":
      assert(abilityEnabled(g, mon(g, s, ctx.source)), "湿气消除了咒怨炸弹");
      mon(g, other(s), ids[0]).damage += ctx.amount;
      mon(g, s, ctx.source).damage = maxHp(mon(g, s, ctx.source), g);
      checkKnockouts(g);
      break;
    case "hawluchaEntry":
      if (ids.length) {
        assert(
          ids.length === Math.min(2, g.players[other(s)].bench.length),
          "飞身入场需要选择2只不同的备战宝可梦（只有1只时选择1只）",
        );
        for (const id of ids) mon(g, other(s), id).damage += 10;
        checkKnockouts(g);
      }
      break;
    case "secretBoxCost":
      p.discard.push(...ids.map((id) => remove(p.hand, id)));
      for (const category of ["item", "tool", "supporter", "stadium"])
        search(
          g,
          s,
          `秘密箱：选择1张${{ item: "物品", tool: "道具", supporter: "支援者", stadium: "竞技场" }[category]}`,
          (card) => {
            const d = def(card);
            return (
              d.kind === "trainer" &&
              (category === "item"
                ? !d.tool && !d.supporter && !d.stadium
                : category === "tool"
                  ? !!d.tool
                  : category === "supporter"
                    ? !!d.supporter
                    : !!d.stadium)
            );
          },
          1,
        );
      break;
    case "benchOverflow":
      for (const id of ids) leaveBoard(g, s, mon(g, s, id), "discard");
      break;
    case "masterCost":
      p.discard.push(...ids.map((id) => remove(p.hand, id)));
      if (ctx.vessel)
        search(g, s, "大地容器：选择最多2张基本能量", basicEnergy, 2);
      else
        recover(
          g,
          s,
          "超级能量回收：选择最多4张基本能量（不含支付费用的卡）",
          (c) => ctx.eligible.includes(c.uid),
          4,
        );
      break;
    case "primeOpponent":
      switchMon(g.players[other(s)], ids[0]);
      askMons(g, s, "顶尖捕捉器：选择自己换入的宝可梦", p.bench, "switch");
      break;
    case "crispin": {
      assert(
        new Set(ids.map((id) => def(p.deck.find((c) => c.uid === id)!).type))
          .size === ids.length,
        "赤松必须选择不同属性的能量",
      );
      if (ids.length)
        ask(
          g,
          s,
          "赤松：选择加入手牌的1张能量",
          picked(),
          1,
          1,
          "crispinHand",
          { cards: ids },
        );
      else shuffle(g, p.deck);
      break;
    }
    case "crispinHand":
      reveal(
        g,
        ctx.cards.map((id: string) => p.deck.find((c) => c.uid === id)!),
      );
      p.hand.push(remove(p.deck, ids[0]));
      for (const id of ctx.cards.filter((id: string) => id !== ids[0]))
        askMons(
          g,
          s,
          "赤松：选择剩余能量的附着目标",
          mons(g, s),
          "deckEnergyTarget",
          { card: id },
        );
      shuffle(g, p.deck);
      break;
    case "arvenItem": {
      const selected = ids.map((id) => remove(p.deck, id));
      reveal(g, selected);
      p.hand.push(...selected);
      search(g, s, "派帕：选择1张宝可梦道具", (c) => !!def(c).tool, 1);
      break;
    }
    case "cipherCards": {
      const selected = ids.map((id) => remove(p.deck, id));
      shuffle(g, p.deck);
      p.deck.unshift(...selected);
      if (ids.length)
        ask(
          g,
          s,
          "暗码迷的解读：选择牌库最上方的卡牌",
          selected.map(optCard),
          1,
          1,
          "deductionOrder",
          { remaining: ids, ordered: [] },
        );
      break;
    }
    case "sadaTargets":
      if (ids.length)
        ask(
          g,
          s,
          "奥琳博士的气魄：选择给第一只古代宝可梦附着的基本能量",
          p.discard.filter(basicEnergy).map(optCard),
          1,
          1,
          "sadaEnergy",
          { targets: ids },
        );
      break;
    case "sadaEnergy": {
      mon(g, s, ctx.targets[0]).energy.push(remove(p.discard, ids[0]));
      const remaining = ctx.targets.slice(1);
      if (remaining.length && p.discard.some(basicEnergy))
        ask(
          g,
          s,
          "奥琳博士的气魄：选择给下一只古代宝可梦附着的基本能量",
          p.discard.filter(basicEnergy).map(optCard),
          1,
          1,
          "sadaEnergy",
          { targets: remaining },
        );
      else draw(p, 3);
      break;
    }
    case "ogerponEnergy":
      mon(g, s, ctx.source).energy.push(remove(p.hand, ids[0]));
      draw(p, 1);
      break;
    case "drakloak": {
      const selected = remove(p.deck, ids[0]);
      const others = ctx.cards
        .filter((id: string) => id !== ids[0])
        .map((id: string) => remove(p.deck, id));
      p.hand.push(selected);
      p.deck.push(...others);
      break;
    }
    case "munkSource": {
      const source = mon(g, s, ids[0]);
      ask(
        g,
        s,
        "亢奋脑力：选择转移的伤害指示物数量",
        Array.from(
          { length: Math.min(3, Math.floor(source.damage / 10)) + 1 },
          (_, i) => ({ id: String(i), label: `${i}个` }),
        ),
        1,
        1,
        "munkCount",
        { source: source.uid },
      );
      break;
    }
    case "munkCount":
      if (Number(ids[0]))
        askMons(
          g,
          s,
          "亢奋脑力：选择对手接收伤害指示物的宝可梦",
          mons(g, other(s)),
          "munkTarget",
          { source: ctx.source, amount: Number(ids[0]) * 10 },
        );
      break;
    case "munkTarget":
      mon(g, s, ctx.source).damage -= ctx.amount;
      mon(g, other(s), ids[0]).damage += ctx.amount;
      log(g, `亢奋脑力转移${ctx.amount / 10}个伤害指示物`);
      checkKnockouts(g);
      break;
    case "masterDamage": {
      for (const id of ids) {
        if (ctx.hand) p.discard.push(remove(p.hand, id));
        else
          p.discard.push(
            remove(
              mons(g, s).find((m) => m.energy.some((c) => c.uid === id))!
                .energy,
              id,
            ),
          );
      }
      damage(
        g,
        mon(g, s, ctx.source),
        g.players[other(s)].active!,
        (ctx.base ?? 0) + ids.length * ctx.amount,
      );
      checkKnockouts(g, true);
      break;
    }
    case "phantomCounters": {
      const target = mon(g, other(s), ids[0]);
      if (attackEffectAllowed(g, target)) {
        target.damage += 10;
        log(g, `${top(target).name} 放置1个伤害指示物`);
      }
      if (ctx.remaining > 1)
        askMons(
          g,
          s,
          `幻影潜袭：还需分配${ctx.remaining - 1}个伤害指示物`,
          g.players[other(s)].bench,
          "phantomCounters",
          { remaining: ctx.remaining - 1 },
        );
      else checkKnockouts(g, true);
      break;
    }
    case "tmTarget":
      if (ids.length)
        search(
          g,
          s,
          "进化：选择从该备战宝可梦进化而来的卡牌",
          (c) =>
            def(c).kind === "pokemon" &&
            def(c).evolvesFrom === top(mon(g, s, ids[0])).name,
          1,
          "tmCard",
          { target: ids[0], used: ctx.used },
        );
      else {
        shuffle(g, p.deck);
        checkKnockouts(g);
      }
      break;
    case "tmCard": {
      const m = mon(g, s, ctx.target);
      if (ids.length) {
        m.cards.push(remove(p.deck, ids[0]));
        clearEvolution(g, m);
        reveal(g, [m.cards.at(-1)!]);
      }
      const used = [...ctx.used, m.uid],
        remaining = p.bench.filter((m) => !used.includes(m.uid));
      if (used.length < 2 && remaining.length)
        askMons(
          g,
          s,
          "进化：选择第二只备战宝可梦，或结束",
          remaining,
          "tmTarget",
          { used },
          true,
        );
      else {
        shuffle(g, p.deck);
        checkKnockouts(g);
      }
      break;
    }
    case "copyAttack":
      attack(g, s, 0, {
        ad: ctx.attacks[Number(ids[0])],
        effect: ctx.effects[Number(ids[0])],
      });
      break;
    case "candyCard":
      askMons(
        g,
        s,
        "神奇糖果：选择进化的基础宝可梦",
        candyTargets(
          g,
          s,
          p.hand.find((c) => c.uid === ids[0])!,
        ),
        "candyTarget",
        { card: ids[0] },
      );
      break;
    case "candyTarget": {
      const m = mon(g, s, ids[0]);
      m.cards.push(remove(p.hand, ctx.card));
      clearEvolution(g, m);
      checkKnockouts(g);
      log(g, `${p.name} 使用神奇糖果进化为 ${top(m).name}`);
      break;
    }
    case "miriam": {
      const cards = ids.map((id) => remove(p.discard, id));
      reveal(g, cards);
      p.deck.push(...cards);
      shuffle(g, p.deck);
      draw(p, 3);
      break;
    }
    case "brockMode":
      search(
        g,
        s,
        "选择宝可梦加入手牌",
        ids[0] === "basic"
          ? basic
          : (c) => def(c).kind === "pokemon" && def(c).stage! > 0,
        ids[0] === "basic" ? 2 : 1,
      );
      break;
    case "drawSixCost":
      p.discard.push(remove(p.hand, ids[0]));
      draw(p, Math.max(0, 6 - p.hand.length));
      break;
    case "fruitCost":
      p.discard.push(remove(p.hand, ids[0]));
      draw(p, 3);
      break;
    case "deckEnergy":
      if (ctx.target)
        mon(g, s, ctx.target).energy.push(
          ...ids.map((id) => remove(p.deck, id)),
        );
      else
        for (const id of ids)
          askMons(
            g,
            s,
            "选择基本能量的附着目标",
            mons(g, s),
            "deckEnergyTarget",
            { card: id },
          );
      shuffle(g, p.deck);
      break;
    case "deckEnergyTarget":
      mon(g, s, ids[0]).energy.push(remove(p.deck, ctx.card));
      break;
    case "turboRecover":
      mon(g, s, ctx.source).energy.push(
        ...ids.map((id) => remove(p.discard, id)),
      );
      break;
    case "turboDiscard":
      p.discard.push(remove(mon(g, s, ctx.source).energy, ids[0]));
      break;
    case "teaDamage": {
      for (const id of ids) {
        const owner = mons(g, s).find((m) =>
          m.energy.some((c) => c.uid === id),
        )!;
        p.discard.push(remove(owner.energy, id));
      }
      damage(
        g,
        mon(g, s, ctx.source),
        g.players[other(s)].active!,
        ids.length * 70,
      );
      checkKnockouts(g, true);
      break;
    }
    case "counters": {
      const m = mon(g, other(s), ids[0]);
      if (attackEffectAllowed(g, m)) {
        m.damage += 10;
        log(g, `${top(m).name} 放置1个伤害指示物`);
      }
      if (ctx.remaining > 1)
        askMons(
          g,
          s,
          `咒术水滴：放置第${6 - ctx.remaining}个伤害指示物（共4个）`,
          mons(g, other(s)),
          "counters",
          { remaining: ctx.remaining - 1 },
        );
      else checkKnockouts(g);
      break;
    }
    case "opponentDiscard": {
      const opponent = g.players[other(s)];
      if (ctx.amount) {
        const target = mon(g, other(s), ctx.target);
        assert(retreatEnergyCount(target, ids) >= ctx.amount, "所选能量不足");
        assert(
          ids.every(
            (id) =>
              retreatEnergyCount(
                target,
                ids.filter((i) => i !== id),
              ) < ctx.amount,
          ),
          "不能弃掉超过招式要求的能量卡",
        );
      }
      for (const id of ids) {
        const m = board(opponent).find((m) =>
          m.energy.some((c) => c.uid === id),
        )!;
        opponent.discard.push(remove(m.energy, id));
      }
      if (ctx.whirlpool) checkKnockouts(g, true);
      break;
    }
    case "dataEnergy":
      askMons(
        g,
        s,
        "数据排斥：选择对手备战宝可梦作为附能目标",
        g.players[other(s)].bench,
        "dataTarget",
        { card: ids[0] },
      );
      break;
    case "dataTarget":
      if (attackEffectAllowed(g, mon(g, other(s), ids[0])))
        mon(g, other(s), ids[0]).energy.push(
          remove(g.players[other(s)].active!.energy, ctx.card),
        );
      discardInvalidRocketEnergy(g);
      checkKnockouts(g, true);
      break;
    case "extraDamage": {
      const m = mon(g, other(s), ids[0]);
      damage(
        g,
        mon(g, s, ctx.source),
        m,
        ctx.amount,
        g.players[other(s)].active?.uid !== m.uid,
      );
      checkKnockouts(g, true);
      break;
    }
    case "attachTool": {
      const m = mon(g, s, ids[0]);
      assert(!m.tools?.length, "每只宝可梦只能附加1张道具");
      m.tools = [remove(p.discard, ctx.card.uid)];
      log(g, `${p.name} 将 ${def(m.tools[0]).name} 附加于 ${top(m).name}`);
      break;
    }
    case "learningDevice":
      if (ids.length) {
        mon(g, s, ctx.target).energy.push(remove(p.discard, ids[0]));
        log(g, `${p.name} 使用学习装置转附能量`);
      }
      learningDevice(g, s, ctx.targets, ctx.energies);
      break;
    case "deductionMode": {
      const cards = p.deck.slice(0, 3);
      if (ids[0] === "bottom") {
        p.deck.splice(0, cards.length);
        shuffle(g, cards);
        p.deck.push(...cards);
      } else
        ask(
          g,
          s,
          "推理套装：先选择牌库最上方的卡牌",
          cards.map(optCard),
          1,
          1,
          "deductionOrder",
          { remaining: cards.map((c) => c.uid), ordered: [] },
        );
      break;
    }
    case "deductionOrder": {
      const ordered = [...ctx.ordered, ids[0]];
      const remaining = ctx.remaining.filter((id: string) => id !== ids[0]);
      if (remaining.length)
        ask(
          g,
          s,
          `推理套装：选择从上往下第${ordered.length + 1}张`,
          remaining.map((id: string) =>
            optCard(p.deck.find((c) => c.uid === id)!),
          ),
          1,
          1,
          "deductionOrder",
          { remaining, ordered },
        );
      else {
        const cards = ordered.map((id: string) => remove(p.deck, id));
        p.deck.unshift(...cards);
      }
      break;
    }
    case "grunts": {
      const o = g.players[other(s)];
      o.deck.unshift(remove(o.active!.energy, ids[0]));
      break;
    }
    case "melaEnergy":
      askMons(g, s, "梅洛可：选择附能目标", mons(g, s), "melaTarget", {
        card: ids[0],
      });
      break;
    case "melaTarget":
      mon(g, s, ids[0]).energy.push(remove(p.discard, ctx.card));
      draw(p, Math.max(0, 6 - p.hand.length));
      break;
    case "fireRecharge":
      if (ids.length)
        askMons(
          g,
          s,
          "选择同1只宝可梦附着这些基本能量",
          mons(g, s),
          "fireRechargeTarget",
          { cards: ids },
        );
      break;
    case "fireRechargeTarget":
      mon(g, s, ids[0]).energy.push(
        ...ctx.cards.map((id: string) => remove(p.discard, id)),
      );
      break;
    case "mulligan":
      draw(p, Number(ids[0]));
      break;
    case "prizes": {
      const cards = ids.map((id) => p.prizes[Number(id)]);
      for (const card of cards) {
        remove(p.prizes, card.uid);
        p.hand.push(card);
      }
      log(g, `${p.name} 领取 ${cards.length} 张奖赏卡`);
      break;
    }
    case "promote":
    case "switch":
      switchMon(p, ids[0]);
      break;
    case "surfer":
      switchMon(p, ids[0]);
      draw(p, Math.max(0, 5 - p.hand.length));
      break;
    case "optionalSwitch":
      if (ids.length) switchMon(p, ids[0]);
      break;
    case "catcher":
      switchMon(g.players[other(s)], ids[0]);
      break;
    case "heal": {
      const m = mon(g, s, ids[0]);
      m.damage = Math.max(0, m.damage - ctx.amount);
      break;
    }
    case "ultraCost":
      p.discard.push(...ids.map((id) => remove(p.hand, id)));
      search(
        g,
        s,
        "选择 1 张宝可梦加入手牌",
        (c) => def(c).kind === "pokemon",
        1,
      );
      break;
    case "searchHand":
    case "searchBench":
    case "strategy": {
      const cards = ids.map((id) => remove(p.deck, id));
      reveal(g, cards);
      if (c.effect === "searchBench") {
        for (const card of cards) p.bench.push(place(p, card, g.turnNo));
      } else p.hand.push(...cards);
      shuffle(g, p.deck);
      if (c.effect === "strategy" && p.bench.length)
        askMons(
          g,
          s,
          "是否将米立龙换到备战区？",
          p.bench,
          "optionalSwitch",
          {},
          true,
        );
      break;
    }
    case "recoverHand":
    case "recoverDeck": {
      const cards = ids.map((id) => remove(p.discard, id));
      reveal(g, cards);
      if (c.effect === "recoverHand") p.hand.push(...cards);
      else {
        p.deck.push(...cards);
        shuffle(g, p.deck);
      }
      break;
    }
    case "energySource": {
      const source = mon(g, s, ids[0]);
      ask(
        g,
        s,
        "选择转移的基本能量",
        source.energy
          .filter(
            (c) => basicEnergy(c) && (!ctx.type || def(c).type === ctx.type),
          )
          .map(optCard),
        1,
        1,
        "energyCard",
        { ...ctx, source: source.uid },
      );
      break;
    }
    case "energyCard":
      askMons(
        g,
        s,
        "选择能量转附的目标",
        mons(g, s).filter(
          (m) => m.uid !== ctx.source && (!ctx.target || m.uid === ctx.target),
        ),
        "energyTarget",
        { ...ctx, energy: ids[0] },
      );
      break;
    case "energyTarget":
      mon(g, s, ids[0]).energy.push(
        remove(mon(g, s, ctx.source).energy, ctx.energy),
      );
      break;
    case "retreatPay":
      assert(
        retreatEnergyCount(p.active!, ids) >= (ctx.amount ?? c.min),
        "所选能量不足以支付撤退费用",
      );
      assert(
        ids.every(
          (id) =>
            retreatEnergyCount(
              p.active!,
              ids.filter((i) => i !== id),
            ) < (ctx.amount ?? c.min),
        ),
        "不能弃掉超过撤退所需的能量卡",
      );
      p.discard.push(...ids.map((id) => remove(p.active!.energy, id)));
      askMons(g, s, "选择撤退后上场的宝可梦", p.bench, "switch");
      break;
    case "attackDiscard":
      p.discard.push(
        ...ids.map((id) => remove(mon(g, s, ctx.source).energy, id)),
      );
      if (ctx.finishAttack) checkKnockouts(g, true);
      break;
    case "snipe": {
      const a = mon(g, s, ctx.attacker),
        t = mon(g, other(s), ids[0]);
      damage(g, a, t, 60, g.players[other(s)].active?.uid !== t.uid);
      checkKnockouts(g, true);
      break;
    }
    case "attachFromHand":
      askMons(g, s, "选择能量附着目标",
        mons(g, s).filter((m) => !rocketEnergy(picked()[0].card!.def) || rocketPokemon(m)), "attachTarget", {
        card: ids[0],
        ability: ctx.ability,
      });
      break;
    case "attachTarget":
      attachHandEnergy(p, mon(g, s, ids[0]), ctx.card);
      if (ctx.ability) draw(p, 2);
      break;
    case "xatuEnergy":
      askMons(g, s, "选择备战区的附能目标", p.bench, "attachTarget", {
        card: ids[0],
        ability: true,
      });
      break;
    case "recharge": {
      // Queue one destination choice per selected energy; selected energies stay in discard until assigned.
      for (const id of ids)
        askMons(g, s, "选择转移充能的附着目标", mons(g, s), "rechargeTarget", {
          card: id,
        });
      break;
    }
    case "rechargeTarget":
      mon(g, s, ids[0]).energy.push(remove(p.discard, ctx.card));
      break;
    default:
      throw Error("选择处理器未实现");
  }
}

function perform(g: Game, s: Seat, a: Action) {
  assert(g.phase !== "finished", "对局已经结束");
  if (a.type === "concede") {
    finish(g, other(s), `${g.players[s].name} 认输`);
    return;
  }
  if (g.pending) {
    assert(a.type === "choose", "请先完成当前选择");
    const c = g.pending;
    assert(c.player === s, "请等待对方选择");
    assert(a.choiceId === c.id, "选择已过期");
    // A repeated target represents multiple counters. Keep accepting the old
    // one-at-a-time choice so already-open clients and saved choices can finish.
    if (
      c.effect === "phantomCounters" &&
      a.ids.length === c.context.remaining
    ) {
      assert(
        a.ids.every(
          (id) =>
            c.options.some((o) => o.id === id) &&
            g.players[other(s)].bench.some((m) => m.uid === id),
        ),
        "只能给对手的备战宝可梦分配伤害指示物",
      );
      g.pending = null;
      for (const id of new Set(a.ids)) {
        const target = mon(g, other(s), id),
          count = a.ids.filter((p) => p === id).length;
        if (attackEffectAllowed(g, target)) {
          target.damage += count * 10;
          log(g, `${top(target).name} 放置${count}个伤害指示物`);
        }
      }
      checkKnockouts(g, true);
      return;
    }
    assert(new Set(a.ids).size === a.ids.length, "不能重复选择");
    assert(
      a.ids.length >= c.min && a.ids.length <= c.max,
      "选择数量不符合要求",
    );
    assert(
      a.ids.every((id) => c.options.some((o) => o.id === id)),
      "选择目标不合法",
    );
    g.pending = null;
    resolveChoice(g, c, a.ids);
    return;
  }
  assert(a.type !== "choose", "没有待处理的选择");
  const p = g.players[s];
  if (g.phase === "first") {
    assert(a.type === "first" && s === g.chooser, "等待选择先后攻");
    g.first = a.first;
    g.turn = a.first;
    g.phase = "setup";
    log(g, `${g.players[a.first].name} 先攻`);
    return;
  }
  if (g.phase === "setup") {
    if (a.type === "setupEdit") {
      assert(p.setupDone, "你尚未完成布场，可以直接调整");
      p.setupDone = false;
      return;
    }
    assert(!p.setupDone, "你已完成初始布场");
    if (a.type === "setupReturn" || a.type === "setupReset") {
      const returning =
        a.type === "setupReturn" ? [mon(g, s, a.target)] : mons(g, s);
      assert(returning.length, "场上没有可收回的宝可梦");
      for (const pokemon of returning) {
        p.hand.push(...pokemon.cards);
        if (p.active?.uid === pokemon.uid) p.active = null;
        else p.bench = p.bench.filter((m) => m.uid !== pokemon.uid);
      }
      return;
    }
    if (a.type === "setupDone") {
      assert(p.active, "请先选择战斗宝可梦");
      p.setupDone = true;
      if (g.players.every((p) => p.setupDone)) startAfterSetup(g);
      return;
    }
    assert(a.type === "place", "请先完成初始布场");
  } else assert(g.turn === s, "现在是对方回合");
  switch (a.type) {
    case "place": {
      const card = p.hand.find((c) => c.uid === a.card);
      assert(card && basic(card), "只能放置手牌中的基础宝可梦");
      assert(
        a.position === "bench" || g.phase === "setup",
        "不能直接替换战斗宝可梦",
      );
      if (a.position === "active") {
        assert(!p.active, "战斗场已有宝可梦");
        p.active = place(p, remove(p.hand, a.card), g.turnNo);
      } else {
        assert(
          p.bench.length < benchLimit(g, p),
          `备战区最多 ${benchLimit(g, p)} 只`,
        );
        p.bench.push(place(p, remove(p.hand, a.card), g.turnNo));
      }
      if (g.phase === "playing")
        log(g, `${p.name} 将 ${def(card).name} 放入备战区`);
      if (
        g.phase === "playing" &&
        a.position === "bench" &&
        card.def === "kx-CSV1C-079" &&
        g.players[other(s)].bench.length
      )
        ask(
          g,
          s,
          "飞身入场：选择2只对手备战宝可梦，或跳过",
          g.players[other(s)].bench.map(optMon),
          0,
          Math.min(2, g.players[other(s)].bench.length),
          "hawluchaEntry",
        );
      break;
    }
    case "evolve": {
      const card = p.hand.find((c) => c.uid === a.card),
        target = mon(g, s, a.target);
      assert(
        card &&
          def(card).kind === "pokemon" &&
          (def(card).evolvesFrom === top(target).name ||
            (top(target).id === "ai-CSV9.5C-140" &&
              abilityEnabled(g, target) &&
              def(card).evolvesFrom === "伊布" &&
              isEx(def(card)))),
        "进化关系不匹配",
      );
      assert(
        target.evolved < g.turnNo &&
          ((p.turns > 1 && target.entered < g.turnNo) ||
            (p.active === target &&
              top(target).id === "ai-CSV9C-153" &&
              abilityEnabled(g, target))),
        "本回合或首个回合不能进化",
      );
      target.cards.push(remove(p.hand, a.card));
      clearEvolution(g, target);
      log(g, `${p.name} 进化为 ${def(card).name}`);
      if (target.damage >= maxHp(target, g)) {
        checkKnockouts(g);
        break;
      }
      if (
        card.def === "ai-CSV9C-155" &&
        abilityEnabled(g, target) &&
        mons(g, s).some((m) => top(m).tera) &&
        p.deck.length
      )
        ask(
          g,
          s,
          "是否使用寻找宝石？",
          [{ id: "use", label: "使用寻找宝石" }],
          0,
          1,
          "jewelOffer",
        );
      else if (
        card.def !== "ai-CSV9C-155" &&
        ruleId(def(card).id) === "m2a-011" &&
        abilityEnabled(g, target) &&
        mons(g, s).some((m) => top(m).tera)
      )
        search(
          g,
          s,
          "寻找宝石：选择最多2张训练家",
          (c) => def(c).kind === "trainer",
          2,
        );
      break;
    }
    case "attach": {
      assert(!p.attached, "本回合已经手动附能");
      const card = p.hand.find((c) => c.uid === a.card);
      assert(card && energy(card), "请选择手牌中的能量");
      attachHandEnergy(p, mon(g, s, a.target), a.card);
      p.attached = true;
      log(g, `${p.name} 附着 ${def(card).name}`);
      break;
    }
    case "trainer": {
      const card = p.hand.find((c) => c.uid === a.card);
      assert(card && def(card).kind === "trainer", "请选择手牌中的训练家卡");
      trainer(g, s, card);
      if (def(card).supporter && def(card).name.includes("火箭队"))
        (p.sharedAbilities ??= {}).rocketSupporter = g.turnNo;
      break;
    }
    case "ability": {
      const target = mon(g, s, a.target);
      assert(abilityEnabled(g, target), top(target).type === "11"
        ? "火箭队的监视塔消除了这只宝可梦的特性"
        : "湿气消除了令自身昏厥的特性");
      if (
        top(target).id === "ai-CSV10C-029" ||
        top(target).id === "ai-CSV8C-021" ||
        top(target).id === "ai-CSV10C-019" ||
        top(target).id === "ai-CSV4C-101" ||
        ruleId(top(target).id).startsWith("m2") ||
        top(target).id.startsWith("kx-")
      ) {
        masterAbility(g, s, target);
        break;
      }
      if (top(target).id === "028") {
        assert(target.abilityTurn !== g.turnNo, "本回合已使用漏洞涡轮");
        target.abilityTurn = g.turnNo;
        log(g, `${p.name} 的 ${top(target).name} 使用 漏洞涡轮`);
        if (coin(g)) {
          recover(
            g,
            s,
            "漏洞涡轮：选择最多4张基本能量附着于自身",
            basicEnergy,
            4,
            "turboRecover",
          );
          g.queue.at(-1)!.context.source = target.uid;
        } else if (target.energy.length)
          ask(
            g,
            s,
            "漏洞涡轮：反面，弃掉自身1个能量",
            target.energy.map(optCard),
            1,
            1,
            "turboDiscard",
            { source: target.uid },
          );
        break;
      }
      if (top(target).id === "008") {
        const sources = p.bench.filter((m) =>
          m.energy.some((c) => def(c).type === "2"),
        );
        requireSome(!!p.active && sources.length > 0);
        askMons(g, s, "送火：选择备战区的火能量来源", sources, "energySource", {
          type: "2",
          target: p.active!.uid,
        });
        break;
      }
      assert(top(target).id === "015", "这只宝可梦没有可使用的特性");
      assert(target.abilityTurn !== g.turnNo, "本回合已使用这只天然鸟的特性");
      requireSome(
        p.bench.length > 0 &&
          p.hand.some((c) => energy(c) && def(c).type === "5"),
      );
      target.abilityTurn = g.turnNo;
      ask(
        g,
        s,
        "以太感知：选择基本超能量",
        p.hand.filter((c) => energy(c) && def(c).type === "5").map(optCard),
        1,
        1,
        "xatuEnergy",
      );
      break;
    }
    case "attack": {
      const source = p.active! as BattlePokemon;
      attack(g, s, a.index);
      // Only an attack the Pokémon itself has can trigger Festival Lead.
      if (p.active === source && festivalInPlay(g) && hasFestivalLead(g, source) &&
          top(source).attacks?.[a.index])
        source.festivalIndex = a.index;
      break;
    }
    case "retreat": {
      assert(!p.retreated, "本回合已撤退");
      assert(p.bench.length, "没有备战宝可梦");
      const active = p.active!;
      assert(
        !active.conditions.includes("sleep") &&
          !active.conditions.includes("paralyzed"),
        "睡眠或麻痹时不能撤退",
      );
      assert(active.trappedTurn !== g.turnNo, "受到招式影响，本回合不能撤退");
      let n = Math.max(
        0,
        top(active).retreat! -
          p.bench.filter((m) => top(m).id === "30-020" && abilityEnabled(g, m))
            .length *
            2,
      );
      if (
        toolsEnabled(g) &&
        active.tools?.some((c) => ruleId(c.def) === "m2b-020")
      )
        n = maxHp(active, g) - active.damage <= 30 ? 0 : Math.max(0, n - 1);
      if (toolsEnabled(g) && active.tools?.some((c) => c.def === "ai-CSV10.5C-082"))
        n = Math.max(0, n - 2);
      assert(energyUnits(active).length >= n, "撤退能量不足");
      p.retreated = true;
      if (n)
        ask(
          g,
          s,
          `弃掉 ${n} 个能量支付撤退费用`,
          active.energy.map(optCard),
          1,
          Math.min(n, active.energy.length),
          "retreatPay",
          { amount: n },
        );
      else askMons(g, s, "选择上场的宝可梦", p.bench, "switch");
      break;
    }
    case "stadium":
      if (g.stadium?.card.def === "ai-CSV10C-220") {
        assert(p.sharedAbilities?.rocketSupporter === g.turnNo, "本回合尚未从手牌使用火箭队的支援者");
        assert(g.stadiumUsed?.[s] !== g.turnNo, "本回合已使用火箭队的工厂");
        requireSome(p.deck.length > 0);
        (g.stadiumUsed ??= {})[s] = g.turnNo;
        draw(p, 2);
        log(g, `${p.name} 使用火箭队的工厂`);
        break;
      }
      assert(
        g.stadium && def(g.stadium.card).name === "深钵镇",
        "场上没有可使用的竞技场",
      );
      assert(g.stadiumUsed?.[s] !== g.turnNo, "本回合已使用竞技场");
      requireSome(p.bench.length < benchLimit(g, p) && p.deck.length > 0);
      (g.stadiumUsed ??= {})[s] = g.turnNo;
      search(
        g,
        s,
        "深钵镇：选择1张不拥有规则的基础宝可梦",
        (c) => basic(c) && def(c).prizes === 1,
        1,
        "searchBench",
      );
      break;
    case "end":
      g.after = "endTurn";
      break;
    default:
      throw Error("当前阶段不能执行此操作");
  }
}
export function applyAction(game: Game, s: Seat, action: Action): Game {
  assert(s === 0 || s === 1, "玩家身份无效");
  const g = structuredClone(game);
  discardInvalidRocketEnergy(g);
  enforceConditions(g);
  perform(g, s, action);
  settle(g);
  g.version++;
  return g;
}

export function legalActions(g: Game, s: Seat): Action[] {
  if (g.phase === "finished") return [];
  if (g.pending) return [{ type: "concede" }];
  if (g.phase === "first")
    return s === g.chooser
      ? [
          { type: "first", first: 0 },
          { type: "first", first: 1 },
          { type: "concede" },
        ]
      : [{ type: "concede" }];
  const p = g.players[s];
  if (g.phase === "playing" && g.turn !== s) return [{ type: "concede" }];
  const actions: Action[] = [{ type: "concede" }];
  if (g.phase === "setup") {
    if (p.setupDone) return [...actions, { type: "setupEdit" }];
    actions.push({ type: "setupDone" });
    if (mons(g, s).length)
      actions.push(
        { type: "setupReset" },
        ...mons(g, s).map((m) => ({
          type: "setupReturn" as const,
          target: m.uid,
        })),
      );
  } else
    actions.push(
      { type: "end" },
      { type: "stadium" },
      { type: "retreat" },
      ...(p.active
        ? attacks(p.active, g).map((_, index) => ({
            type: "attack" as const,
            index,
          }))
        : []),
      ...mons(g, s).map((m) => ({ type: "ability" as const, target: m.uid })),
    );
  for (const c of p.hand) {
    const d = def(c);
    if (d.kind === "pokemon") {
      if (d.stage === 0) {
        actions.push({ type: "place", card: c.uid, position: "bench" });
        if (g.phase === "setup")
          actions.push({ type: "place", card: c.uid, position: "active" });
      } else if (g.phase === "playing")
        for (const m of mons(g, s))
          actions.push({ type: "evolve", card: c.uid, target: m.uid });
    } else if (g.phase === "playing") {
      if (d.kind === "energy")
        for (const m of mons(g, s))
          actions.push({ type: "attach", card: c.uid, target: m.uid });
      else actions.push({ type: "trainer", card: c.uid });
    }
  }
  return actions.filter((a) => {
    try {
      applyAction(g, s, a);
      return true;
    } catch {
      return false;
    }
  });
}
export function projectGame(g: Game, s: Seat): GameView {
  const hideSetup = g.phase === "first" || g.phase === "setup";
  const players = g.players.map((p, i): PlayerView => ({
    name: p.name,
    deckId: p.deckId,
    deckName: p.customDeck?.name,
    discard: structuredClone(p.discard),
    active: i !== s && hideSetup ? null : structuredClone(p.active),
    bench: i !== s && hideSetup ? [] : structuredClone(p.bench),
    setupDone: p.setupDone,
    mulligans: p.mulligans,
    turns: p.turns,
    attached: p.attached,
    supporter: p.supporter,
    retreated: p.retreated,
    deckCount: p.deck.length,
    handCount: p.hand.length,
    prizeCount: p.prizes.length,
    hand: i === s ? structuredClone(p.hand) : [],
    prizeSlots: p.prizes.map((_, i) => String(i)),
  })) as [PlayerView, PlayerView];
  const choice = g.pending?.player === s ? g.pending : null;
  return {
    id: g.id,
    version: g.version,
    phase: g.phase,
    players,
    turn: g.turn,
    first: g.first,
    chooser: g.chooser,
    turnNo: g.turnNo,
    pending: choice
      ? {
          id: choice.id,
          player: choice.player,
          title: choice.title,
          options: structuredClone(choice.options),
          ...(choice.effect === "phantomCounters"
            ? { allocation: { total: choice.context.remaining } }
            : {}),
          ...(choice.effect === "deductionMode"
            ? { preview: structuredClone(g.players[s].deck.slice(0, 3)) }
            : {}),
          min: choice.min,
          max: choice.max,
        }
      : null,
    waitingFor: g.pending?.player ?? null,
    log: [...g.log],
    winner: g.winner,
    reason: g.reason,
    legal: legalActions(g, s),
    stadium: structuredClone(g.stadium),
  };
}

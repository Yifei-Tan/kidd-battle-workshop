import { board, def, top } from "../shared/catalog";
import type { Action, Card, GameView, Seat } from "../shared/types";

// An evolved card has a new card ID; the Pokémon keeps its original board ID.
export function inspectedPokemon(game: GameView, seat: Seat, card: Card) {
  return board(game.players[seat]).find(
    (pokemon) => pokemon.cards.at(-1)?.uid === card.uid,
  );
}

export function inspectedCardActions(
  game: GameView,
  seat: Seat,
  card: Card,
): Action[] {
  const pokemon = inspectedPokemon(game, seat, card);
  const actions = game.legal.filter(
    (action) =>
      ("card" in action && action.card === card.uid) ||
      (!!pokemon &&
        (action.type === "ability" ||
          action.type === "evolve" ||
          action.type === "setupReturn") &&
        action.target === pokemon.uid),
  );
  if (game.phase === "setup" && !game.players[seat].active)
    actions.sort(
      (a, b) =>
        Number(b.type === "place" && b.position === "active") -
        Number(a.type === "place" && a.position === "active"),
    );
  return actions;
}

export function unavailableCardHint(game: GameView, seat: Seat, card: Card) {
  if (game.phase === "finished") return "对局已结束。";
  if (game.waitingFor !== null)
    return game.waitingFor === seat
      ? "请先完成当前选牌步骤，再继续行动。"
      : "请等待对手完成当前选择。";
  if (game.phase === "playing" && game.turn !== seat)
    return "请等待你的回合；使用招式后，本回合的行动即告结束。";
  const player = game.players[seat],
    definition = def(card),
    pokemon = inspectedPokemon(game, seat, card);
  if (game.phase === "setup" && player.setupDone)
    return "布场已确认，点击“继续调整布场”后可收回卡牌。";
  if (
    game.phase === "playing" &&
    player.hand.some((c) => c.uid === card.uid) &&
    definition.kind === "pokemon" &&
    definition.stage! > 0
  ) {
    if (player.turns <= 1) return "自己的首个回合不能进化。";
    const targets = board(player).filter(
      (p) => top(p).name === definition.evolvesFrom,
    );
    if (!targets.length) return `场上没有可进化的${definition.evolvesFrom}。`;
    if (
      targets.every((p) => p.entered >= game.turnNo || p.evolved >= game.turnNo)
    )
      return "目标宝可梦本回合刚入场或已经进化，需等下个己方回合；进化卡刚抽到不受此限制。";
  }
  if (pokemon && top(pokemon).id === "015") {
    if (pokemon.abilityTurn === game.turnNo)
      return "这只天然鸟本回合已使用过以太感知。";
    if (
      !player.hand.some((c) => def(c).kind === "energy" && def(c).type === "5")
    )
      return "以太感知需要手牌中有基本超能量。";
    if (!player.bench.length) return "以太感知需要备战区有可附着能量的宝可梦。";
  }
  if (pokemon && top(pokemon).id === "008")
    return "送火需要备战宝可梦身上有火能量，可将其转附于战斗宝可梦，每回合不限次数。";
  return "此卡牌当前没有可用操作。";
}

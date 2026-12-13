import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { board, def } from "../shared/catalog";
import type { Card, GameView, Seat } from "../shared/types";
import { CoinPresentation } from "./coin";
import { CardBack } from "./card-back";
import { EFFECT_TIME_SCALE, effectDuration } from "./motion-timing";

export type BattleEffect =
  | { id: string; kind: "draw"; player: Seat; count: number; cards: Card[] }
  | {
      id: string;
      kind: "play";
      player: Seat;
      card: Card;
      target?: string;
      label: string;
    }
  | { id: string; kind: "coin"; result: "heads" | "tails" }
  | {
      id: string;
      kind: "hit";
      player: Seat;
      target: string;
      card: Card;
      amount: number | null;
    }
  | { id: string; kind: "turn"; player: Seat; turnNo: number; name: string };

/** Only compare player-visible snapshots; never fetch hidden card identities or roll a coin locally. */
export function collectBattleEffects(
  previous: GameView,
  next: GameView,
  seat: Seat,
): BattleEffect[] {
  if (previous.id !== next.id || next.version <= previous.version) return [];
  const effects: BattleEffect[] = [],
    newLogs = next.log.slice(previous.log.length);
  const prefix = `${next.id}:${next.version}`;
  for (const player of [0, 1] as Seat[]) {
    const before = previous.players[player],
      after = next.players[player];
    const oldBoard = new Map(board(before).map((p) => [p.uid, p]));
    for (const old of oldBoard.values()) {
      const current = board(after).find((p) => p.uid === old.uid);
      const amount = current ? current.damage - old.damage : null;
      // Knockouts leave the board before React renders. Retain their previous
      // public position, without guessing damage from an ambiguous Pokémon name.
      const knockedOut =
        !current &&
        old.cards.every((c) => after.discard.some((d) => d.uid === c.uid));
      if ((amount !== null && amount > 0) || knockedOut)
        effects.push({
          id: `${prefix}:hit:${old.uid}`,
          kind: "hit",
          player,
          target: old.uid,
          card: old.cards.at(-1)!,
          amount,
        });
    }
    const newBoardCards = board(after)
      .flatMap((p) => p.cards)
      .filter(
        (c) =>
          !board(before).some((p) => p.cards.some((old) => old.uid === c.uid)),
      );
    const addedHand = after.hand.filter(
      (c) => !before.hand.some((old) => old.uid === c.uid),
    );
    // A deck reduction alone can be a Pokémon placed directly on the Bench, not a draw.
    const fromDeck = Math.max(
      0,
      before.deckCount -
        after.deckCount -
        newBoardCards.filter((c) => !before.hand.some((h) => h.uid === c.uid))
          .length,
    );
    const count = Math.min(
      fromDeck,
      player === seat
        ? addedHand.length
        : Math.max(0, after.handCount - before.handCount),
    );
    if (count)
      effects.push({
        id: `${prefix}:draw:${player}`,
        kind: "draw",
        player,
        count,
        cards: player === seat ? addedHand : [],
      });
    for (const pokemon of board(after)) {
      const old = oldBoard.get(pokemon.uid),
        card = pokemon.cards.at(-1)!;
      if (!old || old.cards.at(-1)?.uid !== card.uid)
        effects.push({
          id: `${prefix}:play:${card.uid}`,
          kind: "play",
          player,
          card,
          target: pokemon.uid,
          label: old ? "进化" : "出场",
        });
      for (const energy of pokemon.energy.filter(
        (c) => !old?.energy.some((e) => e.uid === c.uid),
      ))
        effects.push({
          id: `${prefix}:energy:${energy.uid}`,
          kind: "play",
          player,
          card: energy,
          target: pokemon.uid,
          label: "附能",
        });
    }
    for (const card of after.discard.filter(
      (c) => !before.discard.some((old) => old.uid === c.uid),
    )) {
      if (
        def(card).kind === "trainer" &&
        newLogs.includes(`${after.name} 使用 ${def(card).name}`)
      )
        effects.push({
          id: `${prefix}:trainer:${card.uid}`,
          kind: "play",
          player,
          card,
          label: "出牌",
        });
    }
  }
  newLogs.forEach((line, index) => {
    if (line === "硬币：正面" || line === "硬币：反面")
      effects.push({
        id: `${prefix}:coin:${previous.log.length + index}`,
        kind: "coin",
        result: line === "硬币：正面" ? "heads" : "tails",
      });
  });
  if (next.phase === "playing" && next.turnNo > previous.turnNo)
    effects.push({
      id: `${prefix}:turn:${next.turnNo}`,
      kind: "turn",
      player: next.turn,
      turnNo: next.turnNo,
      name: next.players[next.turn].name,
    });
  return effects;
}

type Point = { x: number; y: number };
type Geometry = {
  cards: Map<string, Point>;
  decks: (Point | null)[];
  hands: (Point | null)[];
  center: Point;
};
type Flight = {
  id: string;
  from: Point;
  to: Point;
  card?: Card;
  delay: number;
  label: string;
  kind: "draw" | "play";
};
type CoinEffect = Extract<BattleEffect, { kind: "coin" }>;
type TurnEffect = Extract<BattleEffect, { kind: "turn" }>;
type Impact = Extract<BattleEffect, { kind: "hit" }> & { position: Point };
const center = (element: Element | null): Point | null => {
  if (!element) return null;
  const r = element.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
function geometry(): Geometry {
  const cards = new Map<string, Point>();
  document.querySelectorAll("[data-card-id]").forEach((e) => {
    const point = center(e);
    if (point) cards.set(e.getAttribute("data-card-id")!, point);
  });
  return {
    cards,
    decks: [0, 1].map((s) =>
      center(document.querySelector(`[data-deck-seat="${s}"]`)),
    ),
    hands: [0, 1].map((s) =>
      center(document.querySelector(`[data-hand-seat="${s}"]`)),
    ),
    center: center(document.querySelector(".table-divider")) ?? {
      x: innerWidth / 2,
      y: innerHeight / 2,
    },
  };
}

export function BattleEffects({ game, seat }: { game: GameView; seat: Seat }) {
  const previous = useRef<{ game: GameView; geometry: Geometry } | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [flights, setFlights] = useState<Flight[]>([]),
    [impacts, setImpacts] = useState<Impact[]>([]),
    [coins, setCoins] = useState<CoinEffect[]>([]),
    [turnNotice, setTurnNotice] = useState<TurnEffect | null>(null),
    [landedCoin, setLandedCoin] = useState<string | null>(null);
  const [reduced, setReduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const coin = coins[0];
  const landed = !!coin && landedCoin === coin.id;
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );
  useLayoutEffect(() => {
    const before = previous.current,
      positions = geometry();
    if (
      before &&
      before.game.id === game.id &&
      game.version < before.game.version
    )
      return;
    previous.current = { game, geometry: positions };
    if (!before || before.game.id !== game.id) {
      setFlights([]);
      setImpacts([]);
      setCoins([]);
      setTurnNotice(null);
      return;
    }
    if (document.hidden) return;
    const effects = collectBattleEffects(before.game, game, seat),
      incoming: Flight[] = [],
      hits: Impact[] = [];
    for (const effect of effects) {
      if (effect.kind === "coin" || effect.kind === "turn") continue;
      if (effect.kind === "hit") {
        const target = document.querySelector(
          `[data-pokemon-id="${CSS.escape(effect.target)}"]`,
        );
        const position =
          center(target) ?? before.geometry.cards.get(effect.card.uid);
        if (position) hits.push({ ...effect, position });
        if (target && !reduced)
          target.animate(
            [
              { transform: "translateX(0)", filter: "brightness(1)" },
              {
                transform: "translateX(-7px)",
                filter: "sepia(1) saturate(5) hue-rotate(310deg)",
              },
              { transform: "translateX(6px)", filter: "brightness(1.3)" },
              { transform: "translateX(-4px)", filter: "brightness(1)" },
              { transform: "translateX(0)", filter: "brightness(1)" },
            ],
            { duration: effectDuration(320), easing: "ease-out" },
          );
        continue;
      }
      if (effect.kind === "draw") {
        const from = positions.decks[effect.player],
          to = positions.hands[effect.player];
        if (from && to && !reduced)
          for (let i = 0; i < Math.min(3, effect.count); i++)
            incoming.push({
              id: `${effect.id}:${i}`,
              from,
              to,
              delay: i * effectDuration(75),
              label: `手牌 +${effect.count}`,
              kind: "draw",
            });
        for (const card of effect.cards) {
          const element = document.querySelector(
            `[data-card-id="${CSS.escape(card.uid)}"]`,
          );
          if (element && !reduced)
            element.animate(
              [
                { opacity: 0, transform: "translateY(24px) rotate(4deg)" },
                { opacity: 1, transform: "translateY(0) rotate(0)" },
              ],
              {
                duration: effectDuration(380),
                delay: effectDuration(220),
                fill: "backwards",
                easing: "cubic-bezier(.2,.8,.2,1)",
              },
            );
        }
      } else {
        const target = effect.target
          ? document.querySelector(
              `[data-pokemon-id="${CSS.escape(effect.target)}"]`,
            )
          : null;
        const to = center(target) ?? positions.center,
          from =
            before.geometry.cards.get(effect.card.uid) ??
            before.geometry.hands[effect.player] ??
            positions.center;
        incoming.push({
          id: effect.id,
          kind: "play",
          from: reduced ? to : from,
          to,
          card: effect.card,
          delay: 0,
          label: `${effect.label} · ${def(effect.card).name}`,
        });
        if (target && !reduced)
          target.animate(
            [
              { boxShadow: "0 0 0 0px #d9b65b00", filter: "brightness(1)" },
              { boxShadow: "0 0 0 9px #d9b65b70", filter: "brightness(1.25)" },
              { boxShadow: "0 0 0 20px #d9b65b00", filter: "brightness(1)" },
            ],
            { duration: 700, easing: "ease-out" },
          );
      }
    }
    if (incoming.length) {
      setFlights((old) => [...old, ...incoming].slice(-14));
      for (const kind of ["draw", "play"] as const) {
        const ids = new Set(
          incoming.filter((f) => f.kind === kind).map((f) => f.id),
        );
        if (!ids.size) continue;
        const timer = setTimeout(
          () => {
            setFlights((old) => old.filter((f) => !ids.has(f.id)));
            timers.current.delete(timer);
          },
          kind === "play" ? 1100 : effectDuration(1100),
        );
        timers.current.add(timer);
      }
    }
    if (hits.length) {
      setImpacts((old) => [...old, ...hits].slice(-12));
      const ids = new Set(hits.map((hit) => hit.id));
      const timer = setTimeout(() => {
        setImpacts((old) => old.filter((hit) => !ids.has(hit.id)));
        timers.current.delete(timer);
      }, effectDuration(1000));
      timers.current.add(timer);
    }
    const flips = effects.filter((e): e is CoinEffect => e.kind === "coin");
    if (flips.length) setCoins((old) => [...old, ...flips]);
    const nextTurn = effects.findLast(
      (e): e is TurnEffect => e.kind === "turn",
    );
    if (nextTurn) setTurnNotice(nextTurn);
  }, [game, seat, reduced]);
  useEffect(() => {
    if (!coin) return;
    const land = setTimeout(
      () => setLandedCoin(coin.id),
      reduced ? 20 : effectDuration(950),
    );
    const next = setTimeout(
      () => setCoins((old) => old.slice(1)),
      reduced ? 500 : effectDuration(1600),
    );
    return () => {
      clearTimeout(land);
      clearTimeout(next);
    };
  }, [coin?.id, reduced]);
  useEffect(() => {
    if (!turnNotice || coins.length || impacts.length) return;
    const timer = setTimeout(
      () =>
        setTurnNotice((current) =>
          current?.id === turnNotice.id ? null : current,
        ),
      reduced ? 1200 : effectDuration(1900),
    );
    return () => clearTimeout(timer);
  }, [turnNotice?.id, coins.length, impacts.length, reduced]);
  return (
    <div
      className="battle-effects"
      aria-label="对战特效"
      style={{ "--effect-time-scale": EFFECT_TIME_SCALE } as CSSProperties}
    >
      {impacts.map((hit) => (
        <div
          key={hit.id}
          className="hit-impact"
          data-target={hit.target}
          style={{ left: hit.position.x, top: hit.position.y }}
          role="status"
          aria-label={`${def(hit.card).name}${hit.amount === null ? " 昏厥" : ` 受到 ${hit.amount} 伤害`}`}
        >
          <span className="hit-burst" aria-hidden="true" />
          <b className="damage-number" aria-hidden="true">
            {hit.amount === null ? "昏厥" : `−${hit.amount}`}
          </b>
        </div>
      ))}
      {turnNotice &&
        !coin &&
        !impacts.length &&
        game.phase === "playing" &&
        turnNotice.turnNo === game.turnNo &&
        turnNotice.player === game.turn && (
          <div
            key={turnNotice.id}
            className={`turn-notice ${turnNotice.player === seat ? "your-turn" : "their-turn"}`}
            data-turn={turnNotice.turnNo}
            role="status"
            aria-live={turnNotice.player === seat ? "assertive" : "polite"}
          >
            <span className="turn-notice-icon" aria-hidden="true">
              {turnNotice.player === seat ? "↓" : "↑"}
            </span>
            <div>
              <small>
                第 {turnNotice.turnNo} 回合 ·{" "}
                {turnNotice.player === seat ? "准备行动" : "回合交接"}
              </small>
              <h2>{turnNotice.player === seat ? "你的回合" : "对手回合"}</h2>
              <p>
                {turnNotice.player === seat
                  ? "轮到你了，选择卡牌开始行动！"
                  : `${turnNotice.name} 开始行动，请等待对手。`}
              </p>
            </div>
            <span className="turn-notice-streak" aria-hidden="true" />
          </div>
        )}
      {flights.map((f) => (
        <div
          key={f.id}
          className={`card-flight ${f.kind}-flight`}
          style={
            {
              left: f.from.x,
              top: f.from.y,
              "--flight-x": `${f.to.x - f.from.x}px`,
              "--flight-y": `${f.to.y - f.from.y}px`,
              animationDelay: `${f.delay}ms`,
            } as CSSProperties
          }
        >
          <div className={`flight-card ${f.card ? "" : "show-back"}`}>
            {f.card ? (
              <img
                src={def(f.card).image}
                alt={def(f.card).name}
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <CardBack />
            )}
          </div>
          <span className="flight-label">{f.label}</span>
        </div>
      ))}
      {coin && (
        <CoinPresentation
          key={coin.id}
          id={coin.id}
          result={coin.result}
          landed={landed}
          caption={coins.length > 1 ? `还有 ${coins.length - 1} 次抛掷` : " "}
        />
      )}
    </div>
  );
}

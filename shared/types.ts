export type Seat = 0 | 1;
export type DeckId =
  | "mewtwo"
  | "dragonite"
  | "camerupt"
  | "sinistcha"
  | "espeon30"
  | "umbreon30"
  | "ragingbolt"
  | "dragapult"
  | "gholdengo"
  | "cynthiaKaxia"
  | "dragapultDusknoir";
export interface Attack {
  name: string;
  text: string;
  cost: string[];
  damage: string;
}
export interface CardDef {
  id: string;
  number: string;
  name: string;
  set: string;
  mark: string;
  kind: "pokemon" | "trainer" | "energy";
  type?: string;
  hp?: number;
  stage?: number;
  weakness?: string | null;
  resistance?: string | null;
  retreat?: number;
  prizes?: number;
  tera?: boolean;
  ancient?: boolean;
  stadium?: boolean;
  evolvesFrom?: string | null;
  attacks?: Attack[];
  abilities?: { name: string; text: string }[];
  supporter?: boolean;
  tool?: boolean;
  special?: boolean;
  ruleId?: string;
  aceSpec?: boolean;
  text: string;
  image: string;
  sourceImage: string;
}
export interface Card {
  uid: string;
  def: string;
}
export interface Pokemon {
  uid: string;
  cards: Card[];
  energy: Card[];
  damage: number;
  entered: number;
  evolved: number;
  abilityTurn?: number;
  blockedTurn?: number;
  blockedAttack?: { index: number; turn: number };
  trappedTurn?: number;
  conditions: ("poison" | "burn" | "sleep" | "paralyzed" | "confused")[];
  paralyzedOn?: number;
  protectedTurn?: number;
  attackDamageTurn?: number;
  tools?: Card[];
}
export interface CustomDeck {
  name: string;
  cards: [string, number][];
}
export interface Player {
  customDeck?: CustomDeck;
  name: string;
  deckId: DeckId;
  deck: Card[];
  hand: Card[];
  discard: Card[];
  prizes: Card[];
  active: Pokemon | null;
  bench: Pokemon[];
  setupDone: boolean;
  mulligans: number;
  turns: number;
  attached: boolean;
  supporter: boolean;
  retreated: boolean;
  itemLockTurn?: number;
  lastKnockoutTurn?: number;
  lastAttackKnockoutTurn?: number;
  sharedAbilities?: Record<string, number>;
}
export interface ChoiceOption {
  id: string;
  label: string;
  card?: Card;
  pokemon?: string;
}
export interface Choice {
  id: string;
  player: Seat;
  title: string;
  options: ChoiceOption[];
  min: number;
  max: number;
  effect: string;
  context: Record<string, any>;
}
export interface Game {
  id: string;
  version: number;
  phase: "first" | "setup" | "playing" | "finished";
  players: [Player, Player];
  turn: Seat;
  first: Seat;
  chooser: Seat;
  turnNo: number;
  pending: Choice | null;
  queue: Choice[];
  after: "none" | "endTurn" | "startTurn";
  log: string[];
  randomLog: { kind: string; result: number }[];
  winner: Seat | null;
  reason: string | null;
  prizeClaims: [number, number];
  suddenDeath: boolean;
  seed: number;
  stadium?: { card: Card; owner: Seat };
  stadiumPlayedTurn?: number;
  stadiumUsed?: Partial<Record<Seat, number>>;
  benchOverflowFirst?: Seat;
}
export type Action =
  | { type: "first"; first: Seat }
  | { type: "place"; card: string; position: "active" | "bench" }
  | { type: "setupDone" }
  | { type: "setupReturn"; target: string }
  | { type: "setupReset" }
  | { type: "setupEdit" }
  | { type: "evolve"; card: string; target: string }
  | { type: "attach"; card: string; target: string }
  | { type: "trainer"; card: string }
  | { type: "ability"; target: string }
  | { type: "attack"; index: number }
  | { type: "retreat" }
  | { type: "stadium" }
  | { type: "end" }
  | { type: "choose"; choiceId: string; ids: string[] }
  | { type: "concede" };
export interface Command {
  commandId: string;
  gameId: string;
  expectedVersion: number;
  action: Action;
}
export interface PlayerView extends Omit<
  Player,
  "deck" | "hand" | "prizes" | "customDeck"
> {
  deckCount: number;
  deckName?: string;
  handCount: number;
  prizeCount: number;
  hand: Card[];
  prizeSlots: string[];
}
export interface GameView {
  id: string;
  version: number;
  phase: Game["phase"];
  players: [PlayerView, PlayerView];
  turn: Seat;
  first: Seat;
  chooser: Seat;
  turnNo: number;
  pending:
    | (Omit<Choice, "effect" | "context"> & {
        preview?: Card[];
        allocation?: { total: number };
      })
    | null;
  waitingFor: Seat | null;
  log: string[];
  winner: Seat | null;
  reason: string | null;
  legal: Action[];
  stadium?: Game["stadium"];
}
export interface RoomView {
  code: string;
  seat: Seat;
  seats: {
    name: string;
    deckId: DeckId;
    deckName?: string;
    ready: boolean;
    connected: boolean;
    disconnectedAt: number | null;
  }[];
  game: GameView | null;
  paused: boolean;
  pauseReason: string | null;
  serverTime: number;
}
export interface Reply {
  ok: boolean;
  error?: string;
  token?: string;
  room?: RoomView;
}

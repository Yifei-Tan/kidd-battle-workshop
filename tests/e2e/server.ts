import { fixture, card, pokemon } from "../helpers";
import { TOOL_TOKENS } from "./tokens";
import { startServer } from "../../server/index";
import { MASTER_TOKENS, masterGame } from "./master-fixture";
import { MASTER_WIDE_TOKENS } from "./tokens";
import { drawnEvolutionGame, EVOLUTION_TOKENS } from "./evolution-fixture";
import {
  effectsGame,
  damageGame,
  cameruptGame,
  openingGame,
} from "./evolution-fixture";
import {
  EFFECT_TOKENS,
  DAMAGE_TOKENS,
  CAMERUPT_TOKENS,
  OPENING_TOKENS,
} from "./tokens";

// Test-only server, isolated from the user's SQLite file. No fixture endpoint is exposed.
const server = await startServer({ dbPath: ":memory:" });
const masterToken = server.rooms.create("大师甲");
server.rooms.join(server.rooms.locate(masterToken).room.code, "大师乙");
const masterRoom = structuredClone(server.rooms.locate(masterToken).room);
masterRoom.seats.forEach((seat, i) => {
  seat.token = MASTER_TOKENS[i];
  seat.deckId = i === 0 ? "ragingbolt" : "dragapult";
});
masterRoom.game = masterGame();
server.rooms.commit(masterRoom, "master-fixture", {});
const wideToken = server.rooms.create("大师甲");
server.rooms.join(server.rooms.locate(wideToken).room.code, "大师乙");
const wideRoom = structuredClone(server.rooms.locate(wideToken).room);
wideRoom.seats.forEach((seat, i) => {
  seat.token = MASTER_WIDE_TOKENS[i];
  seat.deckId = i === 0 ? "ragingbolt" : "dragapult";
});
wideRoom.game = masterGame(true);
server.rooms.commit(wideRoom, "master-wide-fixture", {});
const token = server.rooms.create("回归甲");
const room = server.rooms.locate(token).room;
server.rooms.join(room.code, "回归乙");
const seeded = structuredClone(server.rooms.locate(token).room);
seeded.seats.forEach((seat, i) => {
  seat.token = EVOLUTION_TOKENS[i];
  seat.ready = false;
});
seeded.game = drawnEvolutionGame();
server.rooms.commit(seeded, "regression-fixture", {});
const fxToken = server.rooms.create("回归甲");
const fxCode = server.rooms.locate(fxToken).room.code;
server.rooms.join(fxCode, "回归乙");
const fxRoom = structuredClone(server.rooms.locate(fxToken).room);
fxRoom.seats.forEach((seat, i) => (seat.token = EFFECT_TOKENS[i]));
fxRoom.game = effectsGame();
server.rooms.commit(fxRoom, "effects-fixture", {});
const hitToken = server.rooms.create("回归甲");
server.rooms.join(server.rooms.locate(hitToken).room.code, "回归乙");
const hitRoom = structuredClone(server.rooms.locate(hitToken).room);
hitRoom.seats.forEach((seat, i) => (seat.token = DAMAGE_TOKENS[i]));
hitRoom.game = damageGame();
server.rooms.commit(hitRoom, "damage-fixture", {});
const fireToken = server.rooms.create("喷火甲");
server.rooms.join(server.rooms.locate(fireToken).room.code, "喷火乙");
const fireRoom = structuredClone(server.rooms.locate(fireToken).room);
fireRoom.seats.forEach((seat, i) => (seat.token = CAMERUPT_TOKENS[i]));
fireRoom.seats[0].deckId = "camerupt";
fireRoom.game = cameruptGame();
server.rooms.commit(fireRoom, "camerupt-fixture", {});
for (const chooser of [0, 1] as const) {
  const firstToken = server.rooms.create("开局甲");
  server.rooms.join(server.rooms.locate(firstToken).room.code, "开局乙");
  const firstRoom = structuredClone(server.rooms.locate(firstToken).room);
  firstRoom.seats.forEach(
    (seat, i) => (seat.token = OPENING_TOKENS[chooser][i]),
  );
  firstRoom.game = openingGame(chooser);
  server.rooms.commit(firstRoom, "opening-fixture", {});
}
const toolToken = server.rooms.create("道具甲");
server.rooms.join(server.rooms.locate(toolToken).room.code, "道具乙");
const toolRoom = structuredClone(server.rooms.locate(toolToken).room);
toolRoom.seats.forEach((seat, i) => (seat.token = TOOL_TOKENS[i]));
const toolGame = fixture();
toolGame.players[0].active = pokemon("kx-CSV10C-004");
toolGame.players[0].active.conditions = ["poison"];
toolGame.players[0].hand = [card("kx-CSV5C-119")];
toolRoom.game = toolGame;
server.rooms.commit(toolRoom, "tool-fixture", {});
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  void server.stop().then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

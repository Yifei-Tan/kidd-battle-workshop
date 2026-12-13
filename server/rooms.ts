import { validateCustomDeck } from "../shared/custom-deck";
import type { CustomDeck } from "../shared/types";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { applyAction, createGame, other, projectGame } from "../shared/engine";
import type { Command, DeckId, Game, RoomView, Seat } from "../shared/types";
import { Store } from "./store";
export interface RoomSeat {
  name: string;
  token: string;
  deckId: DeckId;
  customDeck?: CustomDeck;
  ready: boolean;
  disconnectedAt: number | null;
}
export interface Room {
  code: string;
  seats: RoomSeat[];
  game: Game | null;
  lastSeen: number;
}
export class Rooms {
  rooms = new Map<string, Room>();
  connections = new Map<string, Set<string>>();
  failed = new Set<string>();
  constructor(
    public store: Store,
    public now = () => Date.now(),
  ) {
    for (const room of store.load<Room>()) {
      for (const s of room.seats)
        if (s.disconnectedAt === null) s.disconnectedAt = room.lastSeen;
      this.rooms.set(room.code, room);
    }
  }
  connected(token: string) {
    return !!this.connections.get(token)?.size;
  }
  locate(token: string) {
    for (const room of this.rooms.values()) {
      const seat = room.seats.findIndex((s) => s.token === token);
      if (seat >= 0) return { room, seat: seat as Seat };
    }
    throw Error("会话无效，请重新进入房间");
  }
  commit(
    room: Room,
    kind: string,
    payload: unknown,
    receipt?: { token: string; command: string; game: string },
  ) {
    if (this.failed.has(room.code))
      throw Error("存储异常，对局已暂停；请检查服务器后重启");
    room.lastSeen = this.now();
    try {
      this.store.save(room, kind, payload, receipt);
      this.rooms.set(room.code, room);
    } catch (e) {
      this.failed.add(room.code);
      console.error("Room persistence failed", room.code, e);
      throw Error("保存失败，对局已暂停，操作未确认成功");
    }
  }
  create(name: string) {
    let code: string;
    do {
      code = Array.from(
        { length: 6 },
        () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[randomInt(32)],
      ).join("");
    } while (this.rooms.has(code));
    const token = randomBytes(32).toString("hex");
    const room: Room = {
      code,
      seats: [
        {
          name,
          token,
          deckId: "mewtwo",
          ready: false,
          disconnectedAt: this.now(),
        },
      ],
      game: null,
      lastSeen: this.now(),
    };
    this.commit(room, "create", {});
    return token;
  }
  join(code: string, name: string) {
    const current = this.rooms.get(code);
    if (!current) throw Error("房间不存在");
    if (current.seats.length >= 2) throw Error("房间已满");
    if (current.game) throw Error("对局已经开始");
    const room = structuredClone(current);
    const token = randomBytes(32).toString("hex");
    room.seats.push({
      name,
      token,
      deckId: "dragonite",
      ready: false,
      disconnectedAt: this.now(),
    });
    room.seats.forEach((s) => (s.ready = false));
    this.commit(room, "join", {});
    return token;
  }
  connect(token: string, socketId: string) {
    this.tick();
    const { room: current } = this.locate(token);
    const room = structuredClone(current);
    const s = room.seats.find((s) => s.token === token)!;
    s.disconnectedAt = null;
    this.commit(room, "connect", {});
    let set = this.connections.get(token);
    if (!set) {
      set = new Set();
      this.connections.set(token, set);
    }
    set.add(socketId);
    return room.code;
  }
  disconnect(token: string, socketId: string) {
    const set = this.connections.get(token);
    set?.delete(socketId);
    if (set?.size) return;
    this.connections.delete(token);
    const { room: current, seat } = this.locate(token);
    const room = structuredClone(current);
    room.seats[seat].disconnectedAt = this.now();
    this.commit(room, "disconnect", {});
  }
  view(token: string): RoomView {
    const { room, seat } = this.locate(token);
    return {
      code: room.code,
      seat,
      seats: room.seats.map((s) => ({
        name: s.name,
        deckId: s.deckId,
        deckName: s.customDeck?.name,
        ready: s.ready,
        connected: this.connected(s.token),
        disconnectedAt: s.disconnectedAt,
      })),
      game: room.game ? projectGame(room.game, seat) : null,
      paused:
        this.failed.has(room.code) ||
        (!!room.game &&
          room.game.phase !== "finished" &&
          room.seats.some((s) => !this.connected(s.token))),
      pauseReason: this.failed.has(room.code)
        ? "存储异常，对局已暂停；请检查服务器后重启"
        : room.seats.some((s) => !this.connected(s.token))
          ? "等待玩家重连（单方掉线保留 180 秒）"
          : null,
      serverTime: this.now(),
    };
  }
  selectDeck(token: string, deckId: DeckId) {
    const { room: current, seat } = this.locate(token);
    if (current.game) throw Error("对局中不能更换卡组");
    const room = structuredClone(current);
    delete room.seats[seat].customDeck;
    room.seats[seat].deckId = deckId;
    room.seats[seat].ready = false;
    this.commit(room, "deck", { seat, deckId });
  }
  selectCustomDeck(token: string, value: unknown) {
    const deck = validateCustomDeck(value);
    const { room: current, seat } = this.locate(token);
    if (current.game) throw Error("对局中不能更换卡组");
    const room = structuredClone(current);
    room.seats[seat].customDeck = deck;
    room.seats[seat].ready = false;
    this.commit(room, "customDeck", { seat });
  }
  ready(token: string, ready: boolean) {
    const { room: current, seat } = this.locate(token);
    if (current.game) throw Error("对局已开始");
    const room = structuredClone(current);
    room.seats[seat].ready = ready;
    if (
      room.seats.length === 2 &&
      room.seats.every((s) => s.ready && this.connected(s.token))
    )
      room.game = createGame(
        randomUUID(),
        [room.seats[0].name, room.seats[1].name],
        [room.seats[0].deckId, room.seats[1].deckId],
        randomInt(0x100000000),
        false,
        [room.seats[0].customDeck, room.seats[1].customDeck],
      );
    this.commit(room, "ready", { seat, ready });
  }
  command(token: string, command: Command) {
    const { room: current, seat } = this.locate(token);
    if (this.store.seen(current.code, token, command.commandId, command.gameId))
      return;
    if (!current.game || current.game.id !== command.gameId)
      throw Error("对局已过期，请使用当前对局");
    if (current.game.version !== command.expectedVersion)
      throw Error("场面已更新，请按最新状态操作");
    if (current.seats.some((s) => !this.connected(s.token)))
      throw Error("对手掉线，对局已暂停");
    const room = structuredClone(current);
    room.game = applyAction(current.game, seat, command.action);
    if (room.game.phase === "finished")
      room.seats.forEach((s) => (s.ready = false));
    this.commit(
      room,
      "command",
      { seat, command },
      { token, command: command.commandId, game: command.gameId },
    );
  }
  rematch(token: string) {
    const { room: current, seat } = this.locate(token);
    if (current.game?.phase !== "finished") throw Error("请等待对局结束");
    const room = structuredClone(current);
    room.seats[seat].ready = true;
    if (
      room.seats.every((s) => s.ready) &&
      room.seats.every((s) => this.connected(s.token))
    ) {
      room.game = null;
      room.seats.forEach((s) => (s.ready = false));
    }
    this.commit(room, "rematch", { seat });
  }
  leave(token: string) {
    const { room: current } = this.locate(token);
    if (current.game && current.game.phase !== "finished")
      throw Error("请先认输或完成对局");
    const room = structuredClone(current);
    room.seats = room.seats.filter((s) => s.token !== token);
    room.seats.forEach((s) => (s.ready = false));
    room.game = null;
    this.commit(room, "leave", {});
  }
  tick() {
    const changed: string[] = [];
    for (const current of this.rooms.values()) {
      if (
        this.failed.has(current.code) ||
        !current.game ||
        current.game.phase === "finished"
      )
        continue;
      const offline = current.seats.map((s) => !this.connected(s.token));
      const time = this.now();
      let winner: Seat | null | undefined,
        reason = "";
      if (
        offline.every(Boolean) &&
        current.seats.every(
          (s) => s.disconnectedAt !== null && time - s.disconnectedAt >= 600000,
        )
      ) {
        winner = null;
        reason = "双方掉线超过 10 分钟，对局未完成";
      } else if (offline.filter(Boolean).length === 1) {
        const seat = offline[0] ? 0 : 1;
        if (time - (current.seats[seat].disconnectedAt ?? time) >= 180000) {
          winner = other(seat);
          reason = `${current.seats[seat].name} 掉线超过 180 秒`;
        }
      }
      if (winner !== undefined) {
        const room = structuredClone(current);
        room.game!.phase = "finished";
        room.game!.winner = winner;
        room.game!.reason = reason;
        room.game!.pending = null;
        room.game!.queue = [];
        room.game!.after = "none";
        room.game!.version++;
        room.game!.log.push(reason);
        room.seats.forEach((s) => (s.ready = false));
        this.commit(room, "timeout", { winner, reason });
        changed.push(room.code);
      } else if (
        current.seats.some((s) => this.connected(s.token)) &&
        time - current.lastSeen >= 10000
      ) {
        const room = structuredClone(current);
        this.commit(room, "heartbeat", {});
      }
    }
    return changed;
  }
  shutdown() {
    for (const current of this.rooms.values()) {
      if (this.failed.has(current.code)) continue;
      const room = structuredClone(current);
      for (const s of room.seats)
        if (this.connected(s.token)) s.disconnectedAt = this.now();
      this.commit(room, "shutdown", {});
    }
    this.connections.clear();
  }
}

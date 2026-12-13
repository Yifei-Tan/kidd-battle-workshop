import { describe, it, expect } from "vitest";
import { Rooms } from "../server/rooms";
import { Store } from "../server/store";
import { def } from "../shared/catalog";
import type { Command, Seat } from "../shared/types";
function fixture() {
  let now = 1000000;
  const store = new Store(":memory:"),
    rooms = new Rooms(store, () => now);
  const a = rooms.create("甲"),
    code = rooms.locate(a).room.code,
    b = rooms.join(code, "乙");
  rooms.connect(a, "sa");
  rooms.connect(b, "sb");
  rooms.ready(a, true);
  rooms.ready(b, true);
  const command = (
    seat: Seat,
    action: Command["action"],
    id = String(Math.random()),
  ) => {
    const g = rooms.locate(a).room.game!;
    rooms.command(seat === 0 ? a : b, {
      commandId: id,
      gameId: g.id,
      expectedVersion: g.version,
      action,
    });
  };
  return {
    rooms,
    store,
    a,
    b,
    code,
    command,
    advance: (ms: number) => (now += ms),
  };
}
describe("room service and durability", () => {
  it("limits rooms to two and locks decks after start", () => {
    const f = fixture();
    expect(() => f.rooms.join(f.code, "丙")).toThrow("已满");
    expect(() => f.rooms.selectDeck(f.a, "dragonite")).toThrow("不能");
    expect(f.rooms.view(f.a).seat).toBe(0);
    expect(f.rooms.view(f.b).seat).toBe(1);
    f.store.close();
  });
  it("requires both players to ready and invalidates ready on deck change", () => {
    const store = new Store(":memory:"),
      rooms = new Rooms(store);
    const a = rooms.create("甲"),
      code = rooms.locate(a).room.code;
    rooms.connect(a, "a");
    rooms.ready(a, true);
    expect(rooms.view(a).game).toBeNull();
    rooms.selectDeck(a, "dragonite");
    expect(rooms.view(a).seats[0].ready).toBe(false);
    store.close();
  });
  it("idempotently acknowledges repeated commands and rejects stale versions/game IDs", () => {
    const f = fixture(),
      g = f.rooms.locate(f.a).room.game!;
    const c: Command = {
        commandId: "one",
        gameId: g.id,
        expectedVersion: g.version,
        action: { type: "first", first: 0 },
      },
      token = g.chooser === 0 ? f.a : f.b;
    f.rooms.command(token, c);
    const snapshot = structuredClone(f.rooms.locate(f.a).room);
    f.rooms.command(token, c);
    expect(f.rooms.locate(f.a).room).toEqual(snapshot);
    expect(() => f.rooms.command(token, { ...c, commandId: "two" })).toThrow(
      "更新",
    );
    expect(() =>
      f.rooms.command(token, { ...c, commandId: "three", gameId: "other" }),
    ).toThrow("过期");
    f.store.close();
  });
  it("pauses on disconnect, supports another tab, reconnects the same seat, and awards timeout", () => {
    const f = fixture();
    f.rooms.connect(f.a, "second-tab");
    f.rooms.disconnect(f.a, "sa");
    expect(f.rooms.view(f.a).paused).toBe(false);
    f.rooms.disconnect(f.a, "second-tab");
    expect(f.rooms.view(f.b).paused).toBe(true);
    expect(() => f.command(1, { type: "end" })).toThrow("暂停");
    f.advance(179999);
    expect(f.rooms.tick()).toEqual([]);
    f.rooms.connect(f.a, "new-socket");
    expect(f.rooms.view(f.a).seat).toBe(0);
    expect(f.rooms.view(f.b).paused).toBe(false);
    f.rooms.disconnect(f.a, "new-socket");
    f.advance(180000);
    f.rooms.tick();
    expect(f.rooms.view(f.b).game!.winner).toBe(1);
    expect(f.rooms.view(f.b).game!.phase).toBe("finished");
    f.store.close();
  });
  it("abandons only after both players have been offline ten minutes", () => {
    const f = fixture();
    f.rooms.disconnect(f.a, "sa");
    f.advance(30000);
    f.rooms.disconnect(f.b, "sb");
    f.advance(599999);
    f.rooms.tick();
    expect(f.rooms.view(f.a).game!.phase).not.toBe("finished");
    f.advance(1);
    f.rooms.tick();
    expect(f.rooms.view(f.a).game!.winner).toBeNull();
    expect(f.rooms.view(f.a).game!.reason).toContain("10 分钟");
    f.store.close();
  });
  it("restores a pending selection and command receipt from SQLite after service restart", () => {
    const f = fixture();
    let g = f.rooms.locate(f.a).room.game!;
    f.command(g.chooser, { type: "first", first: 0 });
    for (const seat of [0, 1] as Seat[]) {
      g = f.rooms.locate(f.a).room.game!;
      const c = g.players[seat].hand.find((c) => def(c).stage === 0)!;
      f.command(seat, { type: "place", card: c.uid, position: "active" });
      f.command(seat, { type: "setupDone" });
    }
    const before = structuredClone(f.rooms.locate(f.a).room.game);
    f.rooms.shutdown();
    const restarted = new Rooms(f.store, f.rooms.now);
    restarted.connect(f.a, "restored-a");
    restarted.connect(f.b, "restored-b");
    expect(restarted.locate(f.a).room.game).toEqual(before);
    const current = restarted.locate(f.a).room.game!;
    const seat = current.pending?.player ?? current.turn;
    const cmd: Command = {
      commandId: "persisted",
      gameId: current.id,
      expectedVersion: current.version,
      action: current.pending
        ? {
            type: "choose",
            choiceId: current.pending.id,
            ids: current.pending.options
              .slice(0, current.pending.min)
              .map((o) => o.id),
          }
        : { type: "end" },
    };
    restarted.command(seat === 0 ? f.a : f.b, cmd);
    const again = new Rooms(f.store, f.rooms.now);
    again.command(seat === 0 ? f.a : f.b, cmd);
    expect(again.locate(f.a).room.game!.version).toBe(current.version + 1);
    f.store.close();
  });
  it("restores persisted disconnect deadlines after a restart", () => {
    const f = fixture();
    f.rooms.disconnect(f.a, "sa");
    f.advance(170000);
    const restarted = new Rooms(f.store, () => 1180000);
    restarted.connect(f.b, "new");
    restarted.tick();
    expect(restarted.view(f.b).game!.phase).toBe("finished");
    f.store.close();
  });
  it("does not advance state after a failed save and freezes further writes", () => {
    const f = fixture(),
      before = structuredClone(f.rooms.locate(f.a).room);
    f.store.save = () => {
      throw Error("disk full");
    };
    const g = before.game!;
    expect(() => f.command(g.chooser, { type: "first", first: 0 })).toThrow(
      "保存失败",
    );
    expect(f.rooms.locate(f.a).room).toEqual(before);
    expect(f.rooms.view(f.b).paused).toBe(true);
    expect(() => f.command(g.chooser, { type: "first", first: 0 })).toThrow(
      "存储异常",
    );
    f.store.close();
  });
  it("rematch requires both players and returns to unlocked deck selection", () => {
    const f = fixture();
    f.command(0, { type: "concede" });
    f.rooms.rematch(f.a);
    expect(f.rooms.view(f.a).game!.phase).toBe("finished");
    f.rooms.rematch(f.b);
    expect(f.rooms.view(f.a).game).toBeNull();
    f.rooms.selectDeck(f.a, "dragonite");
    f.rooms.ready(f.a, true);
    f.rooms.ready(f.b, true);
    expect(
      f.rooms.view(f.a).game!.players.every((p) => p.deckId === "dragonite"),
    ).toBe(true);
    f.store.close();
  });
});

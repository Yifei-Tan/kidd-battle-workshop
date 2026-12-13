import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../server/store";
import { Rooms } from "../server/rooms";
import { applyAction } from "../shared/engine";
import { card, fixture } from "./helpers";
it("closes and reopens a real SQLite file with the pending choice and dedup receipt intact", () => {
  const dir = mkdtempSync(join(tmpdir(), "ptcg-storage-")),
    path = join(dir, "game.sqlite");
  let store: Store | undefined;
  try {
    store = new Store(path);
    const rooms = new Rooms(store),
      a = rooms.create("甲"),
      code = rooms.locate(a).room.code,
      b = rooms.join(code, "乙");
    rooms.connect(a, "a");
    rooms.connect(b, "b");
    const state = fixture();
    state.players[0].hand = [card("042"), card("PSY"), card("PSY")];
    const r = structuredClone(rooms.locate(a).room);
    r.game = state;
    rooms.commit(r, "test-fixture", {});
    const cmd = {
      commandId: "saved-command",
      gameId: state.id,
      expectedVersion: state.version,
      action: { type: "trainer" as const, card: state.players[0].hand[0].uid },
    };
    rooms.command(a, cmd);
    const expected = structuredClone(rooms.locate(a).room.game);
    rooms.shutdown();
    store.close();
    store = new Store(path);
    const resumed = new Rooms(store);
    resumed.connect(a, "new-a");
    resumed.connect(b, "new-b");
    expect(resumed.locate(a).room.game).toEqual(expected);
    resumed.command(a, cmd);
    expect(resumed.locate(a).room.game).toEqual(expected);
    const g = expected!;
    const ids = g.pending!.options.map((o) => o.id),
      action = { type: "choose" as const, choiceId: g.pending!.id, ids };
    resumed.command(a, {
      commandId: "next",
      gameId: g.id,
      expectedVersion: g.version,
      action,
    });
    expect(resumed.locate(a).room.game).toEqual(applyAction(g, 0, action));
    expect(() =>
      store!.seen(code, a, "saved-command", "different-game"),
    ).toThrow("另一局");
    expect(resumed.failed.size).toBe(0);
  } finally {
    store?.close();
    if (
      !resolve(dir).startsWith(resolve(tmpdir()) + "\\ptcg-storage-") &&
      !resolve(dir).startsWith(resolve(tmpdir()) + "/ptcg-storage-")
    )
      throw Error("Unexpected cleanup path");
    rmSync(dir, { recursive: true, force: true });
  }
});

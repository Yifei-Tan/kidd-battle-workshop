import { it, expect } from "vitest";
import { io, type Socket } from "socket.io-client";
import { startServer } from "../server/index";
import type { Action, DeckId, Reply, RoomView, Seat } from "../shared/types";
import { def } from "../shared/catalog";
const call = (s: Socket, method: string, payload: unknown = {}) =>
  new Promise<Reply>((resolve, reject) =>
    s
      .timeout(3000)
      .emit("rpc", { method, payload }, (err: Error, r: Reply) =>
        err ? reject(err) : resolve(r),
      ),
  );
const connect = (url: string) =>
  new Promise<Socket>((resolve) => {
    const s = io(url, { transports: ["websocket"], forceNew: true });
    s.on("connect", () => resolve(s));
  });
it("real sockets create/join/ready, reject malformed actions, hide tokens, and resume", async () => {
  const server = await startServer({
    port: 0,
    dbPath: ":memory:",
    host: "127.0.0.1",
  });
  let a: Socket | undefined, b: Socket | undefined, c: Socket | undefined;
  try {
    const url = `http://127.0.0.1:${server.port}`;
    expect((await fetch(url + "/api/health")).ok).toBe(true);
    a = await connect(url);
    b = await connect(url);
    const first = await call(a, "create", { name: "甲" });
    expect(first.ok).toBe(true);
    const second = await call(b, "join", {
      name: "乙",
      code: first.room!.code,
    });
    expect(second.ok).toBe(true);
    expect(JSON.stringify(second.room)).not.toContain(first.token!);
    expect(JSON.stringify(first.room)).not.toContain("token");
    await call(a, "ready", { ready: true });
    const ready = await call(b, "ready", { ready: true });
    expect(ready.room!.game).not.toBeNull();
    const g = ready.room!.game!;
    const malformed = await call(a, "command", {
      commandId: "test",
      gameId: g.id,
      expectedVersion: 0,
      action: { type: "first", first: 7 },
    });
    expect(malformed.ok).toBe(false);
    const otherView = await call(a, "sync");
    expect(otherView.room!.game!.players[1].hand).toEqual([]);
    a.disconnect();
    c = await connect(url);
    const resumed = await call(c, "resume", { token: first.token });
    expect(resumed.room!.seat).toBe(0);
    expect(resumed.room!.game!.id).toBe(g.id);
    expect(resumed.room!.paused).toBe(false);
    const invalid = await call(c, "resume", { token: "x" });
    expect(invalid.ok).toBe(false);
  } finally {
    a?.disconnect();
    b?.disconnect();
    c?.disconnect();
    await server.stop();
  }
}, 15000);

for (const d0 of [
  "mewtwo",
  "dragonite",
  "camerupt",
  "sinistcha",
  "espeon30",
  "umbreon30",
  "cynthiaKaxia",
  "dragapultDusknoir",
  "ragingbolt",
  "dragapult",
  "gholdengo",
] as DeckId[])
  for (const d1 of [
    "mewtwo",
    "dragonite",
    "camerupt",
    "sinistcha",
    "espeon30",
    "umbreon30",
    "cynthiaKaxia",
    "dragapultDusknoir",
    "ragingbolt",
    "dragapult",
    "gholdengo",
  ] as DeckId[])
    it(`complete socket match: ${d0} vs ${d1}`, async () => {
      const server = await startServer({
        port: 0,
        dbPath: ":memory:",
        host: "127.0.0.1",
      });
      const clients: Socket[] = [];
      try {
        const url = `http://127.0.0.1:${server.port}`;
        clients.push(await connect(url), await connect(url));
        const views: (RoomView | null)[] = [null, null];
        clients.forEach((socket, i) =>
          socket.on("state", (r: RoomView) => {
            views[i] = r;
          }),
        );
        const created = await call(clients[0], "create", { name: "甲" });
        await call(clients[1], "join", {
          name: "乙",
          code: created.room!.code,
        });
        await call(clients[0], "deck", { deckId: d0 });
        await call(clients[1], "deck", { deckId: d1 });
        await call(clients[0], "ready", { ready: true });
        await call(clients[1], "ready", { ready: true });
        let view = (await call(clients[0], "sync")).room!;
        views[0] = view;
        const perspective = async (s: Seat) => {
          if (views[s]?.game?.version === view.game!.version) return views[s]!;
          return await new Promise<RoomView>((resolve, reject) => {
            const timeout = setTimeout(() => {
              clients[s].off("state", listener);
              reject(Error("State push timed out"));
            }, 3000);
            const listener = (r: RoomView) => {
              if (r.game?.version === view.game!.version) {
                clearTimeout(timeout);
                clients[s].off("state", listener);
                resolve(r);
              }
            };
            clients[s].on("state", listener);
          });
        };
        let serial = 0;
        const sent = [0, 0];
        let windowStart = Date.now();
        const send = async (s: Seat, action: Action) => {
          if (sent[s] >= 100) {
            await new Promise((resolve) =>
              setTimeout(
                resolve,
                Math.max(0, 10100 - (Date.now() - windowStart)),
              ),
            );
            sent.fill(0);
            windowStart = Date.now();
          }
          sent[s]++;
          const g = view.game!;
          const reply = await call(clients[s], "command", {
            commandId: `match-${serial++}`,
            gameId: g.id,
            expectedVersion: g.version,
            action,
          });
          expect(reply.error).toBeUndefined();
          expect(reply.ok).toBe(true);
          view = reply.room!;
          views[s] = view;
        };
        await send(view.game!.chooser, { type: "first", first: 0 });
        for (const s of [0, 1] as Seat[]) {
          view = await perspective(s);
          const c = view.game!.players[s].hand.find((c) => def(c).stage === 0)!;
          await send(s, { type: "place", card: c.uid, position: "active" });
          await send(s, { type: "setupDone" });
        }
        for (
          let steps = 0;
          steps < 450 && view.game!.phase !== "finished";
          steps++
        ) {
          let s =
            view.game!.phase === "first"
              ? view.game!.chooser
              : view.game!.phase === "setup"
                ? view.game!.players[0].setupDone
                  ? 1
                  : 0
                : (view.game!.waitingFor ?? view.game!.turn);
          view = await perspective(s);
          const g = view.game!;
          expect(g.players[s === 0 ? 1 : 0].hand).toEqual([]);
          if (g.pending) {
            await send(s, {
              type: "choose",
              choiceId: g.pending.id,
              ids: g.pending.options.slice(0, g.pending.min).map((o) => o.id),
            });
            continue;
          }
          if (g.phase === "first") {
            await send(s, { type: "first", first: 0 });
            continue;
          }
          if (g.phase === "setup") {
            const active = g.legal.find(
              (a) => a.type === "place" && a.position === "active",
            );
            await send(s, active ?? { type: "setupDone" });
            continue;
          }
          const preference = ["evolve", "place", "attach", "attack", "end"];
          const action = preference
            .map((t) => g.legal.find((a) => a.type === t))
            .find(Boolean)!;
          expect(action).toBeTruthy();
          await send(s, action);
        }
        expect(view.game!.phase).toBe("finished");
      } finally {
        clients.forEach((c) => c.disconnect());
        await server.stop();
      }
    }, 20000);

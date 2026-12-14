import ruleIds from "../shared/ai-supported-cards.json";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { Server } from "socket.io";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { networkInterfaces } from "node:os";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { AICardJobs, installPendingAIBundle } from "./ai-cards";
import { Rooms } from "./rooms";
import { Store } from "./store";
import {
  codeSchema,
  commandSchema,
  deckSchema,
  nicknameSchema,
} from "./protocol";
import type { Reply } from "../shared/types";

await installPendingAIBundle();

export async function startServer({
  port = Number(process.env.PORT ?? 3001),
  dbPath = process.env.PTCG_DB ?? "data/ptcg.sqlite",
  host = "0.0.0.0",
} = {}) {
  const app = Fastify({ logger: false, bodyLimit: 16384 });
  const binderPath = resolve("binder/server.mjs");
  const { createBinder } = await import(pathToFileURL(binderPath).href);
  const original = resolve("../卡匣/data");
  let binder: ReturnType<typeof createBinder>;
  const binderData =
    process.env.PTCG_DATA_DIR ||
    (existsSync(resolve(original, "accounts.sqlite"))
      ? original
      : resolve("data/binder"));
  app.addHook("onClose", async () => binder?.close());
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/binder/")) return;
    binder ??= createBinder(binderData);
    reply.hijack();
    request.raw.url = request.url.slice("/binder".length);
    reply.raw.setHeader("cache-control", "no-store");
    await binder.handle(request.raw, reply.raw);
  });
  const store = new Store(dbPath);
  const rooms = new Rooms(store);
  const aiCards = new AICardJobs();
  const aiToken = randomBytes(32).toString("hex");
  const localAI = (request: {
    ip: string;
    headers: { host?: string; origin?: string; [key: string]: unknown };
  }) => {
    if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.ip))
      return false;
    try {
      const hostURL = new URL("http://" + request.headers.host);
      if (!["127.0.0.1", "localhost", "[::1]"].includes(hostURL.hostname))
        return false;
      return (
        !request.headers.origin ||
        new URL(request.headers.origin).host === hostURL.host
      );
    } catch {
      return false;
    }
  };
  app.get("/api/ai-cards", (request, reply) => {
    reply.header("cache-control", "no-store");
    if (!localAI(request))
      return reply.code(403).send({
        error: "AI实现只能在主机本机的 localhost 或 127.0.0.1 页面操作",
      });
    return { job: aiCards.job ?? null, token: aiToken };
  });
  app.post("/api/ai-cards", { bodyLimit: 512 * 1024 }, (request, reply) => {
    if (!localAI(request) || request.headers["x-ptcg-ai-token"] !== aiToken)
      return reply
        .code(403)
        .send({ error: "请在主机本机刷新页面后使用AI实现" });
    try {
      return { job: aiCards.start(request.body) };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/ai-cards/cancel", (request, reply) => {
    if (!localAI(request) || request.headers["x-ptcg-ai-token"] !== aiToken)
      return reply.code(403).send({ error: "请在主机本机操作" });
    aiCards.cancel();
    return { ok: true };
  });
  const io = new Server(app.server, { maxHttpBufferSize: 16384 });
  app.get("/api/health", () => ({ ok: true }));
  if (existsSync(resolve("dist/index.html")))
    await app.register(fastifyStatic, { root: resolve("dist") });
  const emitRoom = (code: string) => {
    for (const socket of io.sockets.sockets.values()) {
      const token = socket.data.token;
      if (!token) continue;
      try {
        if (rooms.locate(token).room.code === code)
          socket.emit("state", rooms.view(token));
      } catch {}
    }
  };
  const timer = setInterval(() => {
    try {
      for (const code of rooms.tick()) emitRoom(code);
    } catch (e) {
      console.error(e);
      for (const code of rooms.failed) emitRoom(code);
    }
  }, 1000);
  io.on("connection", (socket) => {
    socket.emit("rules", ruleIds);
    let budget = 0;
    const rateReset = setInterval(() => (budget = 0), 10000);
    socket.on("rpc", (request: unknown, ack: (r: Reply) => void) => {
      if (typeof ack !== "function") return;
      try {
        if (++budget > 120) throw Error("操作过于频繁，请稍后重试");
        const { method, payload } = z
          .object({
            method: z.enum([
              "customDeck",
              "create",
              "join",
              "resume",
              "deck",
              "ready",
              "command",
              "rematch",
              "leave",
              "sync",
            ]),
            payload: z.any(),
          })
          .parse(request);
        let token = socket.data.token as string | undefined;
        if (["create", "join", "resume"].includes(method)) {
          if (token) {
            if (method === "resume" && payload?.token === token) {
              ack({ ok: true, room: rooms.view(token) });
              return;
            }
            throw Error("当前连接已经在房间内");
          }
          if (method === "create")
            token = rooms.create(nicknameSchema.parse(payload?.name));
          if (method === "join")
            token = rooms.join(
              codeSchema.parse(payload?.code),
              nicknameSchema.parse(payload?.name),
            );
          if (method === "resume")
            token = z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .parse(payload?.token);
          const code = rooms.connect(token!, socket.id);
          socket.data.token = token;
          ack({ ok: true, token, room: rooms.view(token!) });
          emitRoom(code);
          return;
        }
        if (!token) throw Error("请先进入房间");
        const code = rooms.locate(token).room.code;
        if (method === "deck")
          rooms.selectDeck(token, deckSchema.parse(payload?.deckId));
        if (method === "customDeck")
          rooms.selectCustomDeck(token, payload?.deck);
        if (method === "ready")
          rooms.ready(token, z.boolean().parse(payload?.ready));
        if (method === "command")
          rooms.command(token, commandSchema.parse(payload));
        if (method === "rematch") rooms.rematch(token);
        if (method === "leave") {
          rooms.disconnect(token, socket.id);
          rooms.leave(token);
          delete socket.data.token;
          ack({ ok: true });
          emitRoom(code);
          return;
        }
        ack({ ok: true, room: rooms.view(token) });
        emitRoom(code);
      } catch (e) {
        ack({
          ok: false,
          error:
            e instanceof z.ZodError
              ? "请求格式不正确"
              : e instanceof Error
                ? e.message
                : "服务器异常",
        });
        if (socket.data.token) {
          try {
            emitRoom(rooms.locate(socket.data.token).room.code);
          } catch {}
        }
      }
    });
    socket.on("disconnect", () => {
      clearInterval(rateReset);
      const token = socket.data.token;
      if (token) {
        try {
          const code = rooms.locate(token).room.code;
          rooms.disconnect(token, socket.id);
          emitRoom(code);
        } catch (e) {
          console.error(e);
        }
      }
    });
  });
  await app.listen({ port, host });
  const stop = async () => {
    await aiCards.stop();
    clearInterval(timer);
    rooms.shutdown();
    await new Promise<void>((r) => io.close(() => r()));
    await app.close();
    store.close();
  };
  return {
    app,
    io,
    rooms,
    store,
    stop,
    aiCards,
    port: (app.server.address() as { port: number }).port,
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const host = process.argv.includes("--local") ? "127.0.0.1" : "0.0.0.0";
  const server = await startServer({ host });
  console.log(`PTCG listening: ${host}:${server.port}`);
  console.log(`Local: http://127.0.0.1:${server.port}`);
  const addresses = new Set(
    Object.values(networkInterfaces())
      .flatMap((interfaces) => interfaces ?? [])
      .filter((address) => address.family === "IPv4" && !address.internal)
      .map((address) => address.address),
  );
  if (host === "0.0.0.0")
    for (const address of addresses)
      if (/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address))
        console.log(`LAN: http://${address}:${server.port}`);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void server.stop().then(() => process.exit(0));
  };
  if (process.env.PTCG_SUPERVISED === "1") {
    setInterval(() => {
      if (stopping || server.aiCards.job?.status !== "complete") return;
      if (
        [...server.rooms.rooms.values()].some(
          (r) => r.game && r.game.phase !== "finished",
        )
      )
        return;
      stopping = true;
      void server.stop().then(() => process.exit(75));
    }, 1500).unref();
  }
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

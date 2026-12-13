import { it, expect } from "vitest";
import { startServer } from "../server/index";

it("restricts AI implementation to same-origin localhost requests with a session token", async () => {
  const server = await startServer({
    port: 0,
    host: "127.0.0.1",
    dbPath: ":memory:",
  });
  try {
    const local = { host: "localhost:3001", origin: "http://localhost:3001" };
    const state = await server.app.inject({
      url: "/api/ai-cards",
      headers: local,
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().job).toBeNull();
    const token = state.json().token;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    const foreign = await server.app.inject({
      url: "/api/ai-cards",
      headers: { ...local, origin: "http://foreign.example" },
    });
    expect(foreign.statusCode).toBe(403);
    const lan = await server.app.inject({
      url: "/api/ai-cards",
      headers: local,
      remoteAddress: "192.168.1.50",
    });
    expect(lan.statusCode).toBe(403);
    const missing = await server.app.inject({
      method: "POST",
      url: "/api/ai-cards",
      headers: local,
      payload: {},
    });
    expect(missing.statusCode).toBe(403);
    const malformed = await server.app.inject({
      method: "POST",
      url: "/api/ai-cards",
      headers: { ...local, "x-ptcg-ai-token": token },
      payload: {},
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error).toContain("备份格式");
    const cancelled = await server.app.inject({
      method: "POST",
      url: "/api/ai-cards/cancel",
      headers: { ...local, "x-ptcg-ai-token": token },
    });
    expect(cancelled.statusCode).toBe(200);
  } finally {
    await server.stop();
  }
});

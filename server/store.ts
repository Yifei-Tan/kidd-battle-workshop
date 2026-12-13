import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
export class Store {
  db: DatabaseSync;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS receipts(room TEXT NOT NULL, token TEXT NOT NULL, command TEXT NOT NULL, game TEXT NOT NULL, PRIMARY KEY(room,token,command));
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT NOT NULL, game TEXT, version INTEGER, kind TEXT NOT NULL, at INTEGER NOT NULL, payload TEXT NOT NULL);`);
  }
  load<T>(): T[] {
    return this.db
      .prepare("SELECT state FROM rooms")
      .all()
      .map((row) => JSON.parse(String(row.state)));
  }
  seen(room: string, token: string, command: string, game: string) {
    const receipt = this.db
      .prepare(
        "SELECT game FROM receipts WHERE room=? AND token=? AND command=?",
      )
      .get(room, token, command);
    if (receipt && receipt.game !== game)
      throw Error("命令 ID 已用于另一局，请重新操作");
    return !!receipt;
  }
  save(
    room: { code: string; game?: { id: string; version: number } | null },
    kind: string,
    payload: unknown,
    receipt?: { token: string; command: string; game: string },
  ) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "INSERT INTO rooms(code,state) VALUES(?,?) ON CONFLICT(code) DO UPDATE SET state=excluded.state",
        )
        .run(room.code, JSON.stringify(room));
      this.db
        .prepare(
          "INSERT INTO events(room,game,version,kind,at,payload) VALUES(?,?,?,?,?,?)",
        )
        .run(
          room.code,
          room.game?.id ?? null,
          room.game?.version ?? null,
          kind,
          Date.now(),
          JSON.stringify(payload),
        );
      if (receipt)
        this.db
          .prepare(
            "INSERT INTO receipts(room,token,command,game) VALUES(?,?,?,?)",
          )
          .run(room.code, receipt.token, receipt.command, receipt.game);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  close() {
    this.db.close();
  }
}

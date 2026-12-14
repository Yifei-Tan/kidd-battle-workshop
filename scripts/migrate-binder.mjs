import { DatabaseSync, backup } from "node:sqlite";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Offline import only. The running server never searches neighbouring projects.
if (!process.argv[2])
  throw Error("请指定旧卡匣的 data 目录。迁移前请停止服务。");
const source = realpathSync(process.argv[2]);
const destination = resolve(
  fileURLToPath(new URL("../data/binder", import.meta.url)),
);
if (existsSync(destination))
  throw Error("data/binder 已存在，为避免覆盖已停止迁移。");
if (!existsSync(join(source, "accounts.sqlite")))
  throw Error("找不到 accounts.sqlite，请确认卡匣数据目录。");
const subpath = relative(source, destination);
if (!isAbsolute(subpath) && !subpath.startsWith(".." + sep))
  throw Error("目标不能位于来源目录中。");
mkdirSync(dirname(destination), { recursive: true });
const staging = mkdtempSync(join(dirname(destination), ".binder-import-"));
let databases = 0,
  files = 0;
const hash = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const open = (file) => new DatabaseSync(file, { readOnly: true });

// SQLite backup includes committed WAL transactions. Compare database contents,
// since a backup can legitimately differ in header counters and page layout.
function fingerprint(db) {
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
    throw Error("数据库完整性检查失败");
  const digest = createHash("sha256");
  const schema = db
    .prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name")
    .all();
  digest.update(JSON.stringify(schema));
  for (const item of schema) {
    if (item.type !== "table") continue;
    const table = '"' + item.name.replaceAll('"', '""') + '"';
    const rows = db.prepare("SELECT * FROM " + table);
    rows.setReadBigInts(true);
    const hashes = [];
    for (const row of rows.iterate())
      hashes.push(
        createHash("sha256")
          .update(
            JSON.stringify(row, (_, v) =>
              typeof v === "bigint" ? { integer: String(v) } : v,
            ),
          )
          .digest("hex"),
      );
    digest.update(JSON.stringify([item.name, hashes.sort()]));
  }
  return digest.digest("hex");
}
async function copyDirectory(from, to) {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name),
      dest = join(to, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(dest);
      await copyDirectory(src, dest);
      continue;
    }
    if (!entry.isFile()) throw Error("来源含链接或非常规文件，已停止迁移");
    if (/\.sqlite-(wal|shm|journal)$/i.test(entry.name)) continue;
    if (!entry.name.endsWith(".sqlite")) {
      copyFileSync(src, dest);
      if (hash(src) !== hash(dest)) throw Error("文件内容校验失败");
      files++;
      continue;
    }
    const db = open(src);
    try {
      await backup(db, dest);
      const copy = open(dest);
      try {
        if (fingerprint(db) !== fingerprint(copy))
          throw Error("数据表或记录校验失败");
      } finally {
        copy.close();
      }
      databases++;
    } finally {
      db.close();
    }
  }
}
await copyDirectory(source, staging);
const accounts = open(join(staging, "accounts.sqlite"));
try {
  const users = accounts.prepare("SELECT id FROM users WHERE ready=1").all();
  for (const user of users) {
    if (
      !/^[0-9a-f-]{36}$/i.test(user.id) ||
      !existsSync(join(staging, "accounts", user.id, "ptcg.sqlite"))
    )
      throw Error("账号目录不完整");
  }
  console.log("已核验账号数", users.length);
} finally {
  accounts.close();
}
if (existsSync(destination)) throw Error("迁移期间目标目录已被创建，已停止。");
renameSync(staging, destination);
console.log("迁移完成，已核对数据库", databases, "个，其他文件", files, "个。");

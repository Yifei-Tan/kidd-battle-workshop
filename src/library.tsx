import { useEffect, useRef, useState } from "react";
import {
  parseKaxiaBackup,
  type KaxiaDeckPreview,
} from "../shared/kaxia-import";
import type { CustomDeck } from "../shared/types";
import type { AIJob } from "../server/ai-cards";

type Row = KaxiaDeckPreview & { id: string; missing: number };
type Props = {
  close: () => void;
  choose: (deck: CustomDeck) => void;
  inRoom: boolean;
  busy: boolean;
};
const active = (job: AIJob | null) =>
  job &&
  ["generating", "checking", "installing", "complete"].includes(job.status);
const labels = {
  generating: "AI 生成中",
  checking: "AI 生成中 · 正在校验",
  installing: "正在安装卡牌效果",
  complete: "校验通过 · 等待加载",
  failed: "生成失败",
  cancelled: "已取消生成",
};

export function Library({ close, choose, inRoom, busy }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("正在读取卡匣…");
  const [error, setError] = useState("");
  const [job, setJob] = useState<AIJob | null>(null);
  const [token, setToken] = useState("");
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);
  const preferred = new URLSearchParams(location.search).get("play");
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      const response = await fetch("/binder/api/play", { signal });
      if (response.status === 401) {
        setMessage("登录卡匣后即可选择已保存的卡组。");
        return;
      }
      if (!response.ok) throw Error((await response.json()).error);
      const text = await response.text();
      const data = JSON.parse(text);
      const list = parseKaxiaBackup(text).map((row, i) => ({
        ...row,
        id: data.decks[i].id,
        missing: data.decks[i].missing,
      }));
      list.sort(
        (a, b) => Number(b.id === preferred) - Number(a.id === preferred),
      );
      setRows(list);
      setMessage(list.length ? "" : "卡匣里还没有保存的卡组。");
    }
    void load().catch((e) => {
      if (!signal.aborted) setMessage(e.message || "卡匣读取失败");
    });
    let timer: number;
    async function poll() {
      try {
        const r = await fetch("/api/ai-cards", { signal });
        const data = await r.json();
        if (!r.ok) {
          setReason(data.error);
          return;
        }
        setReason("");
        setToken(data.token);
        setJob(data.job);
      } catch {
        if (!signal.aborted) setReason("正在重新连接牌桌…");
      } finally {
        if (!signal.aborted) timer = window.setTimeout(poll, 1800);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      dialog.close();
    };
  }, []);
  async function generate(row: Row) {
    setWorking(true);
    setError("");
    try {
      const cards = [...row.sourceCards];
      const incomplete = row.missingCards.filter(
        (c) => c.summaryOnly || !c.description?.trim(),
      );
      if (incomplete.length) {
        const session = await (await fetch("/binder/api/session")).json();
        for (const c of incomplete) {
          const res = await fetch("/binder/api/lookup", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-ptcg-token": session.token,
            },
            body: JSON.stringify({
              code: c.setCode + " " + c.number,
              refresh: true,
            }),
          });
          if (!res.ok)
            throw Error(
              "无法补全 " + c.name + " 的卡牌资料，请检查网络后重试。",
            );
          cards[cards.indexOf(c)] = await res.json();
        }
      }
      const r = await fetch("/api/ai-cards", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-ptcg-ai-token": token,
        },
        body: JSON.stringify({ schemaVersion: 1, cards, decks: [row.source] }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "启动失败");
      history.replaceState(null, "", "/?play=" + encodeURIComponent(row.id));
      setJob(data.job);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  const needsAI = rows.some((r) => r.missingCards.length);
  return (
    <dialog
      ref={modal}
      className="deck-import-dialog library"
      aria-label="导入卡组"
      onCancel={close}
    >
      <div className="deck-import-heading">
        <div>
          <span className="eyebrow">卡匣 / 我的牌组</span>
          <h2>导入卡组</h2>
        </div>
        <button onClick={close} aria-label="关闭">
          ×
        </button>
      </div>
      {message ? (
        <p>
          {message} <a href="/binder/">前往卡匣</a>
        </p>
      ) : (
        <>
          <p>
            缺少实卡也可以对战。
            {needsAI && "生成效果会调用本机 Codex，使用当前账号额度。"}
          </p>
          {needsAI && reason && <p>{reason}</p>}
          {error && <p role="alert">{error}</p>}
          {(working || job) && (
            <section className="ai-card-status" role="status">
              <strong>
                {working
                  ? "AI 生成中 · 准备卡牌资料"
                  : job && labels[job.status]}
              </strong>
              {!working && job && <p>{job.message}</p>}
              {job && ["generating", "checking"].includes(job.status) && (
                <button
                  onClick={async () => {
                    try {
                      const r = await fetch("/api/ai-cards/cancel", {
                        method: "POST",
                        headers: { "x-ptcg-ai-token": token },
                      });
                      if (!r.ok) throw Error();
                    } catch {
                      setError("取消失败，请稍后重试");
                    }
                  }}
                >
                  取消生成
                </button>
              )}
            </section>
          )}
          {rows.map((row) => {
            const canGenerate =
              row.missingCards.length > 0 &&
              row.errors.every((e) => e.startsWith("暂不支持："));
            return (
              <article key={row.id}>
                <div>
                  <strong>{row.name}</strong>
                  <p>
                    {row.total} 张 ·{" "}
                    {row.missing ? "缺 " + row.missing + " 张实卡" : "实卡齐全"}
                  </p>
                  {row.errors.length > 0 && (
                    <details>
                      <summary>
                        {canGenerate
                          ? row.missingCards.length + " 种卡牌待实现"
                          : "牌表需要调整"}
                      </summary>
                      {row.errors.map((e, i) => (
                        <p key={i}>{e}</p>
                      ))}
                    </details>
                  )}
                </div>
                {row.deck ? (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => choose(row.deck!)}
                  >
                    {inRoom ? "选择对战" : "导入牌桌"}
                  </button>
                ) : canGenerate ? (
                  <button
                    disabled={
                      busy || working || !token || !!reason || !!active(job)
                    }
                    onClick={() => void generate(row)}
                  >
                    生成卡牌效果
                  </button>
                ) : (
                  <a href="/binder/#decks">去编辑</a>
                )}
              </article>
            );
          })}
        </>
      )}
    </dialog>
  );
}

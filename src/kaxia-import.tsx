import { useEffect, useState } from "react";
import {
  parseKaxiaBackup,
  type KaxiaDeckPreview,
} from "../shared/kaxia-import";
import type { CustomDeck } from "../shared/types";
import type { AIJob } from "../server/ai-cards";

export function KaxiaImport({
  onImport,
  busy,
}: {
  onImport: (deck: CustomDeck) => void;
  busy: boolean;
}) {
  const [decks, setDecks] = useState<KaxiaDeckPreview[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [reading, setReading] = useState(false);
  const [selected, setSelected] = useState(0);
  const [aiJob, setAIJob] = useState<AIJob | null>(null);
  const [aiToken, setAIToken] = useState("");
  const [aiBusy, setAIBusy] = useState(false);
  const [aiUnavailable, setAIUnavailable] = useState("");
  const running =
    aiBusy ||
    (!!aiJob &&
      ["generating", "checking", "installing"].includes(aiJob.status));
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/api/ai-cards", {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) {
          setAIUnavailable(data.error || "AI实现暂不可用");
          return;
        }
        setAIJob(data.job);
        setAIToken(data.token);
        setAIUnavailable("");
      } catch {
        if (!controller.signal.aborted)
          setAIUnavailable("无法连接AI实现服务，请确认服务已更新并启动");
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2500);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  const startAI = async () => {
    if (!preview) return;
    setAIBusy(true);
    setError("");
    try {
      const response = await fetch("/api/ai-cards", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-ptcg-ai-token": aiToken,
        },
        body: JSON.stringify({
          schemaVersion: 1,
          cards: preview.sourceCards,
          decks: [preview.source],
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "无法启动AI实现");
      setAIJob(data.job);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setAIBusy(false);
    }
  };
  const preview = decks[selected];
  return (
    <details className="kaxia-import">
      <summary>从卡匣导入卡组</summary>
      <p>
        在卡匣「备份与恢复」下载JSON备份，上传后选择卡组。仅支持已实现对战效果的卡牌；基本能量可匹配其他编号，其他卡牌按系列和卡号匹配。
      </p>
      <label>
        卡匣JSON备份
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy || reading}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setDecks([]);
            setLoaded(false);
            setError("");
            setReading(true);
            try {
              if (file.size > 16 * 1024 * 1024)
                throw Error("备份文件不能超过16 MB");
              setDecks(parseKaxiaBackup(await file.text()));
              setSelected(0);
              setLoaded(true);
            } catch (error) {
              setError((error as Error).message);
            } finally {
              setReading(false);
            }
          }}
        />
      </label>
      {reading && <p role="status">正在读取备份…</p>}
      {error && <p role="alert">{error}</p>}
      {aiJob && (
        <div className="ai-card-status" role="status">
          <b>
            {
              {
                generating: "AI正在实现卡牌",
                checking: "正在校验实现",
                installing: "正在写入实现",
                complete: "实现完成，等待重启",
                failed: "实现未通过",
                cancelled: "任务已取消",
              }[aiJob.status]
            }
          </b>
          <p>{aiJob.message}</p>
          {aiJob && ["generating", "checking"].includes(aiJob.status) && (
            <button
              disabled={aiBusy}
              onClick={async () => {
                try {
                  const response = await fetch("/api/ai-cards/cancel", {
                    method: "POST",
                    headers: { "x-ptcg-ai-token": aiToken },
                  });
                  if (!response.ok) throw Error("取消失败，请刷新页面后重试");
                } catch (error) {
                  setError((error as Error).message);
                }
              }}
            >
              取消AI实现
            </button>
          )}
        </div>
      )}
      {loaded && !decks.length && <p role="status">备份中没有已保存的卡组。</p>}
      {!!decks.length && (
        <>
          <label>
            选择卡匣卡组
            <select
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {decks.map((deck, index) => (
                <option key={index} value={index}>
                  {deck.name} · {deck.total}张
                  {deck.deck ? " · 可导入" : " · 需处理"}
                </option>
              ))}
            </select>
          </label>
          {preview && (
            <div aria-live="polite">
              <p>
                {preview.name} · {preview.total}张
                {preview.deck ? " · 校验通过" : " · 无法导入"}
              </p>
              {!!preview.errors.length && (
                <ul className="kaxia-errors">
                  {preview.errors.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              )}
              {!!preview.missingCards.length && (
                <>
                  <p>
                    AI可根据卡牌完整资料补写对战效果和测试，通过校验后写入工程；完成后需要重启服务。将调用本机Codex
                    CLI，使用当前登录账号的额度。
                  </p>
                  {aiUnavailable && <p>{aiUnavailable}</p>}
                  <button
                    disabled={
                      busy ||
                      running ||
                      !aiToken ||
                      !!aiUnavailable ||
                      preview.total !== 60 ||
                      aiJob?.status === "complete"
                    }
                    onClick={() => void startAI()}
                  >
                    AI实现缺失卡牌（{preview.missingCards.length}种）
                  </button>
                </>
              )}
              <button
                disabled={busy || !preview.deck}
                onClick={() => preview.deck && onImport(preview.deck)}
              >
                导入到牌表草稿
              </button>
            </div>
          )}
        </>
      )}
    </details>
  );
}

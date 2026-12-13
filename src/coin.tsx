import { useEffect, useState, type CSSProperties } from "react";
import type { GameView, Seat } from "../shared/types";
import { EFFECT_TIME_SCALE, effectDuration } from "./motion-timing";

export function CoinPresentation({
  id,
  result,
  landed,
  title,
  resultLabel,
  caption,
  opening = false,
}: {
  id: string;
  result: "heads" | "tails";
  landed: boolean;
  title?: string;
  resultLabel?: string;
  caption?: string;
  opening?: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <div
      className={`coin-stage ${landed ? "landed" : ""} ${opening ? "opening-coin-stage" : ""}`}
      key={id}
      data-event-id={id}
      data-result={result}
      style={{ "--effect-time-scale": EFFECT_TIME_SCALE } as CSSProperties}
      role="status"
      aria-live="polite"
    >
      <span className="coin-eyebrow">
        {title ?? (landed ? "硬币结果" : "正在抛掷硬币")}
      </span>
      <div className="coin-toss">
        <div
          className="coin-spinner"
          style={
            {
              "--coin-end": result === "heads" ? "2160deg" : "2340deg",
            } as CSSProperties
          }
        >
          <div
            className={`coin-face coin-heads ${imageFailed ? "" : "has-art"}`}
          >
            {!imageFailed ? (
              <span className="coin-art" aria-hidden="true">
                <img
                  src="/coins/official-sheet-1.png"
                  alt=""
                  onError={() => setImageFailed(true)}
                />
              </span>
            ) : (
              <>
                <span>✦</span>
                <small>正面</small>
              </>
            )}
          </div>
          <div className="coin-face coin-tails">
            <span>◇</span>
            <small>反面</small>
          </div>
        </div>
      </div>
      <div className="coin-shadow" />
      <b className="coin-result">
        {landed
          ? (resultLabel ?? (result === "heads" ? "正面" : "反面"))
          : "· · ·"}
      </b>
      <small className="coin-queue">{caption ?? " "}</small>
    </div>
  );
}

// The server already chose the winner. This mapping only presents that outcome.
export const openingCoinResult = (chooser: Seat) =>
  chooser === 0 ? "heads" : "tails";

export function FirstPlayerChoice({
  game,
  seat,
  enabled,
  onChoose,
}: {
  game: GameView;
  seat: Seat;
  enabled: boolean;
  onChoose: (first: Seat) => void;
}) {
  const eventId = `${game.id}:first:${game.version}:${seat}`;
  const [stage, setStage] = useState<"toss" | "landed" | "done">(() => {
    try {
      return sessionStorage.getItem("ptcg.first-reveal.v1") === eventId
        ? "done"
        : "toss";
    } catch {
      return "toss";
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem("ptcg.first-reveal.v1", eventId);
    } catch {
      /* Animation still works if tab storage is unavailable. */
    }
    if (stage === "done") return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const land = setTimeout(
      () => setStage("landed"),
      reduced ? 20 : effectDuration(950),
    );
    const finish = setTimeout(
      () => setStage("done"),
      reduced ? 800 : effectDuration(2100),
    );
    return () => {
      clearTimeout(land);
      clearTimeout(finish);
    };
  }, [eventId]);
  const tossing = stage === "toss";
  return (
    <>
      <h2>
        {tossing
          ? "正在决定选择权…"
          : game.chooser === seat
            ? "由你选择先后攻"
            : "等待对手选择"}
      </h2>
      <p>
        {tossing
          ? "正面由房主获得选择权，反面由加入方获得选择权。"
          : `${game.players[game.chooser].name} 获得先后攻选择权。先攻的第一个回合不能使用招式或支援者卡。`}
      </p>
      {game.legal
        .filter((a) => a.type === "first")
        .map(
          (a) =>
            a.type === "first" && (
              <button
                className="primary full"
                key={a.first}
                disabled={!enabled || tossing}
                onClick={() => onChoose(a.first)}
              >
                {a.first === seat ? "我要先攻" : "我要后攻"}
              </button>
            ),
        )}
      {stage !== "done" && (
        <div className="opening-coin-overlay" aria-label="先后攻选择权揭晓">
          <CoinPresentation
            id={`${game.id}:first:${game.version}`}
            result={openingCoinResult(game.chooser)}
            landed={!tossing}
            opening
            title={tossing ? "决定先后攻选择权" : "选择权已揭晓"}
            resultLabel={`${game.players[game.chooser].name} 获得选择权`}
            caption={`正面：${game.players[0].name} · 反面：${game.players[1].name}`}
          />
        </div>
      )}
    </>
  );
}

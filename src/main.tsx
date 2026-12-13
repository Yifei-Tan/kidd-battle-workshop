import { parseDeckText, supportedCards } from "../shared/custom-deck";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { CARDS, DECKS, TYPE_NAMES, board, def, top } from "../shared/catalog";
import {
  attacks,
  benchLimit,
  maxHp,
  ruleId,
  toolsEnabled,
} from "../shared/card-rules";
import type {
  Action,
  Card,
  CardDef,
  ChoiceOption,
  Command,
  DeckId,
  GameView,
  PlayerView,
  Pokemon,
  Reply,
  RoomView,
} from "../shared/types";
import "./style.css";
import { inspectedCardActions, unavailableCardHint } from "./card-actions";
import { BattleEffects } from "./battle-effects";
import { FirstPlayerChoice } from "./coin";
import { CardBack } from "./card-back";
import { GameManual } from "./game-manual";
import { EnergyCost } from "./energy-cost";
import { KaxiaImport } from "./kaxia-import";

const socket = io({ autoConnect: false });
class ServerError extends Error {}
const rpc = (method: string, payload: unknown = {}): Promise<Reply> =>
  new Promise((resolve, reject) => {
    if (!socket.connected) {
      reject(Error("连接已断开，正在重连"));
      return;
    }
    socket
      .timeout(10000)
      .emit("rpc", { method, payload }, (err: Error | null, r: Reply) => {
        if (err) reject(Error("确认超时，重连后将自动核对操作"));
        else if (!r.ok) reject(new ServerError(r.error));
        else resolve(r);
      });
  });
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, "0"),
  ).join("");
const key = "ptcg.session.v1",
  pendingKey = "ptcg.command.v1";
function CardStats({ card }: { card: CardDef }) {
  return (
    <div className="card-stats">
      {card.type && <span>属性：{TYPE_NAMES[card.type]}</span>}
      {card.kind === "pokemon" && (
        <>
          <span>
            {card.stage === 0 ? "基础宝可梦" : `${card.stage}阶进化`} · HP{" "}
            {card.hp}
          </span>
          <span>
            弱点：{card.weakness ? `${TYPE_NAMES[card.weakness]} ×2` : "无"} ·
            抗性：
            {card.resistance ? `${TYPE_NAMES[card.resistance]} −30` : "无"}
          </span>
          <span>撤退：{card.retreat} 个任意属性能量</span>
        </>
      )}
    </div>
  );
}
function CardImage({
  card,
  compact = false,
}: {
  card: CardDef;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return !failed ? (
    <img
      className={compact ? "card-img compact" : "card-img"}
      src={card.image}
      alt={card.name}
      onError={() => setFailed(true)}
    />
  ) : (
    <div className="text-card">
      <b>{card.name}</b>
      <small>
        {card.number} ·{" "}
        {card.hp
          ? `HP ${card.hp}`
          : card.kind === "energy"
            ? "基本能量"
            : card.supporter
              ? "支援者"
              : card.stadium
                ? "竞技场"
                : "物品"}
      </small>
      <CardStats card={card} />
      {card.attacks?.map((a) => (
        <p key={a.name}>
          {a.name} {a.damage} · {a.cost.map((t) => TYPE_NAMES[t]).join(" / ")}
          <small>{a.text}</small>
        </p>
      ))}
      {card.abilities?.map((a) => (
        <p key={a.name}>
          {a.name}
          <small>{a.text}</small>
        </p>
      ))}
      <small>{card.text}</small>
      {card.tera && <small>太晶：处于备战区时不会受到招式伤害。</small>}
      {card.prizes === 2 && <small>ex 规则：昏厥时对手领取 2 张奖赏卡。</small>}
    </div>
  );
}
function Mark() {
  return (
    <span className="brand-mark">
      <i />
    </span>
  );
}
function App() {
  const [customName, setCustomName] = useState(
    localStorage.getItem("ptcg.customName") ?? "我的卡组",
  );
  const [customText, setCustomText] = useState(
    localStorage.getItem("ptcg.customText") ?? "",
  );

  const [deckOpen, setDeckOpen] = useState(false);
  const [deckNotice, setDeckNotice] = useState("");
  const deckDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = deckDialog.current;
    if (deckOpen) dialog?.showModal();
    else dialog?.close();
  }, [deckOpen]);
  const [heroPair, setHeroPair] = useState(0);
  const showcases = [
    {
      label: "30周年庆典",
      note: "日夜相伴 · 30th CELEBRATION",
      ids: ["30-014", "30-017"],
      names: ["太阳伊布 ex", "月亮伊布 ex"],
    },
    {
      label: "嗨皮新搭档",
      note: "嗨皮卡组 · 草与火的对决",
      ids: ["002", "006"],
      names: ["来悲粗茶", "喷火驼"],
    },
    {
      label: "经典搭档",
      note: "嗨皮卡组 · CSVH5C",
      ids: ["012", "023"],
      names: ["超梦 ex", "快龙 ex"],
    },
    {
      label: "大师战略",
      note: "猛雷鼓 · 多龙巴鲁托 · 赛富豪",
      ids: ["m2a-008", "m2b-007"],
      names: ["猛雷鼓 ex", "多龙巴鲁托 ex"],
    },
  ];
  const showcase = showcases[heroPair];
  const [room, setRoom] = useState<RoomView | null>(null),
    [online, setOnline] = useState(false),
    [synced, setSynced] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [name, setName] = useState(localStorage.getItem("ptcg.name") ?? ""),
    [code, setCode] = useState("");
  const [inspect, setInspect] = useState<Card | null>(null),
    [zoom, setZoom] = useState<CardDef | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [pile, setPile] = useState<{ title: string; cards: Card[] } | null>(null),
    [confirm, setConfirm] = useState(false),
    [manualOpen, setManualOpen] = useState(false);
  const update = (r?: RoomView) => {
    if (r) setRoom(r);
  };
  async function retryCommand() {
    const saved = localStorage.getItem(pendingKey);
    if (!saved) return;
    const pending = JSON.parse(saved);
    if (pending.token !== localStorage.getItem(key)) {
      localStorage.removeItem(pendingKey);
      return;
    }
    try {
      const r = await rpc("command", pending.command);
      update(r.room);
      localStorage.removeItem(pendingKey);
    } catch (e) {
      if (socket.connected) {
        localStorage.removeItem(pendingKey);
        throw e;
      }
    }
  }
  useEffect(() => {
    const connect = async () => {
      setOnline(true);
      setSynced(false);
      const token = localStorage.getItem(key);
      if (token) {
        setBusy(true);
        try {
          const r = await rpc("resume", { token });
          update(r.room);
          setSynced(true);
          await retryCommand();
          setError("");
        } catch (e) {
          const text = (e as Error).message;
          setError(text);
          if (text.includes("会话无效")) {
            localStorage.removeItem(key);
            setRoom(null);
          }
        } finally {
          setBusy(false);
        }
      } else setSynced(true);
    };
    const disconnect = () => {
      setOnline(false);
      setSynced(false);
      setBusy(false);
    };
    socket.on("connect", connect);
    socket.on("disconnect", disconnect);
    socket.on("state", setRoom);
    socket.connect();
    return () => {
      socket.off("connect", connect);
      socket.off("disconnect", disconnect);
      socket.off("state", setRoom);
      socket.disconnect();
    };
  }, []);
  useEffect(() => {
    setSelected([]);
    setInspect(null);
    setConfirm(false);
  }, [room?.game?.id, room?.game?.version]);
  useEffect(() => {
    if (!zoom) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setZoom(null);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [zoom]);
  async function run(method: string, payload: unknown = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await rpc(method, payload);
      if (r.token) localStorage.setItem(key, r.token);
      update(r.room);
      if (method === "leave") {
        localStorage.removeItem(key);
        localStorage.removeItem(pendingKey);
        setRoom(null);
        setInspect(null);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function act(action: Action) {
    if (!room?.game || busy || room.paused || !online) return;
    setBusy(true);
    setError("");
    const command: Command = {
      commandId: newId(),
      gameId: room.game.id,
      expectedVersion: room.game.version,
      action,
    };
    localStorage.setItem(
      pendingKey,
      JSON.stringify({ token: localStorage.getItem(key), command }),
    );
    try {
      const r = await rpc("command", command);
      localStorage.removeItem(pendingKey);
      update(r.room);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ServerError) localStorage.removeItem(pendingKey);
      else if (socket.connected) {
        socket.disconnect();
        socket.connect();
      }
    } finally {
      setBusy(false);
    }
  }
  const game = room?.game,
    seat = room?.seat ?? 0,
    me = game?.players[seat],
    opponent = game?.players[seat === 0 ? 1 : 0];
  const legal = game?.legal ?? [],
    enabled = online && !busy && !room?.paused;
  const has = (type: Action["type"]) => legal.some((a) => a.type === type);
  const targetName = (uid: string) => {
    const owner = game?.players.find((p) =>
      board(p).some((m) => m.uid === uid),
    );
    const target = owner && board(owner).find((m) => m.uid === uid);
    return target && owner
      ? `${top(target).name}（${owner.active?.uid === uid ? "战斗场" : `备战 ${owner.bench.findIndex((m) => m.uid === uid) + 1}`}）`
      : "宝可梦";
  };
  function actionLabel(a: Action) {
    switch (a.type) {
      case "place":
        return a.position === "active" ? "设为战斗宝可梦" : "放入备战区";
      case "evolve": {
        const evolution = me?.hand.find((c) => c.uid === a.card);
        return `进化 ${targetName(a.target)} → ${evolution ? def(evolution).name : "进化卡"}`;
      }
      case "attach":
        return `附着于 ${targetName(a.target)}`;
      case "trainer":
        return "使用这张卡牌";
      case "ability":
        return `使用${top(board(me!).find((m) => m.uid === a.target)!).abilities?.[0]?.name ?? "特性"}`;
      case "setupReturn":
        return "收回手牌";
      default:
        return "";
    }
  }
  const inspectedActions =
    inspect && game ? inspectedCardActions(game, seat, inspect) : [];
  const inspectedPokemon =
    game && inspect
      ? game.players
          .flatMap(board)
          .find((m) => m.cards.at(-1)?.uid === inspect.uid)
      : undefined;
  function pokemonTile(m: Pokemon | undefined, active = false) {
    return m ? (
      <button
        className={`pokemon-tile ${active ? "active" : ""} ${inspect?.uid === m.cards.at(-1)?.uid ? "selected" : ""}`}
        onClick={() => setInspect(m.cards.at(-1)!)}
        aria-label={`${top(m).name} HP ${maxHp(m, game) - m.damage}`}
        data-pokemon-id={m.uid}
        data-card-id={m.cards.at(-1)!.uid}
      >
        <CardImage card={top(m)} compact />
        <span className="hp">
          <b>{maxHp(m, game) - m.damage}</b> / {maxHp(m, game)} HP
        </span>
        <span className="energy-row">
          {m.energy.map((c) => (
            <i
              key={c.uid}
              className={`energy t${def(c).type ?? "11"}`}
              title={def(c).name}
            >
              {def(c).special
                ? c.def === "m2b-033"
                  ? top(m).stage === 2
                    ? "全×2"
                    : "无"
                  : m.energy.some((e) => e.uid !== c.uid && def(e).special)
                    ? "无"
                    : "全"
                : TYPE_NAMES[def(c).type!]}
            </i>
          ))}
        </span>
        {!!m.tools?.length && (
          <span
            className="attached-tools"
            aria-label={`已附加道具：${m.tools.map((c) => def(c).name).join("、")}`}
          >
            {m.tools.map((c) => (
              <span
                className="attached-tool"
                key={c.uid}
                title={`已附加：${def(c).name}；点击宝可梦查看详情`}
              >
                <CardImage card={def(c)} compact />
                <span>道具</span>
              </span>
            ))}
          </span>
        )}
        {m.protectedTurn === game?.turnNo && (
          <span className="condition">招式伤害与效果保护</span>
        )}
        {m.conditions.length > 0 && (
          <span className="condition">
            {m.conditions
              .map(
                (c) =>
                  ({
                    paralyzed: "麻痹",
                    sleep: "睡眠",
                    burn: "灼伤",
                    poison: "中毒",
                    confused: "混乱",
                  })[c],
              )
              .join(" · ")}
          </span>
        )}
        {m.blockedTurn !== undefined && (
          <span className="condition">招式限制</span>
        )}
        {m.blockedAttack &&
          game?.players.some(
            (player) =>
              board(player).some((item) => item.uid === m.uid) &&
              player.turns === m.blockedAttack!.turn,
          ) && (
            <span className="condition">
              {top(m).attacks?.[m.blockedAttack.index]?.name}受限
            </span>
          )}
        {m.trappedTurn === game?.turnNo && (
          <span className="condition">不能撤退</span>
        )}
      </button>
    ) : (
      <div className={`pokemon-slot ${active ? "active" : ""}`}>
        <span>{active ? "战斗场" : "备战区"}</span>
        <b>＋</b>
      </div>
    );
  }
  function side(p: PlayerView, isMe: boolean) {
    return (
      <section
        className={`side ${isMe ? "own" : "opponent"} ${game?.phase === "playing" && game.turn === (isMe ? seat : seat === 0 ? 1 : 0) ? "turn-active" : ""}`}
      >
        <div className="player-strip">
          <span className="avatar">{isMe ? "你" : "对"}</span>
          <b>{p.name}</b>
          <span className="deck-tag">{p.deckName ?? DECKS[p.deckId].name}</span>
          <span
            className="muted"
            data-hand-seat={isMe ? undefined : seat === 0 ? 1 : 0}
          >
            手牌 {p.handCount} 张
          </span>
          {p.setupDone && game?.phase === "setup" && (
            <span className="pill">已布场</span>
          )}
          {game?.phase === "playing" &&
            game.turn === (isMe ? seat : seat === 0 ? 1 : 0) && (
              <span className="turn-beacon">● 行动中</span>
            )}
        </div>
        <div className="field">
          <div className="piles">
            <button
              className="deck-pile"
              data-deck-seat={isMe ? seat : seat === 0 ? 1 : 0}
              disabled
            >
              <CardBack />
              <span className="deck-count">
                <b>{p.deckCount}</b>
                <small>牌库</small>
              </span>
            </button>
            <button
              className="discard-pile"
              onClick={() =>
                setPile({ title: `${p.name} 的弃牌区`, cards: p.discard })
              }
            >
              <b>{p.discard.length}</b>
              <small>弃牌区 ↗</small>
            </button>
          </div>
          <div className="field-center">
            <div className="active-row">
              {pokemonTile(p.active ?? undefined, true)}
            </div>
            <div className="bench-row">
              {Array.from(
                { length: Math.max(benchLimit(game!, p), p.bench.length) },
                (_, i) => (
                  <React.Fragment key={i}>
                    {pokemonTile(p.bench[i])}
                  </React.Fragment>
                ),
              )}
            </div>
          </div>
          <div className="prize-area">
            <small>奖赏卡 · {p.prizeCount}</small>
            <div>
              {p.prizeSlots.map((id) => (
                <span className="prize-back" key={id}>
                  <CardBack />
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }
  const deckEditor = (
    <details className="custom-deck-editor" open>
      <summary>
        导入或手动录入卡组
        {room?.seats[seat].deckName
          ? ` · 已选择：${room?.seats[seat].deckName}`
          : ""}
      </summary>
      {deckNotice && <p role="status">{deckNotice}</p>}
      <KaxiaImport
        busy={busy}
        onImport={(deck) => {
          const text = deck.cards.map(([id, n]) => `${id} ${n}`).join("\n");
          setCustomName(deck.name);
          setCustomText(text);
          localStorage.setItem("ptcg.customName", deck.name);
          localStorage.setItem("ptcg.customText", text);
          setError("");
          setDeckNotice("卡组已导入草稿，进入房间后可选择使用。");
        }}
      />
      <p>
        每行填写“卡牌名称或编号
        数量”，共60张。同名卡有多个版本时请使用下方编号。
      </p>
      <label>
        卡组名称
        <input
          maxLength={30}
          value={customName}
          onChange={(e) => {
            setCustomName(e.target.value);
            localStorage.setItem("ptcg.customName", e.target.value);
          }}
        />
      </label>
      <label>
        牌表
        <textarea
          aria-label="牌表"
          rows={10}
          value={customText}
          placeholder={"012 2\n014 3\nPSY 16"}
          onChange={(e) => {
            setCustomText(e.target.value);
            localStorage.setItem("ptcg.customText", e.target.value);
          }}
        />
      </label>
      <button
        disabled={busy}
        onClick={() => {
          try {
            const deck = parseDeckText(customName, customText);
            if (room) {
              void run("customDeck", { deck });
            } else {
              setDeckNotice("牌表校验通过，草稿已保存。进入房间后可选择使用。");
            }
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        {room ? "校验并选择此卡组" : "校验并保存草稿"}
      </button>
      <details>
        <summary>可用卡牌编号（仅含已实现对战效果的卡牌）</summary>
        <p>草稿自动保存在当前浏览器。选择内置卡组可切换回内置卡组。</p>
        <div className="custom-card-list">
          {[...supportedCards].map((id) => (
            <button
              key={id}
              onClick={() => {
                const value =
                  customText +
                  (customText && !customText.endsWith("\n") ? "\n" : "") +
                  id +
                  " 1";
                setCustomText(value);
                localStorage.setItem("ptcg.customText", value);
              }}
            >
              {id} · {CARDS[id].name}
            </button>
          ))}
        </div>
      </details>
    </details>
  );
  return (
    <>
      <header>
        <a className="brand" href="#" onClick={(e) => e.preventDefault()}>
          <Mark />
          <span>
            朋友牌桌<small>POKÉMON CARD CLUB</small>
          </span>
        </a>
        <div className="header-right">
          {!game && (
            <button
              type="button"
              className="deck-import-entry"
              onClick={() => setDeckOpen(true)}
            >
              导入卡组
            </button>
          )}
          <span className={`status-dot ${online ? "on" : ""}`} />
          <span>{online ? "本地服务已连接" : "正在连接服务…"}</span>
          {room && (
            <span className="room-code">
              ROOM <b>{room.code}</b>
            </span>
          )}
        </div>
      </header>
      <dialog
        ref={deckDialog}
        className="deck-import-dialog"
        aria-label="导入卡组"
        onCancel={() => setDeckOpen(false)}
      >
        <div className="deck-import-heading">
          <h2>导入卡组</h2>
          <button
            type="button"
            aria-label="关闭卡组导入"
            onClick={() => setDeckOpen(false)}
          >
            关闭 ×
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {deckEditor}
      </dialog>
      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => setError("")}>×</button>
        </div>
      )}
      {!room ? (
        <main className="home">
          <div className="intro">
            <span className="eyebrow">一张牌，一场好对局。</span>
            <h1>
              今天，
              <br />
              和朋友<span>对战吧。</span>
            </h1>
            <p>
              熟悉的卡牌，面对面的默契。
              <br />
              选择你的搭档，在同一局域网开启一场宝可梦卡牌对战。
            </p>
            <div className="home-features">
              <span>01 双人联机</span>
              <span>02 自动结算</span>
              <span>03 随时重连</span>
            </div>
            <button
              type="button"
              className="manual-entry"
              onClick={() => setManualOpen(true)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2Z" />
              </svg>
              <span>
                <b>玩法说明书</b>
                <small>第一次玩？从这里开始</small>
              </span>
              <span aria-hidden="true">↗</span>
            </button>
            <form
              className="entry"
              onSubmit={(e) => {
                e.preventDefault();
                localStorage.setItem("ptcg.name", name);
                void run("create", { name });
              }}
            >
              <label>
                训练家昵称
                <input
                  aria-label="训练家昵称"
                  maxLength={20}
                  placeholder="朋友怎么称呼你？"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!online || busy || !name.trim()}
                type="submit"
              >
                创建房间 <span>↗</span>
              </button>
              <div className="join-row">
                <input
                  aria-label="房间码"
                  maxLength={6}
                  placeholder="输入 6 位房间码"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
                <button
                  type="button"
                  disabled={
                    !online || busy || !name.trim() || code.length !== 6
                  }
                  onClick={() => {
                    localStorage.setItem("ptcg.name", name);
                    void run("join", { name, code });
                  }}
                >
                  加入好友 →
                </button>
              </div>
            </form>
          </div>
          <div className="hero-cards">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <span className="hero-note">{showcase.note}</span>
            <div className="hero-card mewtwo">
              <CardImage card={CARDS[showcase.ids[0]]} />
            </div>
            <div className="hero-card dragonite">
              <CardImage card={CARDS[showcase.ids[1]]} />
            </div>
            <div className="hero-caption">
              <span>
                {showcase.names[0]} <i>×</i> {showcase.names[1]}
              </span>
              <small>{Object.keys(DECKS).length} 套内置卡组 · 每套 60 张</small>
              <div className="hero-tabs" aria-label="封面卡组">
                {showcases.map((item, index) => (
                  <button
                    key={item.label}
                    type="button"
                    aria-pressed={heroPair === index}
                    onClick={() => setHeroPair(index)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </main>
      ) : !game ? (
        <main className="lobby">
          <div className="lobby-heading">
            <span className="eyebrow">下一场精彩，即将开始</span>
            <h1>选择你的搭档</h1>
            <p>
              把房间码 <b className="code-inline">{room.code}</b>{" "}
              告诉朋友。双方准备后开始对战。
            </p>
          </div>
          <button type="button" onClick={() => setDeckOpen(true)}>
            导入或手动录入卡组
          </button>
          {room.seats[seat].deckName && (
            <p className="custom-deck-selection">
              已选择：{room.seats[seat].deckName}
            </p>
          )}
          {customText.trim() && (
            <button
              disabled={busy}
              onClick={() => {
                try {
                  void run("customDeck", {
                    deck: parseDeckText(customName, customText),
                  });
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              使用已导入草稿：{customName}
            </button>
          )}
          <div className="deck-options">
            {(Object.keys(DECKS) as DeckId[]).map((id, index) => (
              <button
                key={id}
                className={`deck-option ${!room.seats[seat].deckName && room.seats[seat].deckId === id ? "chosen" : ""}`}
                disabled={busy}
                onClick={() => run("deck", { deckId: id })}
              >
                <div className="deck-visual">
                  <CardImage card={CARDS[DECKS[id].cover]} />
                  <span className="deck-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <div className="deck-info">
                  <small>
                    {
                      {
                        cynthiaKaxia: "竹兰体系与高血量爆发",
                        dragapultDusknoir: "伤害分配与咒怨炸弹",
                        mewtwo: "超能量加速",
                        dragonite: "进化与爆发",
                        camerupt: "火能量与牌库操控",
                        sinistcha: "草能量循环与伤害分配",
                        espeon30: "铺场与能量馈赠",
                        umbreon30: "先行伤害与月光追击",
                        ragingbolt: "能量加速与极雷爆发",
                        dragapult: "侦察进化与伤害分配",
                        gholdengo: "抽牌循环与能量回收",
                      }[id]
                    }
                  </small>
                  <h2>{DECKS[id].name}</h2>
                  <p>{DECKS[id].description}</p>
                  <span>
                    {!room.seats[seat].deckName &&
                    room.seats[seat].deckId === id
                      ? "● 已选择"
                      : "○ 选择此卡组"}{" "}
                    <small>60 CARDS</small>
                  </span>
                </div>
              </button>
            ))}
          </div>
          <div className="lobby-bottom">
            <div className="seats">
              {[0, 1].map((i) => (
                <div key={i}>
                  <span
                    className={`status-dot ${room.seats[i]?.connected ? "on" : ""}`}
                  />
                  <b>{room.seats[i]?.name ?? "等待朋友加入…"}</b>
                  <span>
                    {room.seats[i]
                      ? `${room.seats[i].deckName ?? DECKS[room.seats[i].deckId].name} · ${room.seats[i].ready ? "已准备" : "未准备"}`
                      : "空闲座位"}
                  </span>
                </div>
              ))}
            </div>
            <button
              className="primary"
              disabled={
                !online ||
                busy ||
                room.seats.length < 2 ||
                room.seats.some((s) => !s.connected)
              }
              onClick={() => run("ready", { ready: !room.seats[seat].ready })}
            >
              {room.seats[seat].ready ? "取消准备" : "准备对战"} →
            </button>
            <button className="quiet" onClick={() => run("leave")}>
              离开房间
            </button>
          </div>
        </main>
      ) : (
        <main className="game-layout">
          <div className="table-wrap">
            <div className="table-toolbar">
              <span className="eyebrow">
                {game.phase === "first"
                  ? "开局 · 选择先后攻"
                  : game.phase === "setup"
                    ? "开局 · 初始布场"
                    : game.phase === "finished"
                      ? "对局结束"
                      : `第 ${game.turnNo} 回合`}
              </span>
              <span
                className={`turn-indicator ${game.phase === "playing" ? (game.turn === seat ? "is-yours" : "is-theirs") : ""}`}
              >
                {game.phase === "playing"
                  ? game.turn === seat
                    ? "你的回合"
                    : "对方回合"
                  : "嗨皮友谊赛"}
              </span>
            </div>
            {room.paused && game.phase !== "finished" && (
              <div className="pause-banner">对局暂停 · {room.pauseReason}</div>
            )}
            <div className="playmat">
              {opponent && side(opponent, false)}
              <section
                className={`table-stadium ${game.stadium ? "occupied" : ""}`}
                aria-label="桌面竞技场"
              >
                <small className="stadium-heading">共享竞技场</small>
                {game.stadium ? (
                  <>
                    <button
                      className="stadium-card"
                      aria-label={`查看竞技场 ${def(game.stadium.card).name}`}
                      data-card-id={game.stadium.card.uid}
                      onClick={() => setZoom(def(game.stadium!.card))}
                    >
                      <CardImage
                        key={game.stadium.card.uid}
                        card={def(game.stadium.card)}
                        compact
                      />
                    </button>
                    <b className="stadium-name">
                      {def(game.stadium.card).name}
                    </b>
                    <small
                      className="stadium-owner"
                      title={`由 ${game.players[game.stadium.owner].name} 放置`}
                    >
                      由 {game.players[game.stadium.owner].name} 放置
                    </small>
                  </>
                ) : (
                  <div className="stadium-empty">
                    <span>竞技场</span>
                    <b>＋</b>
                    <small>暂无竞技场</small>
                  </div>
                )}
              </section>
              <div className="table-divider">
                <span />
                <Mark />
                <span />
              </div>
              {me && side(me, true)}
            </div>
            <section className="hand-area">
              <div className="hand-heading">
                <b>
                  你的手牌 <span>{me?.handCount}</span>
                </b>
                <small>点击卡牌查看详情与可用操作</small>
              </div>
              <div className="hand" data-hand-seat={seat}>
                {me?.hand.map((c) => (
                  <button
                    key={c.uid}
                    className={`hand-card ${inspect?.uid === c.uid ? "selected" : ""} ${legal.some((a) => "card" in a && a.card === c.uid) ? "playable" : ""}`}
                    onClick={() => setInspect(c)}
                    aria-label={`手牌 ${def(c).name}`}
                    data-card-id={c.uid}
                  >
                    <CardImage card={def(c)} compact />
                  </button>
                ))}
              </div>
            </section>
          </div>
          <aside className="sidebar">
            <div className="control-panel">
              <span className="eyebrow">对战控制台</span>
              {game.phase === "first" ? (
                <FirstPlayerChoice
                  key={`${game.id}:${game.phase}`}
                  game={game}
                  seat={seat}
                  enabled={enabled}
                  onChoose={(first) => act({ type: "first", first })}
                />
              ) : game.phase === "setup" ? (
                <>
                  <h2>{me?.setupDone ? "布场已完成" : "布置你的场地"}</h2>
                  <p>
                    {me?.active
                      ? "已布置战斗宝可梦，可以继续放置最多 5 只备战宝可梦。"
                      : "战斗场为空，请优先选择 1 只基础宝可梦设为战斗宝可梦。"}
                    点击己方场上宝可梦可收回手牌；双方确认前可以继续调整。
                  </p>
                  {me?.setupDone ? (
                    <button
                      className="primary full"
                      disabled={!enabled || !has("setupEdit")}
                      onClick={() => act({ type: "setupEdit" })}
                    >
                      继续调整布场
                    </button>
                  ) : (
                    <>
                      <button
                        className="primary full"
                        disabled={!enabled || !has("setupDone")}
                        onClick={() => act({ type: "setupDone" })}
                      >
                        完成布场 →
                      </button>
                      <button
                        className="quiet full"
                        disabled={!enabled || !has("setupReset")}
                        onClick={() => act({ type: "setupReset" })}
                      >
                        全部收回手牌
                      </button>
                    </>
                  )}
                </>
              ) : game.phase === "finished" ? (
                <>
                  <h2>
                    {game.winner === null
                      ? "对局未完成"
                      : game.winner === seat
                        ? "这场胜利属于你！"
                        : "下次再战！"}
                  </h2>
                  <p>{game.reason}</p>
                  <button
                    className="primary full"
                    disabled={busy || room.seats[seat].ready}
                    onClick={() => run("rematch")}
                  >
                    {room.seats[seat].ready ? "等待对方再战" : "再来一局 →"}
                  </button>
                  <button className="quiet" onClick={() => run("leave")}>
                    离开房间
                  </button>
                </>
              ) : (
                <>
                  <h2>
                    {game.waitingFor !== null
                      ? "结算进行中"
                      : game.turn === seat
                        ? "轮到你了"
                        : "等待对手行动"}
                  </h2>
                  <div className="turn-flags">
                    <span className={me?.attached ? "used" : ""}>
                      附能 {me?.attached ? "已用" : "可用"}
                    </span>
                    <span className={me?.supporter ? "used" : ""}>
                      支援者 {me?.supporter ? "已用" : "可用"}
                    </span>
                    <span className={me?.retreated ? "used" : ""}>
                      撤退 {me?.retreated ? "已用" : "可用"}
                    </span>
                  </div>
                  <div className="attacks">
                    {me?.active &&
                      attacks(me.active, game).map((a, index) => (
                        <button
                          key={index}
                          disabled={
                            !enabled ||
                            !legal.some(
                              (l) => l.type === "attack" && l.index === index,
                            )
                          }
                          onClick={() => act({ type: "attack", index })}
                        >
                          <span>
                            {a.name}
                            <EnergyCost cost={a.cost} />
                          </span>
                          <b>{a.damage || "—"}</b>
                        </button>
                      ))}
                  </div>
                  <div className="stadium-panel">
                    <span>
                      竞技场：
                      {game.stadium ? def(game.stadium.card).name : "暂无"}
                    </span>
                    {game.stadium && (
                      <button
                        className="quiet"
                        onClick={() => setInspect(game.stadium!.card)}
                      >
                        查看卡牌
                      </button>
                    )}
                    {game.stadium &&
                      ["m2b-031", "m2c-031"].includes(
                        game.stadium.card.def,
                      ) && (
                        <button
                          disabled={!enabled || !has("stadium")}
                          onClick={() => act({ type: "stadium" })}
                        >
                          使用深钵镇
                        </button>
                      )}
                  </div>
                  <div className="button-row">
                    <button
                      disabled={!enabled || !has("retreat")}
                      onClick={() => act({ type: "retreat" })}
                    >
                      撤退
                    </button>
                    <button
                      className="primary"
                      disabled={!enabled || !has("end")}
                      onClick={() => act({ type: "end" })}
                    >
                      结束回合 →
                    </button>
                  </div>
                  <button
                    className="quiet"
                    disabled={!enabled}
                    onClick={() => setConfirm(true)}
                  >
                    认输
                  </button>
                </>
              )}
            </div>
            <section className="detail-panel">
              {inspect ? (
                <>
                  <div className="section-label">
                    卡牌详情 <button onClick={() => setInspect(null)}>×</button>
                  </div>
                  <h3>{def(inspect).name}</h3>
                  <small>
                    {def(inspect).set} · {def(inspect).number} ·{" "}
                    {def(inspect).mark}
                  </small>
                  <div className="detail-scroll">
                    <button
                      className="zoom-card"
                      aria-label="放大卡牌"
                      onClick={() => setZoom(def(inspect))}
                    >
                      <CardImage card={def(inspect)} />
                    </button>
                    <CardStats card={def(inspect)} />
                    {!!inspectedPokemon?.tools?.length && (
                      <section
                        className="attached-tool-details"
                        aria-label="已附加道具"
                      >
                        <b>已附加道具</b>
                        {inspectedPokemon.tools.map((c) => (
                          <div key={c.uid}>
                            <button
                              type="button"
                              onClick={() => setZoom(def(c))}
                            >
                              查看 {def(c).name}
                            </button>
                            {!toolsEnabled(game) ? (
                              <p>阻碍之塔生效中：道具仍附加，但效果暂停。</p>
                            ) : ["m2b-022", "m2c-023"].includes(
                                ruleId(c.def),
                              ) ? (
                              <p>
                                提供“进化”招式；无论是否使用，都会在本回合结束时弃置。
                              </p>
                            ) : null}
                          </div>
                        ))}
                      </section>
                    )}
                    {def(inspect).tera && (
                      <p>太晶：处于备战区时不会受到招式的伤害。</p>
                    )}
                    {def(inspect).abilities?.map((a) => (
                      <p key={a.name}>
                        <b>特性 · {a.name}</b>
                        {a.text}
                      </p>
                    ))}
                    {def(inspect).attacks?.map((a) => (
                      <p key={a.name}>
                        <b>
                          {a.name} · {a.damage} <EnergyCost cost={a.cost} />
                        </b>
                        {a.text || "造成标示的伤害。"}
                      </p>
                    ))}
                    {def(inspect).text && (
                      <p>{def(inspect).text.replaceAll("|", "\n")}</p>
                    )}
                    {def(inspect).prizes === 2 && (
                      <p>宝可梦 ex 昏厥时，对手领取 2 张奖赏卡。</p>
                    )}
                  </div>
                  <div className="card-actions">
                    {inspectedActions.map((a, index) => (
                      <button
                        key={JSON.stringify(a)}
                        className={
                          game.phase !== "setup" || index === 0
                            ? "primary"
                            : undefined
                        }
                        disabled={!enabled}
                        onClick={() => act(a)}
                      >
                        {actionLabel(a)}
                      </button>
                    ))}
                    {!inspectedActions.length && (
                      <small className="muted">
                        {unavailableCardHint(game, seat, inspect)}
                      </small>
                    )}
                  </div>
                </>
              ) : (
                <div className="detail-empty">
                  <Mark />
                  <p>选择一张卡牌</p>
                  <small>查看规则、状态和可用操作</small>
                </div>
              )}
            </section>
            <section className="log-panel">
              <div className="section-label">
                对局记录 <span>LIVE</span>
              </div>
              <div role="log">
                {game.log
                  .slice()
                  .reverse()
                  .map((l, i) => (
                    <p key={game.log.length - i}>
                      <small>
                        {String(game.log.length - i).padStart(2, "0")}
                      </small>
                      {l}
                    </p>
                  ))}
              </div>
            </section>
          </aside>
        </main>
      )}
      <footer>
        <span>朋友牌桌 · 局域网友谊赛</span>
        <span>标准对战流程 / 60 张卡组</span>
      </footer>
      {manualOpen && <GameManual onClose={() => setManualOpen(false)} />}
      {game?.pending && (
        <div className="modal-overlay">
          <section
            className="choice-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="choice-title"
          >
            <span className="eyebrow">轮到你选择</span>
            <h2 id="choice-title">{game.pending.title}</h2>
            {!!game.pending.preview?.length && (
              <section
                className="choice-preview"
                aria-label="仅你可见的牌库顶部卡牌"
              >
                <p>
                  仅你可见 · 从左到右为牌库上方第 1 至第{" "}
                  {game.pending.preview.length} 张 · 点击卡面可放大
                </p>
                <div className="preview-cards">
                  {game.pending.preview.map((card, index) => (
                    <figure key={card.uid}>
                      <button
                        type="button"
                        aria-label={`查看第 ${index + 1} 张 ${def(card).name}`}
                        onClick={() => setZoom(def(card))}
                      >
                        <CardImage card={def(card)} />
                      </button>
                      <figcaption>
                        第 {index + 1} 张 · {def(card).name}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </section>
            )}
            {game.pending.allocation ? (
              <>
                <p className="counter-summary" role="status" aria-live="polite">
                  已分配{" "}
                  <b>
                    {selected.length} / {game.pending.allocation.total}
                  </b>{" "}
                  个 · 剩余{" "}
                  <b>{game.pending.allocation.total - selected.length}</b> 个
                  <small>
                    每个指示物为10点。只能分配给备战宝可梦，设置完成后统一确认。
                  </small>
                </p>
                <div className="counter-grid">
                  {board(game.players[seat === 0 ? 1 : 0]).map((m, index) => {
                    const option = game.pending!.options.find(
                        (o) => o.id === m.uid,
                      ),
                      count = selected.filter((id) => id === m.uid).length;
                    const position =
                      game.players[seat === 0 ? 1 : 0].active?.uid === m.uid
                        ? "战斗场"
                        : `备战 ${index}`;
                    const label = `${top(m).name} · ${position}`;
                    const total = game.pending!.allocation!.total;
                    const setCount = (value: number) =>
                      setSelected((ids) => {
                        const other = ids.filter((id) => id !== m.uid);
                        const next = Math.min(
                          total - other.length,
                          Math.max(0, Math.trunc(value) || 0),
                        );
                        return [...other, ...Array<string>(next).fill(m.uid)];
                      });
                    return (
                      <article
                        className={`counter-target ${option ? "" : "ineligible"}`}
                        key={m.uid}
                        data-counter-target={m.uid}
                      >
                        <small>
                          {position}
                          {!option ? " · 不可分配" : ""}
                        </small>
                        <button
                          type="button"
                          className="counter-card"
                          aria-label={`查看 ${label} 的卡牌详情`}
                          onClick={() => setZoom(top(m))}
                        >
                          <CardImage card={top(m)} compact />
                        </button>
                        <b>{top(m).name}</b>
                        <small>
                          剩余 HP {Math.max(0, maxHp(m, game) - m.damage)} /{" "}
                          {maxHp(m, game)}
                        </small>
                        <div className="counter-stepper">
                          <button
                            type="button"
                            aria-label={`减少 ${label} 的指示物`}
                            disabled={!option || busy || !count}
                            onClick={() => setCount(count - 1)}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            aria-label={`${label} 的伤害指示物数量`}
                            min={0}
                            max={count + total - selected.length}
                            step={1}
                            value={count}
                            disabled={!option || busy}
                            onChange={(e) => setCount(Number(e.target.value))}
                          />
                          <button
                            type="button"
                            aria-label={`增加 ${label} 的指示物`}
                            disabled={
                              !option || busy || selected.length >= total
                            }
                            onClick={() => setCount(count + 1)}
                          >
                            ＋
                          </button>
                        </div>
                        <small className="counter-preview">
                          {count
                            ? `${count} 个 · ${count * 10} 点${m.damage + count * 10 >= maxHp(m, game) ? " · 将昏厥" : ""}`
                            : option
                              ? "未分配"
                              : "仅展示"}
                        </small>
                      </article>
                    );
                  })}
                </div>
                <button
                  className="primary full"
                  disabled={
                    !enabled ||
                    selected.length !== game.pending.allocation.total
                  }
                  onClick={() =>
                    act({
                      type: "choose",
                      choiceId: game.pending!.id,
                      ids: selected,
                    })
                  }
                >
                  确认分配（{selected.length}/{game.pending.allocation.total}）→
                </button>
              </>
            ) : (
              <>
                <p>
                  请选择{" "}
                  {game.pending.min === game.pending.max
                    ? game.pending.min
                    : `${game.pending.min}–${game.pending.max}`}{" "}
                  项 · 已选 {selected.length}
                </p>
                <div className="choice-grid">
                  {game.pending.options.map((o) => (
                    <div className="choice-option" key={o.id}>
                      <button
                        className={`choice-select ${selected.includes(o.id) ? "selected" : ""}`}
                        aria-pressed={selected.includes(o.id)}
                        disabled={busy}
                        onClick={() =>
                          setSelected((ids) =>
                            ids.includes(o.id)
                              ? ids.filter((id) => id !== o.id)
                              : game.pending!.max === 1
                                ? [o.id]
                                : ids.length < game.pending!.max
                                  ? [...ids, o.id]
                                  : ids,
                          )
                        }
                      >
                        {o.card ? (
                          <CardImage card={def(o.card)} compact />
                        ) : (
                          <span className="choice-symbol">
                            <Mark />
                          </span>
                        )}
                        <b>{o.label}</b>
                        {selected.includes(o.id) && <i>✓</i>}
                      </button>
                      {o.card && (
                        <button
                          type="button"
                          className="choice-details"
                          aria-label={`查看 ${def(o.card).name} 的卡牌详情`}
                          onClick={() => setZoom(def(o.card!))}
                        >
                          卡牌详情 ↗
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  className="primary full"
                  disabled={
                    !enabled ||
                    selected.length < game.pending.min ||
                    selected.length > game.pending.max
                  }
                  onClick={() =>
                    act({
                      type: "choose",
                      choiceId: game.pending!.id,
                      ids: selected,
                    })
                  }
                >
                  确认选择 {selected.length === 0 ? "（不选择）" : ""} →
                </button>
              </>
            )}
          </section>
        </div>
      )}
      {pile && (
        <div className="modal-overlay">
          <section
            className="choice-modal"
            role="dialog"
            aria-modal="true"
            aria-label={pile.title}
          >
            <div className="section-label">
              {pile.title}
              <button onClick={() => setPile(null)}>关闭 ×</button>
            </div>
            <div className="choice-grid">
              {pile.cards.length ? (
                pile.cards.map((c) => (
                  <div key={c.uid}>
                    <CardImage card={def(c)} compact />
                    <small>{def(c).name}</small>
                  </div>
                ))
              ) : (
                <p>这里还没有卡牌。</p>
              )}
            </div>
          </section>
        </div>
      )}
      {zoom && (
        <div className="modal-overlay card-detail-overlay">
          <section
            className="zoom-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${zoom.name} 放大详情`}
          >
            <div className="section-label">
              卡牌详情 · {zoom.name}
              <button onClick={() => setZoom(null)}>关闭 ×</button>
            </div>
            <div className="zoom-content">
              <CardImage card={zoom} />
              <div>
                <h2>{zoom.name}</h2>
                <small>
                  {zoom.set} · {zoom.number}
                </small>
                <CardStats card={zoom} />
                {zoom.abilities?.map((a) => (
                  <p key={a.name}>
                    <b>特性 · {a.name}</b>
                    <br />
                    {a.text}
                  </p>
                ))}
                {zoom.attacks?.map((a) => (
                  <p key={a.name}>
                    <b>
                      {a.name} · {a.damage || "—"}
                    </b>
                    <EnergyCost cost={a.cost} />
                    <br />
                    {a.text}
                  </p>
                ))}
                {zoom.text && <p>{zoom.text.replaceAll("|", "\n")}</p>}
                {zoom.tera && <p>太晶：处于备战区时，不会受到招式伤害。</p>}
                {zoom.prizes === 2 && (
                  <p>ex 规则：昏厥时对手领取 2 张奖赏卡。</p>
                )}
              </div>
            </div>
            {game?.pending && (
              <button
                type="button"
                className="primary full return-to-choice"
                onClick={() => setZoom(null)}
              >
                返回选择
              </button>
            )}
          </section>
        </div>
      )}
      {game && online && synced && <BattleEffects game={game} seat={seat} />}
      {confirm && (
        <div className="modal-overlay">
          <section className="confirm-modal" role="dialog" aria-modal="true">
            <h2>结束这场对局？</h2>
            <p>认输后可以邀请朋友再来一局。</p>
            <div className="button-row">
              <button onClick={() => setConfirm(false)}>继续对战</button>
              <button
                className="primary"
                disabled={!enabled}
                onClick={() => act({ type: "concede" })}
              >
                确认认输
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

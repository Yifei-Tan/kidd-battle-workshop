import { expect, it } from "vitest";
import { parseDeckText, validateCustomDeck } from "../shared/custom-deck";
import { DECKS } from "../shared/catalog";
import { createGame, projectGame } from "../shared/engine";
it("parses, merges and validates a supported 60-card list", () => {
  const text = DECKS.mewtwo.cards.map(([id, n]) => `${id} ${n}`).join("\n");
  expect(parseDeckText("超梦", text).cards).toEqual(DECKS.mewtwo.cards);
  expect(() => parseDeckText("错误", "PSY 60")).toThrow("基础");
  expect(() => parseDeckText("错误", "012 5\nPSY 55")).toThrow("最多4");
  expect(() => parseDeckText("错误", "h6-016 2\nPSY 58")).toThrow();
  expect(() => parseDeckText("错误", "012 2")).toThrow("60");
});
it("uses custom cards while keeping the list out of opponent views", () => {
  const custom = validateCustomDeck({
    name: "自定义",
    cards: [
      ["014", 4],
      ["PSY", 56],
    ],
  });
  const g = createGame(
    "custom",
    ["甲", "乙"],
    ["mewtwo", "dragonite"],
    123,
    false,
    [custom, undefined],
  );
  const p = g.players[0];
  expect(
    [...p.deck, ...p.hand, ...p.prizes].every((c) =>
      ["014", "PSY"].includes(c.def),
    ),
  ).toBe(true);
  expect(projectGame(g, 1).players[0].deckName).toBe("自定义");
  expect(projectGame(g, 1).players[0]).not.toHaveProperty("customDeck");
});

import { Rooms } from "../server/rooms";
import { Store } from "../server/store";
it("persists custom selection, clears ready and locks changes after game starts", () => {
  const store = new Store(":memory:");
  try {
    const rooms = new Rooms(store);
    const a = rooms.create("甲"),
      b = rooms.join(rooms.locate(a).room.code, "乙");
    rooms.connect(a, "a");
    rooms.connect(b, "b");
    rooms.ready(a, true);
    rooms.selectCustomDeck(a, {
      name: "手动",
      cards: [
        ["014", 4],
        ["PSY", 56],
      ],
    });
    expect(rooms.view(a).seats[0].ready).toBe(false);
    expect(rooms.view(b).seats[0].deckName).toBe("手动");
    expect(rooms.view(b).seats[0]).not.toHaveProperty("customDeck");
    rooms.selectDeck(a, "dragonite");
    expect(rooms.view(a).seats[0].deckName).toBeUndefined();
    rooms.selectCustomDeck(a, {
      name: "手动",
      cards: [
        ["014", 4],
        ["PSY", 56],
      ],
    });
    rooms.ready(a, true);
    rooms.ready(b, true);
    expect(rooms.locate(a).room.game!.players[0].customDeck?.name).toBe("手动");
    expect(() =>
      rooms.selectCustomDeck(a, {
        name: "手动",
        cards: [
          ["014", 4],
          ["PSY", 56],
        ],
      }),
    ).toThrow("对局中");
  } finally {
    store.close();
  }
});

import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { CARDS, DECKS } from "../shared/catalog";
import { deckSchema } from "../server/protocol";

describe("expansion source preparation", () => {
  it("namespaces all 54 new numbered cards without replacing existing versions", () => {
    for (let i = 1; i <= 54; i++) {
      const card = CARDS[`h6-${String(i).padStart(3, "0")}`];
      expect(card.set).toBe("CSVH6C");
      expect(card.number).toBe(`${String(i).padStart(3, "0")}/054`);
    }
    expect(CARDS["006"].name).toBe("喷火驼");
    expect(CARDS["h6-006"].name).toBe("阿响的火暴兽");
    expect(CARDS["023"].name).toBe("快龙ex");
    expect(CARDS["h6-023"].name).toBe("列阵兵");
  });
  it("retains exact evolution, tool, special-energy and zero-cost metadata", () => {
    expect(CARDS["h6-020"].evolvesFrom).toBe("竹兰的尖牙陆鲨");
    expect(CARDS["h6-006"].evolvesFrom).toBe("阿响的火岩鼠");
    expect(CARDS["h6-015"].attacks![0].cost).toEqual([]);
    expect(CARDS["046"].tool).toBe(true);
    expect(CARDS["h6-041"].tool).toBe(true);
    expect(CARDS["h6-054"].special).toBe(true);
    expect(CARDS["h6-012"].tera).toBe(false);
    expect(CARDS["h6-023"].tera).toBe(false);
    expect(CARDS["012"].tera).toBe(true);
    expect(CARDS["023"].tera).toBe(true);
  });
  it("ships built-in images locally and matches imported images to exact card printings", () => {
    for (const card of Object.values(CARDS)) {
      if (card.id.startsWith("ai-")) {
        const number = card.number.split("/")[0];
        expect(card.image.toUpperCase(), card.id).toBe(
          (
            "https://tcg.mik.moe/static/img/" +
            encodeURIComponent(card.set) +
            "/" +
            encodeURIComponent(number) +
            ".png"
          ).toUpperCase(),
        );
      } else {
        expect(existsSync(`public${card.image}`), card.id).toBe(true);
      }
    }
  });
  it("does not enable unverified quantities or unsupported decks", () => {
    expect(Object.keys(DECKS).sort()).toEqual(
      [
        "cynthiaKaxia",
        "dragapultDusknoir",
        "camerupt",
        "dragonite",
        "mewtwo",
        "sinistcha",
        "espeon30",
        "umbreon30",
        "ragingbolt",
        "dragapult",
        "gholdengo",
      ].sort(),
    );
    expect(deckSchema.safeParse("camerupt").success).toBe(true);
    for (const id of ["misty", "rocket", "ethan", "cynthia"])
      expect(deckSchema.safeParse(id).success).toBe(false);
  });
});

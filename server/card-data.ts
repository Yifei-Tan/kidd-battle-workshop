import { z } from "zod";
import { lookupRemote } from "../binder/lib/catalog.mjs";
import type { KaxiaDeckPreview, SourceCard } from "../shared/kaxia-import";
import { CARDS } from "../shared/catalog";
import { supportedCards } from "../shared/custom-deck";

const element = z.string().min(1);
const modifier = z.object({ energy: element, value: z.string() }).nullable();
const attributes = z.object({
  energyType: element,
  stage: z.string().min(1),
  hp: z.number().int().positive(),
  retreatCost: z.number().int().nonnegative(),
  weakness: modifier,
  resistance: modifier,
  evolvesFrom: z.string().nullable(),
  attack: z.array(
    z.object({
      name: z.string().min(1),
      text: z.string(),
      cost: z.string(),
      damage: z.string(),
    }),
  ),
  ability: z.array(z.object({ name: z.string().min(1), text: z.string() })),
});

// Only fetch exact missing printings. A description alone omits the printed stats.
export async function prepareCards(
  preview: KaxiaDeckPreview,
  signal: AbortSignal,
  progress: (message: string) => void,
  lookup = lookupRemote,
) {
  const missing = new Set(preview.missingCards.map((c) => c.id));
  const cards: SourceCard[] = [];
  const refresh = preview.missingCards.filter(
    (c) =>
      (!c.category || c.category === "Pokemon") &&
      !attributes.safeParse(c.pokemonAttr).success,
  );
  let count = 0;
  for (const c of preview.sourceCards) {
    signal.throwIfAborted();
    if (!refresh.includes(c)) {
      cards.push(c);
      continue;
    }
    progress(
      "正在补全卡面资料（" + ++count + "/" + refresh.length + "）· " + c.name,
    );
    try {
      const exact = await lookup(c.setCode + " " + c.number);
      signal.throwIfAborted();
      if (
        exact.id !== c.id ||
        exact.name !== c.name ||
        exact.language !== c.language
      )
        throw Error("系列、卡号或名称不匹配");
      if (c.category === "Pokemon" || exact.category === "Pokemon") {
        const result = attributes.safeParse(exact.pokemonAttr);
        if (!result.success)
          throw Error(
            "数据源缺少有效属性：" +
              result.error.issues.map((i) => i.path.join(".")).join("、"),
          );
      }
      cards.push({
        ...c,
        ...exact,
        description: exact.description || c.description,
      });
    } catch (e) {
      if (signal.aborted) throw Error("任务已取消");
      throw Error(
        c.name +
          "（" +
          c.id +
          "）卡面补全失败：" +
          (e as Error).message +
          "。尚未调用 Codex。",
      );
    }
  }
  return {
    schemaVersion: 1,
    cards,
    decks: [preview.source],
    missingIds: [...missing],
    supportedIds: [...supportedCards].filter((id) => !!CARDS[id]),
  };
}

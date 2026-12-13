import { expect, it } from "vitest";
import { applyAction, projectGame } from "../shared/engine";
import { card, choose, fixture, pokemon } from "./helpers";
for (const id of ["kx-CSV5C-119", "m2b-022", "m2c-023"]) {
  it(`${id} stays attached through other actions and restore, then logs its turn-end discard`, () => {
    let g = fixture();
    g.players[0].active = pokemon("kx-CSV10C-004");
    const tool = card(id),
      energy = card("PSY");
    g.players[0].hand = [tool, energy];
    g = applyAction(g, 0, { type: "trainer", card: tool.uid });
    expect(g.pending!.effect).toBe("attachTool");
    g = choose(g, [g.players[0].active!.uid]);
    expect(g.players[0].active!.tools).toEqual([tool]);
    expect(g.players[0].discard).not.toContainEqual(tool);
    expect(g.log.at(-1)).toBe("甲 将 招式学习器 进化 附加于 竹兰的毒蔷薇");
    g = applyAction(JSON.parse(JSON.stringify(g)), 0, {
      type: "attach",
      card: energy.uid,
      target: g.players[0].active!.uid,
    });
    for (const seat of [0, 1] as const)
      expect(projectGame(g, seat).players[0].active!.tools).toEqual([tool]);
    g = applyAction(g, 0, { type: "end" });
    expect(g.players[0].active!.tools).toEqual([]);
    expect(g.players[0].discard.filter((c) => c.uid === tool.uid)).toHaveLength(
      1,
    );
    expect(g.log).toContain(
      "回合结束：竹兰的毒蔷薇 身上的 招式学习器 进化 按卡牌效果放入弃牌区",
    );
  });
}

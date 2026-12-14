import { readFileSync } from "node:fs";

const tasks = {
  effects:
    "牌桌卡牌效果生成。逐张对照既有定义、发动条件和测试前置场面，保留旧卡与规则保护。",
  deck: "卡匣 AI 组卡。对基础和强化方案分别核对库存、进化链、能量、合法目标及发动条件，在原有玩法说明中点明关键依赖。",
  substitution:
    "卡匣 AI 换牌。核对每次替换后的阵营、进化、能量和有效目标，保留锁定卡及数量，在原有替换理由中说明取舍。",
};

export function caseInstructions(task) {
  let cases;
  try {
    cases = readFileSync(
      new URL("../ai-cases.md", import.meta.url),
      "utf8",
    ).trim();
    for (const id of ["01", "02", "03", "04", "05", "06"]) {
      if (!cases.includes("## CASE-" + id + " "))
        throw Error("缺少 CASE-" + id);
    }
  } catch (error) {
    throw Object.assign(
      new Error(
        "无法读取完整的生成案例库 binder/ai-cases.md，请检查文件后重试。",
        { cause: error },
      ),
      { status: 500 },
    );
  }
  if (!Object.hasOwn(tasks, task)) throw Error("未知的 AI 任务");
  return [
    "开始生成前，必须优先完整阅读以下历史失败案例，逐项检查本次任务是否涉及相同问题，输出前再次核对。",
    tasks[task],
    "案例已在下方完整提供，无需自行打开文件。只按本次任务的 JSON schema 输出，不增加案例报告字段。",
    "【历史案例开始】",
    cases,
    "【历史案例结束】",
    "【本次任务】",
    "",
  ].join("\n");
}

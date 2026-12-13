import { z } from "zod";
const uid = z.string().min(1).max(180);
export const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("first"),
    first: z.union([z.literal(0), z.literal(1)]),
  }),
  z.object({
    type: z.literal("place"),
    card: uid,
    position: z.enum(["active", "bench"]),
  }),
  z.object({ type: z.literal("setupDone") }),
  z.object({ type: z.literal("setupReturn"), target: uid }),
  z.object({ type: z.literal("setupReset") }),
  z.object({ type: z.literal("setupEdit") }),
  z.object({ type: z.literal("evolve"), card: uid, target: uid }),
  z.object({ type: z.literal("attach"), card: uid, target: uid }),
  z.object({ type: z.literal("trainer"), card: uid }),
  z.object({ type: z.literal("ability"), target: uid }),
  z.object({
    type: z.literal("attack"),
    index: z.number().int().min(0).max(3),
  }),
  z.object({ type: z.literal("retreat") }),
  z.object({ type: z.literal("stadium") }),
  z.object({ type: z.literal("end") }),
  z.object({ type: z.literal("concede") }),
  z.object({
    type: z.literal("choose"),
    choiceId: uid,
    ids: z.array(uid).max(60),
  }),
]);
export const commandSchema = z.object({
  commandId: uid,
  gameId: uid,
  expectedVersion: z.number().int().nonnegative(),
  action: actionSchema,
});
export const nicknameSchema = z
  .string()
  .trim()
  .min(1, "请输入昵称")
  .max(20, "昵称最多20个字符");
export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-9]{6}$/, "房间码应为6位字母或数字");
export const deckSchema = z.enum([
  "cynthiaKaxia",
  "dragapultDusknoir",
  "ragingbolt",
  "dragapult",
  "gholdengo",
  "mewtwo",
  "dragonite",
  "camerupt",
  "sinistcha",
  "espeon30",
  "umbreon30",
]);

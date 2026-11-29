import { ko } from "./ko.js";
import { en } from "./en.js";
import type { Messages } from "./types.js";
export const MESSAGES: Record<"ko" | "en", Messages> = { ko, en };
export type { Messages, Ctx, Side, AssumedItem } from "./types.js";
export { josa, particle } from "./particle.js";
export type { Pair } from "./particle.js";

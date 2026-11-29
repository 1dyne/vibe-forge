import { ko } from "./ko.js";
import { en } from "./en.js";
import type { Messages } from "./types.js";
export const MESSAGES: Record<"ko" | "en", Messages> = { ko, en };
export type { Messages, Ctx } from "./types.js";

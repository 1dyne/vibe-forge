import type { BodyDesign } from "../types";
import { FLIP_LID } from "./flip-lid";
import { WRIST_POD } from "./wrist-pod";

// 대장이 읽고 고쳐 쓰는 보기. 모양의 틀이 아니다: 이 말로 다른 어떤 모양도 만들 수 있다.
export type BodyExample = Pick<BodyDesign, "source" | "pieces" | "parts" | "moves" | "touches" | "steps"> & { title: string; shows: string };
export const BODY_EXAMPLES: Record<string, BodyExample> = { flip_lid: FLIP_LID, wrist_pod: WRIST_POD };

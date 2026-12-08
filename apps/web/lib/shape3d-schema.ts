import { z } from "zod";
import { SHAPE3D_FAIL_CODES, SHAPE3D_STATES, SHAPE3D_STEPS } from "./shape3d";

// 연결 앱에게서 받는 shape3d 모양(서버 전용). 약속은 docs/SHAPE3D.md.
// 연결 앱은 그래픽카드 이름과 메모리만 알린다. 그 밖의 컴퓨터 정보가 붙어 오면 거절한다(strict).

/** 인사(hello)의 shape3d */
export const Shape3dHello = z.object({
  state: z.enum(SHAPE3D_STATES),
  gpu: z.object({ name: z.string().max(120), vramMb: z.number().int().min(0).max(4_000_000).nullable() }).strict().optional(),
  reason: z.string().max(300).optional()
}).strict();

/** 사건. 글은 넉넉히 받고 담을 때 자른다(lib/helper-relay.ts) */
export const Shape3dEventSchema = z.object({
  type: z.literal("shape3d"),
  state: z.enum(SHAPE3D_STEPS),
  note: z.string().max(2000).optional(),
  uploadId: z.string().uuid().optional(),
  // 모르는 실패 code는 tool_error로 받는다(새 연결 앱이 code를 늘려도 묶음 전체를 거절하지 않게)
  code: z.enum(SHAPE3D_FAIL_CODES).catch("tool_error").optional()
}).strict();

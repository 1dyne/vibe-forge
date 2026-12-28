import { z } from "zod";

// 연결 앱이 코드 작업 턴에서 "무엇을 실행했고 어떤 파일이 바뀌었는지"를 알려 주는 사건(activity)과,
// 사람의 확인을 기다리는 상태(approval). 순수 함수와 스키마만 둔다(화면도 타입을 가져다 쓴다).
//
// 원칙
//   - 받을 때는 넉넉히 받고, 담을 때 잘라 담는다. 길이 하나 때문에 묶음 전체(답의 끝 포함)를 거절하면
//     화면이 끝없이 기다리게 된다.
//   - 명령 원문과 "하지 않은 것"의 원문은 프로젝트 기록에 저장하지 않는다. 명령 줄에는 토큰·비밀번호 같은
//     비밀값이 섞일 수 있고, 달그락은 대화 원문을 저장하지 않는 것이 원칙이다. 기록에는 개수와,
//     연결 앱이 스스로 적은 한 일 요약, 바뀐 파일 이름만 남긴다(docs/HELPER-CODING.md).

/** 화면에 흘려보낼 때의 상한(연결 앱 workspace.mjs의 activityData와 같은 숫자) */
export const ACTIVITY_LIMITS = { commands: 60, commandChars: 300, ops: 40, opChars: 80, summaryChars: 300, denied: 20, whatChars: 300, whyChars: 200, files: 200, removed: 100, pathChars: 300 } as const;
/** 프로젝트 기록에 남길 때의 상한 */
export const WORK_LIMITS = { ops: 20, summaryChars: 200, files: 30, pathChars: 200 } as const;

export type HelperActivity = {
  commands: Array<{ command: string; by: string }>;
  ops: Array<{ op: string; ok: boolean; summary: string }>;
  denied: Array<{ what: string; why: string }>;
  files: string[];
  removed: string[];
};

/** 프로젝트 기록(대화의 그 답)에 남는 좁은 요약. 명령 원문은 없다 */
export type HelperWork = {
  /** 이 턴의 일 번호. 같은 화면에 아직 남아 있는 자세한 목록과 짝을 맞출 때만 쓴다 */
  jobId: string;
  commandCount: number;
  deniedCount: number;
  ops: Array<{ op: string; ok: boolean; summary: string }>;
  files: string[];
  fileCount: number;
  removedCount: number;
};

const loose = z.string().max(4000);
/** /api/helper/jobs/[id]가 받는 모양. 넉넉히 받고 clipActivity로 자른다 */
export const ActivityEvent = z.object({
  type: z.literal("activity"),
  commands: z.array(z.object({ command: loose, by: z.string().max(40).default("ai") }).strict()).max(500).default([]),
  ops: z.array(z.object({ op: z.string().max(200), ok: z.boolean(), summary: loose }).strict()).max(500).default([]),
  denied: z.array(z.object({ what: loose, why: loose }).strict()).max(500).default([]),
  files: z.array(loose).max(2000).default([]),
  removed: z.array(loose).max(2000).default([])
}).strict();

export const APPROVAL_KINDS = ["coding", "command", "upload", "library", "device", "network", "other"] as const;
export const APPROVAL_STATES = ["waiting", "allowed", "denied", "no_answer", "no_window"] as const;
export type ApprovalKind = typeof APPROVAL_KINDS[number];
export type ApprovalState = typeof APPROVAL_STATES[number];
/** 사람의 확인을 기다린다(waiting) → 답이 났다(그 밖의 값). web이면 화면의 허락 단추(app/helper-asks.tsx)로 답한다 */
export const ApprovalEvent = z.object({ type: z.literal("approval"), state: z.enum(APPROVAL_STATES), kind: z.enum(APPROVAL_KINDS).catch("other"), label: z.string().max(2000).default(""), web: z.boolean().optional() }).strict();

export const APPROVAL_LABEL: Record<ApprovalKind, string> = { coding: "코딩 권한", command: "명령 실행", upload: "보드에 펌웨어 올리기", library: "Arduino 라이브러리 받기", device: "같은 네트워크의 기기에 설치·실행", network: "인터넷 연결", other: "사람 확인이 필요한 일" };

const clip = (text: unknown, n: number) => { const s = String(text ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/** 받은 activity를 상한에 맞춰 자른다 */
export function clipActivity(input: Partial<HelperActivity>): HelperActivity {
  const L = ACTIVITY_LIMITS;
  return {
    commands: (input.commands ?? []).slice(0, L.commands).map((c) => ({ command: clip(c.command, L.commandChars), by: clip(c.by ?? "ai", 20) || "ai" })),
    ops: (input.ops ?? []).slice(0, L.ops).map((o) => ({ op: clip(o.op, L.opChars), ok: !!o.ok, summary: clip(o.summary, L.summaryChars) })),
    denied: (input.denied ?? []).slice(0, L.denied).map((d) => ({ what: clip(d.what, L.whatChars), why: clip(d.why, L.whyChars) })),
    files: (input.files ?? []).slice(0, L.files).map((p) => clip(p, L.pathChars)),
    removed: (input.removed ?? []).slice(0, L.removed).map((p) => clip(p, L.pathChars))
  };
}

export const activityEmpty = (a: HelperActivity | null | undefined) => !a || !(a.commands.length || a.ops.length || a.denied.length || a.files.length || a.removed.length);

/** 프로젝트 기록에 남길 요약. 명령 원문과 하지 않은 것의 원문은 넣지 않는다(개수만) */
export function workSummary(activity: HelperActivity, jobId: string): HelperWork {
  const W = WORK_LIMITS;
  return {
    jobId,
    commandCount: activity.commands.length,
    deniedCount: activity.denied.length,
    ops: activity.ops.slice(0, W.ops).map((o) => ({ op: o.op, ok: o.ok, summary: clip(o.summary, W.summaryChars) })),
    files: activity.files.slice(0, W.files).map((p) => clip(p, W.pathChars)),
    fileCount: activity.files.length,
    removedCount: activity.removed.length
  };
}

// 연결 앱은 답의 끝에 같은 목록을 글로도 붙인다(workspace.mjs의 activityText). activity 사건으로 따로 받은
// 턴에서는 그 글 목록을 떼어 낸다: 화면에 같은 것이 두 번 보이지 않고, 명령 원문이 기록에 남지 않는다.
const REPORT_HEAD = /^(연결 앱이 한 일|실행한 명령 \(작업 폴더 안에서\)|하지 않은 것 \(막았거나 허락을 받지 못했어요\)|만들거나 바꾼 파일 \(내 컴퓨터의 .*\)|지워진 파일)$/;
export function stripActivityReport(text: string): string {
  const blocks = String(text ?? "").split(/\n{2,}/);
  while (blocks.length) {
    const lines = blocks[blocks.length - 1].split("\n");
    if (!REPORT_HEAD.test(lines[0].trim()) || lines.length < 2 || !lines.slice(1).every((line) => line.startsWith("- "))) break;
    blocks.pop();
  }
  return blocks.join("\n\n").trim();
}

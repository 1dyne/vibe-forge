import type { LocalProject } from "../project-types";
import { sealTo } from "./crypto";
import { activeDevices, OPERATOR_OWNER, patchDevice, pushEvents, type DeviceRow } from "./store";

// 달그락에서 생긴 일을 기기 알림으로 바꾼다.
//
// 알림에는 대화 원문·사용자가 적은 글·개인정보를 넣지 않는다. 종류, 서버가 정해 둔 짧은 제목,
// 프로젝트 이름, 시각, 중요도, 그리고 작은 화면·LED가 그대로 쓸 색과 아이콘 코드만 넣는다.
// 프로젝트 저장소가 기록을 쓸 때 앞뒤를 견주어(fingerprint) 만든다. 그래서 커넥터·연결 앱·웹 안 AI·
// 사람의 화면 조작 어느 길로 바뀌어도 같은 알림이 나온다.

export const NOTICE_KINDS = ["reply", "approval", "check", "stage", "qa", "notice", "bug", "suggest"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export type Level = "info" | "warn" | "urgent";

export const KIND_INFO: Record<NoticeKind, { label: string; help: string; color: string; icon: string; operatorOnly?: boolean }> = {
  reply: { label: "AI 답 도착", help: "달그락이 답을 남겼을 때", color: "3B82F6", icon: "chat" },
  approval: { label: "확인·승인 필요", help: "사람이 확인하거나 승인해야 다음으로 갈 때", color: "F59E0B", icon: "hand" },
  check: { label: "설계 검사: 꼭 고칠 문제", help: "설계 검사에서 고치지 않으면 안 되는 문제가 나왔을 때", color: "EF4444", icon: "alert" },
  stage: { label: "조립·테스트 단계 변화", help: "단계가 바뀌거나 조립·테스트 결과가 적혔을 때", color: "22C55E", icon: "step" },
  qa: { label: "QA 문제 등록·해결", help: "써 보다 찾은 문제가 적히거나 해결됐을 때", color: "F97316", icon: "bug" },
  notice: { label: "운영자 공지", help: "달그락 대장간 운영자가 알릴 것이 있을 때", color: "A855F7", icon: "horn" },
  bug: { label: "버그 리포트 접수", help: "사용자가 문제를 적었을 때(운영자 기기만)", color: "EC4899", icon: "bug", operatorOnly: true },
  // 건의(lib/suggestions). 제목은 서버가 정한 글(종류와 서버가 아는 주제 이름)이고, 사람이 쓴 글·누구인지는 넣지 않는다
  suggest: { label: "건의 접수", help: "사용자가 개발자에게 건의를 보냈을 때(운영자 기기만)", color: "14B8A6", icon: "chat", operatorOnly: true }
};

/** 기기가 받는 알림 한 건. 이름이 짧은 것은 작은 기기의 메모리 때문이다 */
export type DeviceNotice = {
  /** 종류 */ k: NoticeKind;
  /** 제목(40자 이하, 서버가 정한 문장) */ t: string;
  /** 프로젝트 이름(24자 이하). 프로젝트와 무관하면 빈 글 */ p: string;
  /** 시각(ISO 8601, UTC) */ at: string;
  /** 중요도 */ lv: Level;
  /** 색(RRGGBB) */ c: string;
  /** 아이콘 코드 */ i: string;
};

export const TITLE_MAX = 40;
export const PROJECT_MAX = 24;
const clip = (text: string, max: number) => { const flat = text.replace(/\s+/g, " ").trim(); return [...flat].length > max ? `${[...flat].slice(0, max - 1).join("")}…` : flat; };

export function makeNotice(kind: NoticeKind, title: string, projectName: string, level: Level = "info", at = new Date().toISOString()): DeviceNotice {
  return { k: kind, t: clip(title, TITLE_MAX), p: clip(projectName, PROJECT_MAX), at, lv: level, c: level === "urgent" ? "EF4444" : KIND_INFO[kind].color, i: KIND_INFO[kind].icon };
}

/** 앞뒤를 견줄 때 보는 것만 추린 모습. 프로젝트 전체를 복사하지 않으려고 둔다 */
export type Fingerprint = {
  replies: number; phase: string; buildAt: string | null; circuitApproved: boolean; mockupApproved: boolean; blocked: number;
  asks: string[]; proposals: number; qaOpen: string[]; qaAll: number; reports: number; tests: string; released: string; contractAt: string | null;
};

export function fingerprint(project: LocalProject): Fingerprint {
  const issues = project.qa?.issues ?? [];
  return {
    replies: project.messages.reduce((n, m) => n + (m.role === "assistant" ? 1 : 0), 0),
    phase: project.workflow?.phase ?? "brainstorm",
    buildAt: project.build?.createdAt ?? null,
    circuitApproved: !!project.workflow?.circuitApprovedAt,
    mockupApproved: !!project.workflow?.mockupApprovedAt,
    blocked: (project.build?.checks ?? []).filter((c) => c.verdict === "fail" && c.severity === "blocked").length,
    asks: (project.board?.cards ?? []).filter((c) => c.turn === "person").map((c) => c.id),
    proposals: (project.revision?.proposals ?? []).filter((p) => p.status === "proposed").length,
    qaOpen: issues.filter((i) => i.status === "open").map((i) => i.id),
    qaAll: issues.length,
    reports: project.assemblyReports?.length ?? 0,
    tests: (project.testPlan?.cases ?? []).map((c) => (c.result?.status ?? "-")[0]).join(""),
    released: `${project.release?.current ?? 1}:${project.release?.status ?? "building"}`,
    contractAt: project.dataContract?.updatedAt ?? null
  };
}

const PHASE: Record<string, string> = { brainstorm: "아이디어 정리", circuit: "회로", mockup: "3D 목업", handoff: "조립 준비", workshop: "대장간" };

/** 프로젝트가 바뀐 앞뒤를 견주어 알림을 만든다. 글은 모두 서버가 정한 문장이다 */
export function diffNotices(before: Fingerprint | null, after: Fingerprint, projectName: string, at = new Date().toISOString()): DeviceNotice[] {
  if (!before) return [];
  const out: DeviceNotice[] = [];
  const add = (kind: NoticeKind, title: string, level: Level = "info") => out.push(makeNotice(kind, title, projectName, level, at));
  if (after.replies > before.replies) add("reply", "달그락의 답이 도착했어요");
  if (after.blocked > before.blocked) add("check", `꼭 고칠 문제가 ${after.blocked}개 있어요`, "urgent");
  if (after.buildAt && after.buildAt !== before.buildAt && !after.circuitApproved) add("approval", "설계를 보고 빌드 시작을 눌러 주세요", "warn");
  if (after.phase !== before.phase) {
    add("stage", `${PHASE[after.phase] ?? after.phase} 단계로 넘어갔어요`);
    if (after.phase === "mockup" && !after.mockupApproved) add("approval", "3D 목업을 보고 승인해 주세요", "warn");
  }
  const newAsks = after.asks.filter((id) => !before.asks.includes(id)).length;
  if (newAsks) add("approval", newAsks > 1 ? `확인할 일이 ${newAsks}개 생겼어요` : "확인해 주실 일이 생겼어요", "warn");
  if (after.proposals > before.proposals) add("approval", "수정안을 보고 골라 주세요", "warn");
  if (after.reports > before.reports) add("stage", "조립 결과가 적혔어요");
  if (after.tests !== before.tests && after.tests.length) {
    const failed = [...after.tests].filter((s) => s === "f").length, wasFailed = [...before.tests].filter((s) => s === "f").length;
    add("stage", failed > wasFailed ? "테스트에서 안 맞는 결과가 나왔어요" : "테스트 결과가 적혔어요", failed > wasFailed ? "warn" : "info");
  }
  if (after.released !== before.released) add("stage", after.released.endsWith("complete") ? "이번 버전을 완성했어요" : "다음 버전을 시작했어요");
  const opened = after.qaOpen.filter((id) => !before.qaOpen.includes(id)).length;
  const closed = before.qaOpen.filter((id) => !after.qaOpen.includes(id)).length;
  if (opened) add("qa", opened > 1 ? `문제가 ${opened}개 적혔어요` : "문제가 하나 적혔어요", "warn");
  if (closed) add("qa", closed > 1 ? `문제 ${closed}개가 정리됐어요` : "문제 하나가 정리됐어요");
  return out;
}

const wants = (device: DeviceRow, kind: NoticeKind) => !device.mutedKinds.includes(kind) && (!KIND_INFO[kind].operatorOnly || device.ownerId === OPERATOR_OWNER);
export const eventLabel = (deviceId: string) => `event:${deviceId}`;

async function deliver(devices: DeviceRow[], notices: DeviceNotice[]): Promise<number> {
  const items = devices.flatMap((device) => notices.filter((n) => wants(device, n.k)).map((n) => ({ deviceId: device.id, body: sealTo(device.publicKey, n, eventLabel(device.id)) })));
  await pushEvents(items);
  return items.length;
}

/** 한 사람의 프로젝트에서 생긴 알림: 그 프로젝트에 묶인 기기와 계정 기기로 간다 */
export async function emitForProject(ownerId: string, projectId: string, notices: DeviceNotice[]): Promise<number> {
  if (!notices.length) return 0;
  const devices = (await activeDevices(ownerId)).filter((d) => d.projectId === null || d.projectId === projectId);
  return devices.length ? deliver(devices, notices) : 0;
}

/** 운영자 계정의 기기(운영자 키링)로 가는 알림 */
export async function emitToOperator(notices: DeviceNotice[]): Promise<number> {
  if (!notices.length) return 0;
  const devices = await activeDevices(OPERATOR_OWNER);
  return devices.length ? deliver(devices, notices) : 0;
}

/** 운영자 공지: 끊기지 않은 모든 기기로 간다. 제목은 운영자가 쓴 글이다 */
export async function broadcastNotice(title: string, level: Level = "info"): Promise<number> {
  return deliver(await activeDevices(), [makeNotice("notice", title, "", level)]);
}

const QA_KIND: Record<string, string> = { design: "설계", guide: "안내", part: "부품", firmware: "펌웨어", software: "앱", usability: "쓰기 불편" };
const QA_SEVERITY: Record<string, string> = { must: "못 써요", should: "고치면 좋아요", nice: "여유 있을 때" };

/**
 * 프로젝트 저장소가 기록을 쓴 뒤에 부른다. 실패해도 저장을 막지 않는다.
 * 사용자가 적은 QA 문제는 운영자 키링에도 간다: 종류와 심각도만, 프로젝트 이름과 글은 빼고.
 */
export function projectChanged(before: Fingerprint | null, project: LocalProject): void {
  const ownerId = project.ownerId ?? OPERATOR_OWNER;
  let after: Fingerprint;
  try { after = fingerprint(project); } catch { return; }
  const notices = diffNotices(before, after, project.name);
  const fresh = before ? (project.qa?.issues ?? []).filter((i) => i.status === "open" && !before.qaOpen.includes(i.id) && before.qaAll < after.qaAll) : [];
  const contractChanged = !!before && before.contractAt !== after.contractAt;
  if (!notices.length && !fresh.length && !contractChanged) return;
  const contract = project.dataContract ?? null;
  void (async () => {
    if (notices.length) await emitForProject(ownerId, project.id, notices);
    if (project.ownerId && fresh.length) await emitToOperator(fresh.map((issue) => makeNotice("bug", `문제 접수: ${QA_KIND[issue.kind] ?? "기타"} · ${QA_SEVERITY[issue.severity] ?? ""}`, "", issue.severity === "must" ? "urgent" : "warn")));
    if (contractChanged) await syncContract(ownerId, project.id, contract);
  })().catch((error) => console.error("device notify failed", error instanceof Error ? error.message : "unknown error"));
}

export const contractLabel = (deviceId: string) => `contract:${deviceId}`;
export type ContractCopy = { format: "kv" | "csv" | "json"; messages: NonNullable<LocalProject["dataContract"]>["messages"]; updatedAt: string };

/** 프로젝트의 데이터 약속 사본을 그 프로젝트의 기기 상자에 넣는다. 기기 요청은 프로젝트를 열 수 없어서 이 사본으로 줄을 검사한다 */
export async function syncContract(ownerId: string, projectId: string, contract: LocalProject["dataContract"] | null): Promise<void> {
  for (const device of (await activeDevices(ownerId)).filter((d) => d.projectId === projectId)) {
    if ((contract?.updatedAt ?? null) === device.contractAt) continue;
    const copy: ContractCopy | null = contract ? { format: contract.format, messages: contract.messages, updatedAt: contract.updatedAt } : null;
    await patchDevice(device.id, { contract: copy ? sealTo(device.publicKey, copy, contractLabel(device.id)) : null, contractAt: copy?.updatedAt ?? null });
  }
}

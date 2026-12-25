import { readSeed, type Seed } from "./seed";
import { MAKER } from "./classify";
import { linkForgeToUser } from "./village-store";
import { createProject, listProjects, mutateProject } from "../local-project-store";
import { workflowFor } from "../workflow";
import { referencesFromOnboarding } from "./seed-refs";
import { SEED_REPLY_HEAD } from "./seed-reply";

export type ClaimedSeed = { projectId: string; name: string; kind: Seed["kind"]; created: boolean };

// 온보딩에서 스케치한 아이디어(쪽지)를 이 계정의 첫 프로젝트로 만든다.
// 한 일: (1) 온보딩의 내 대장간(마을의 방)을 이 계정에 묶는다 (2) 그 아이디어로 프로젝트를 하나 만든다.
// 같은 쪽지를 두 번 내도 프로젝트는 하나만 생긴다. 쪽지를 읽지 못하면 null.
// 부르는 쪽이 이 사람의 기록 열쇠를 열어 둔 채로 불러야 한다(withVault / withViewerVault).
export async function claimSeed(userId: string, token: string | null | undefined): Promise<ClaimedSeed | null> {
  const seed = readSeed(token);
  if (!seed) return null;
  // 마을의 방과 계정을 서로 가리키게 한다. 이미 다른 계정에 묶인 방은 건드리지 않는다.
  if (seed.forgeId) await linkForgeToUser(seed.forgeId, userId);
  const stamp = `seed:${seed.at}`;
  const mine = await listProjects(userId);
  const existing = mine.find((p) => p.seedStamp === stamp);
  if (existing) return { projectId: existing.id, name: existing.name, kind: seed.kind, created: false };
  // 24자에서 자르면 낱말 중간·뒤 빈칸이 남아 파일 이름이 "…세 주는 -첫대화"처럼 됐다: 빈칸에서 끊고 다듬는다
  const whole = (seed.fireName || seed.idea).replace(/\s+/g, " ").trim();
  const name = whole.length <= 24 ? whole : (whole.slice(0, 24).replace(/\s+\S*$/, "") || whole.slice(0, 24)).trim();
  const reply = `${SEED_REPLY_HEAD}\n\n“${seed.idea}”${seed.sentence ? `\n${seed.sentence}` : ""}\n\n${MAKER[seed.kind].name}의 일로 보여요. 여기서부터 같이 구체적으로 만들어 가요. 먼저 몇 가지만 확인할게요.`;
  const project = await createProject(seed.idea, { projectName: name, oneLiner: seed.sentence || seed.idea, reply, slotUpdates: [], tasks: [] } as never, "mock", [], { ownerId: userId, origin: "web" });
  const updated = await mutateProject(project.id, (p) => { p.seedStamp = stamp; const refs = referencesFromOnboarding(seed.refs); if (refs.length) p.references = refs; const w = workflowFor(p); if (!w.profile.coreBehavior.trim()) w.profile = { ...w.profile, coreBehavior: [seed.idea, seed.sentence].filter(Boolean).join(" — ").slice(0, 1800) }; p.workflow = w; });
  return { projectId: updated.id, name: updated.name, kind: seed.kind, created: true };
}

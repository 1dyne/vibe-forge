"use client";
import { stageCardFor } from "../lib/project-kind";
import type { LocalProject } from "../lib/project-types";

// 온보딩에서 가져온 아이디어로 만든 첫 프로젝트에서, 한 번 누르면 달그락 AI가 조립 설명서(Instruction)를 만들게 하는 카드.
// 알파 피드백 "신기한데 내 회로도는 언제 보여지냐"의 답. 저절로 돈을 쓰지 않도록 사람이 눌러야만 시작한다.
// 다 만든 조립 설명서를 보여 주는 화면("이대로 만들게요 / 바꾸고 싶어요")은 P2가 만든다. 여기는 시작 버튼만.

export const INSTRUCTION_TEXT = "내 조립 설명서를 만들어 주세요. 모르는 건 묻지 말고 처음 만드는 사람 기준으로 정해 주시고, 가정한 건 표시해 주세요.";

/** 온보딩에서 온 프로젝트이고, 아직 형태도 설계도도 회로도 없을 때만 보인다 */
// 처음 시작하는 기본 길은 조립 설명서(운영자 결정, 2026-12-02): 온보딩에서 온 프로젝트뿐 아니라 새로 만든 하드웨어 프로젝트도
// 아직 설계가 하나도 없으면 이 카드를 먼저 보인다. 사람이 "하나씩 정하며 만들게요"를 고르면(startMode step) 대화형 체크리스트로 간다.
export const wantsInstruction = (project: LocalProject | null) => !!project && project.startMode !== "step" && !project.productForm && !project.build && !project.buildPlan && stageCardFor(project).kind !== "software";

export default function InstructionCard({ path, busy, onStart, onStep }: { path: "helper" | "server" | "own" | null; busy: boolean; onStart: () => void; onStep?: () => void }) {
  return <div className="intake-card first-design-card">
    <strong>내 조립 설명서를 받아 볼까요?</strong>
    <p>한 번 누르면 달그락이 묻지 않고 <b>완성품 모양 → 설계도와 어림 비용 → 회로 → 하우징 → 조립 순서</b>까지 만들어요. 모르는 것은 처음 만드는 사람 기준으로 정하고 “가정했어요”라고 표시해요. 몇 분 걸려요.</p>
    <p className="muted"><small>{path === "server" ? "달그락 AI가 만들고, 쓴 만큼 잔액에서 빠져요. 보통 0.5달러(약 700원) 안팎이에요(어림값)." : path === "helper" ? "내 컴퓨터의 연결 앱이 만들어요. 잔액은 줄지 않아요." : "내 AI를 연결하면 시작할 수 있어요."}</small></p>
    <div className="first-design-actions"><button className="primary" disabled={busy || path === "own" || path === null} onClick={onStart}>내 조립 설명서 받기 →</button>
    {onStep && <button className="link-button" disabled={busy} onClick={onStep}>하나씩 정하며 만들게요</button>}</div>
  </div>;
}

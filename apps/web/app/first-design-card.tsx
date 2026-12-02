"use client";
import type { LocalProject } from "../lib/project-types";

// 온보딩에서 가져온 아이디어로 만든 첫 프로젝트에서, 한 번 누르면 달그락 AI가 첫 설계까지 가게 하는 카드.
// 알파 피드백 "신기한데 내 회로도는 언제 보여지냐"의 답. 저절로 돈을 쓰지 않도록 사람이 눌러야만 시작한다.

export const FIRST_DESIGN_TEXT = "내 회로 미리보기까지 가 보고 싶어요. 꼭 필요한 것만 물어보고, 완성품 모양과 설계도, 회로 초안까지 만들어 주세요.";

/** 온보딩에서 온 프로젝트이고, 아직 형태도 회로도 없을 때만 보인다 */
export const wantsFirstDesign = (project: LocalProject | null) => !!project && !!project.seedStamp && !project.productForm && !project.build && !project.buildPlan;

export default function FirstDesignCard({ path, busy, onStart }: { path: "helper" | "server" | "own" | null; busy: boolean; onStart: () => void }) {
  return <div className="intake-card first-design-card">
    <strong>내 회로 미리보기까지 가 볼까요?</strong>
    <p>한 번 누르면 달그락이 꼭 필요한 것만 두세 가지 묻고, 이어서 <b>완성품 모양 → 전체 설계도 → 회로 초안</b>까지 만들어요. 다 되면 오른쪽 작업대에서 내 회로를 볼 수 있어요.</p>
    <p className="muted"><small>{path === "server" ? "달그락 AI가 답하고, 쓴 만큼 잔액에서 빠져요. 보통 0.3달러(약 400원) 안팎이에요(어림값)." : path === "helper" ? "내 컴퓨터의 연결 앱이 답해요. 잔액은 줄지 않아요." : "내 AI를 연결하면 시작할 수 있어요."}</small></p>
    <button className="primary" disabled={busy || path === "own" || path === null} onClick={onStart}>내 회로 미리보기까지 가 보기 →</button>
  </div>;
}

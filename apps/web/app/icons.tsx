import type { SVGProps } from "react";

// 달그락 캐릭터는 굵은 먹선에 둥근 모서리, 면은 비운 손그림이다. 그런데 화면의 아이콘은
// 이모지(🗑 ⚙ 🔗 💻)여서 글꼴과 플랫폼에 따라 제각각 그려지고, 캐릭터와 따로 놀았다.
// 같은 선으로 다시 그린다: 굵기 1.7, 둥근 끝과 이음, 면은 비우고 색은 글자색을 따른다.
// 대장간에 있는 물건으로 고를 수 있으면 그렇게 했다(작업대는 모루, 제작 프로필은 망치).
function Ink({ children, size = 15, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="ink-icon" {...rest}>{children}</svg>;
}

export const IconPlus = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M10 4.4v11.2M4.4 10h11.2" /></Ink>;

// 작업 책상 — 작업대. 처음엔 모루로 그렸는데 "작업대"로 읽히지 않았다.
// 상판 위에 만들던 것이 놓여 있어야 '작업 중인 책상'으로 보인다.
export const IconDesk = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M2.4 8.6h15.2" /><path d="M4.6 8.6v7.6M15.4 8.6v7.6" /><path d="M4.6 13.2h10.8" />
  <path d="M7.8 4.8h4.4v3.8H7.8z" />
</Ink>;

// 망치 — 제작 프로필(가진 장비와 경험)
export const IconHammer = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M4.2 15.8 11 9" /><path d="M9.3 5.6 8 6.9l4.6 4.6 1.3-1.3" />
  <path d="M11.4 3.6 9.3 5.6l5.2 5.2 2-2c.6-.6.6-1.6 0-2.2l-3-3a1.6 1.6 0 0 0-2.1 0Z" />
</Ink>;

// 3D 프린터 — 메이커스페이스. 처음엔 네모 상자로 그렸더니 바로 옆 '개발 연결'(노트북)과
// 구분이 안 됐다. 열린 문틀 모양 뼈대에 가로 레일, 매달린 노즐, 바닥판 위에 출력 중인
// 덩어리를 두어 프린터로 읽히게 했다.
export const IconPrinter = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M3.6 16.4V3.6h12.8v12.8" /><path d="M3.6 7.2h12.8" />
  <path d="M10 7.2v1.5" /><path d="M8.9 8.7h2.2l-1.1 1.6z" />
  <path d="M8.2 11.8h3.6v2.9H8.2z" /><path d="M5.6 14.7h8.8" />
</Ink>;

export const IconTrash = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M3.9 5.6h12.2" /><path d="M8 5.6V4.2c0-.5.4-.9.9-.9h2.2c.5 0 .9.4.9.9v1.4" />
  <path d="M5.4 5.6 6.2 16c0 .5.5.9 1 .9h5.6c.5 0 1-.4 1-.9l.8-10.4" />
  <path d="M8.6 8.5v5.2M11.4 8.5v5.2" />
</Ink>;

export const IconPencil = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M13.2 3.6 16.4 6.8 7.6 15.6 3.6 16.4l.8-4z" /><path d="M11.6 5.2l3.2 3.2" />
</Ink>;

export const IconLink = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M8.4 11.6a3 3 0 0 0 4.3 0l2.4-2.4a3 3 0 0 0-4.3-4.3l-1.2 1.2" />
  <path d="M11.6 8.4a3 3 0 0 0-4.3 0l-2.4 2.4a3 3 0 0 0 4.3 4.3l1.2-1.2" />
</Ink>;

export const IconLaptop = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M5 4.6h10v7.6H5z" /><path d="M2.8 14.6h14.4" /><path d="M8.2 7.6 6.8 9l1.4 1.4M11.8 7.6 13.2 9l-1.4 1.4" />
</Ink>;

export const IconUndo = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M4.2 9.2a6 6 0 1 1 1.4 5" /><path d="M3.4 4.8v4.4h4.4" />
</Ink>;

export const IconPeople = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M7.4 9.2a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8Z" />
  <path d="M2.8 16c0-2.5 2-4.2 4.6-4.2s4.6 1.7 4.6 4.2" />
  <path d="M13 4.8a2.3 2.3 0 0 1 0 4.4" /><path d="M14.2 11.9c1.8.4 3 1.9 3 4.1" />
</Ink>;

export const IconPerson = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M10 9.6a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z" />
  <path d="M4.4 16.4c0-2.9 2.4-4.9 5.6-4.9s5.6 2 5.6 4.9" />
</Ink>;

// 펼친 책 — 사용법 다시 보기
export const IconBook = (p: SVGProps<SVGSVGElement>) => <Ink {...p}>
  <path d="M10 5.6v10.2" /><path d="M10 5.6C8.4 4.3 6.4 3.8 3.6 3.8v10.2c2.8 0 4.8.5 6.4 1.8" />
  <path d="M10 5.6c1.6-1.3 3.6-1.8 6.4-1.8v10.2c-2.8 0-4.8.5-6.4 1.8" />
</Ink>;

// 접고 펴는 화살표. 글자(⌄ ›)로 쓰면 글꼴마다 굵기와 높이가 달라서 선으로 그린다.
export const IconChevron = ({ open = false, ...p }: SVGProps<SVGSVGElement> & { open?: boolean }) => <Ink size={13} {...p}>
  {open ? <path d="m5.4 7.8 4.6 4.6 4.6-4.6" /> : <path d="m7.8 5.4 4.6 4.6-4.6 4.6" />}
</Ink>;
// 목록 열기(가로 세 줄)와 닫기(가위표)
export const IconMenu = (p: SVGProps<SVGSVGElement>) => <Ink size={17} {...p}><path d="M3.6 5.6h12.8M3.6 10h12.8M3.6 14.4h12.8" /></Ink>;
export const IconClose = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="m5 5 10 10M15 5 5 15" /></Ink>;

// 이모지(🔥 ⚠ ✅ 💡 …)를 대신하는 선 그림. 이모지는 글꼴·기기마다 색과 모양이 달라 화면이 조잡해 보였다.
export const IconFlame = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M10 2.8c.6 2.6 4.4 4.4 4.4 8.6a4.4 4.4 0 0 1-8.8 0c0-1.6.7-2.8 1.6-3.8.2 1.2.8 1.9 1.6 2.2C8.4 7.6 9 5 10 2.8Z" /></Ink>;
export const IconWarn = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M10 3.4 17.2 16H2.8Z" /><path d="M10 8.2v3.6M10 13.9v.1" /></Ink>;
export const IconCheck = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="m4.6 10.4 3.6 3.6 7.2-7.6" /></Ink>;
export const IconQuestion = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M7.6 7.6a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.2 1-1.2 1.9M10 14.4v.1" /></Ink>;
export const IconBulb = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M7.4 12.6a4.4 4.4 0 1 1 5.2 0c-.4.3-.6.8-.6 1.3v.5H8v-.5c0-.5-.2-1-.6-1.3Z" /><path d="M8.4 16.8h3.2" /></Ink>;
export const IconHand = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M6.6 10.6V5.6a1.1 1.1 0 0 1 2.2 0v3.8V4.4a1.1 1.1 0 0 1 2.2 0v5-3.6a1.1 1.1 0 0 1 2.2 0v4.2-2a1.1 1.1 0 0 1 2.2 0v4.4c0 2.8-2 4.8-4.8 4.8-2.2 0-3.4-.8-4.6-2.6L4.2 12.4a1.1 1.1 0 0 1 1.8-1.2l.6.8" /></Ink>;
export const IconCamera = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M3.4 6.8h3l1.2-1.8h4.8l1.2 1.8h3v8.6H3.4z" /><circle cx="10" cy="11" r="2.6" /></Ink>;
export const IconPlug = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M7.4 3.4v3.4M12.6 3.4v3.4M5.6 6.8h8.8v2.6a4.4 4.4 0 0 1-8.8 0zM10 13.8v2.8" /></Ink>;
export const IconWrench = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M12.9 3.6a3.6 3.6 0 0 0-3.3 5L3.8 14.4a1.3 1.3 0 0 0 1.8 1.8l5.8-5.8a3.6 3.6 0 0 0 5-3.3l-2.2 2.2-2-.4-.4-2z" /></Ink>;
export const IconRuler = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M3 12.6 12.6 3l4.4 4.4L7.4 17zM6.6 11l1.4 1.4M9 8.6l1.4 1.4M11.4 6.2l1.4 1.4" /></Ink>;
export const IconGear = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><circle cx="10" cy="10" r="2.4" /><path d="M10 3.2v2M10 14.8v2M3.2 10h2M14.8 10h2M5.2 5.2l1.4 1.4M13.4 13.4l1.4 1.4M5.2 14.8l1.4-1.4M13.4 6.6l1.4-1.4" /></Ink>;
export const IconPlay = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M7 4.8v10.4l8.2-5.2z" /></Ink>;
export const IconPause = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="M7 5v10M13 5v10" /></Ink>;
export const IconPrev = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="m12 5.4-4.6 4.6 4.6 4.6" /></Ink>;
export const IconNext = (p: SVGProps<SVGSVGElement>) => <Ink {...p}><path d="m8 5.4 4.6 4.6-4.6 4.6" /></Ink>;

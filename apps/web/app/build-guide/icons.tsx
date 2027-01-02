import type { ReactNode, SVGProps } from "react";
import type { OutcomeIcon, SafetyDomain, StepKind } from "../../lib/build-guide/types";
import * as base from "../icons";

// 만들기 화면의 선 그림. app/icons.tsx와 같은 선(굵기 1.7, 둥근 끝, 면은 비움)으로 그린다.
type P = SVGProps<SVGSVGElement> & { size?: number };
function Ink({ children, size = 16, ...rest }: P & { children: ReactNode }) {
  return <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>{children}</svg>;
}

// app/icons.tsx의 그림을 같은 크기 약속(size)으로 쓴다
const sized = (Icon: (p: SVGProps<SVGSVGElement>) => ReactNode) => function Sized({ size = 16, ...p }: P) { return <Icon width={size} height={size} {...p} />; };
export const IconCamera = sized(base.IconCamera), IconCheck = sized(base.IconCheck), IconFlame = sized(base.IconFlame), IconHand = sized(base.IconHand);
export const IconPrinter = sized(base.IconPrinter), IconWarn = sized(base.IconWarn), IconWrench = sized(base.IconWrench), IconQuestion = sized(base.IconQuestion);

export const IconTarget = (p: P) => <Ink {...p}><circle cx="10" cy="10" r="6.6" /><circle cx="10" cy="10" r="2.6" /></Ink>;
export const IconClock = (p: P) => <Ink {...p}><circle cx="10" cy="10" r="6.6" /><path d="M10 6.2V10l2.6 1.8" /></Ink>;
export const IconHome = (p: P) => <Ink {...p}><path d="M3.4 9.4 10 3.8l6.6 5.6" /><path d="M5.2 8.4v7.8h9.6V8.4" /><path d="M8.6 16.2v-4h2.8v4" /></Ink>;
export const IconSpace = (p: P) => <Ink {...p}><path d="M3.4 16.4V7.2L10 3.6l6.6 3.6v9.2" /><path d="M3.4 16.4h13.2" /><path d="M7 16.4v-5h6v5" /><path d="M7 8.6h6" /></Ink>;
export const IconIron = (p: P) => <Ink {...p}><path d="m3.4 16.6 2.2-2.2" /><path d="m5 13.4 1.6 1.6 6.2-6.2-1.6-1.6z" /><path d="m12 8 3.2-3.2 1.4 1.4L13.4 9.4" /><path d="M14.6 12.6c.8.6.8 1.4 0 2s-.8 1.4 0 2" /></Ink>;
export const IconWire = (p: P) => <Ink {...p}><circle cx="4.6" cy="14.4" r="1.6" /><circle cx="15.4" cy="5.6" r="1.6" /><path d="M6.2 14.4h2.4c2.6 0 .2-8.8 2.8-8.8h2.4" /></Ink>;
export const IconChip = (p: P) => <Ink {...p}><path d="M6 6h8v8H6z" /><path d="M8 3.4V6M12 3.4V6M8 14v2.6M12 14v2.6M3.4 8H6M3.4 12H6M14 8h2.6M14 12h2.6" /></Ink>;
/** 안전 테스트 */ export const IconShield = (p: P) => <Ink {...p}><path d="M10 2.8l6 2.2v4.6c0 3.7-2.5 6.3-6 7.6-3.5-1.3-6-3.9-6-7.6V5z" /><path d="M7.4 10l1.9 1.9 3.4-3.7" /></Ink>;
export const IconRuler = (p: P) => <Ink {...p}><path d="M2.8 7h14.4v6H2.8z" /><path d="M5.8 7v2.4M8.6 7v3.4M11.4 7v2.4M14.2 7v3.4" /></Ink>;
export const IconMeter = (p: P) => <Ink {...p}><path d="M5 3.4h10v13.2H5z" /><path d="M7.2 5.8h5.6v3H7.2z" /><circle cx="10" cy="12.8" r="1.8" /></Ink>;
export const IconCode = (p: P) => <Ink {...p}><path d="m7.4 6.4-3.8 3.6 3.8 3.6M12.6 6.4l3.8 3.6-3.8 3.6" /></Ink>;
export const IconBox = (p: P) => <Ink {...p}><path d="M10 3.4 16.4 6.6v6.8L10 16.6 3.6 13.4V6.6z" /><path d="M3.6 6.6 10 9.8l6.4-3.2M10 9.8v6.8" /></Ink>;
export const IconPower = (p: P) => <Ink {...p}><path d="M10 3.4v6" /><path d="M6.2 5.8a6 6 0 1 0 7.6 0" /></Ink>;
export const IconDevice = (p: P) => <Ink {...p}><path d="M5.4 3.6h9.2c.6 0 1 .4 1 1v10.8c0 .6-.4 1-1 1H5.4c-.6 0-1-.4-1-1V4.6c0-.6.4-1 1-1Z" /><path d="m7.6 10.2 1.8 1.8 3.2-3.6" /></Ink>;
export const IconBattery = (p: P) => <Ink {...p}><path d="M3.4 6.6h11.6v6.8H3.4z" /><path d="M17 8.8v2.4" /><path d="m9.6 7.8-1.8 2.4h2.6l-1.8 2.2" /></Ink>;
export const IconWear = (p: P) => <Ink {...p}><circle cx="10" cy="10" r="3.4" /><path d="M7.8 7.4 8.4 3.6h3.2l.6 3.8M7.8 12.6l.6 3.8h3.2l.6-3.8" /></Ink>;
export const IconBolt = (p: P) => <Ink {...p}><path d="M11 3.2 5.4 11h4l-.6 5.8L14.6 9h-4z" /></Ink>;
export const IconList = (p: P) => <Ink {...p}><path d="M7.4 5.6h9M7.4 10h9M7.4 14.4h9" /><path d="M3.6 5.6h.1M3.6 10h.1M3.6 14.4h.1" /></Ink>;
export const IconSend = (p: P) => <Ink {...p}><path d="M16.6 3.4 3.4 8.8l5.2 2.6 2.6 5.2z" /><path d="m8.6 11.4 3.4-3.4" /></Ink>;
export const IconRedo = (p: P) => <Ink {...p}><path d="M15.8 9.2a6 6 0 1 0-1.4 5" /><path d="M16.6 4.8v4.4h-4.4" /></Ink>;
export const IconDot = (p: P) => <Ink {...p}><circle cx="10" cy="10" r="3" /></Ink>;

/** 실시간 대화 */ export const IconCall = (p: P) => <Ink {...p}><path d="M3.6 5.6h8.2c.6 0 1 .4 1 1v6.8c0 .6-.4 1-1 1H3.6c-.6 0-1-.4-1-1V6.6c0-.6.4-1 1-1Z" /><path d="m12.8 9 4.4-2.6v7.2L12.8 11" /></Ink>;
export const IconCallOff = (p: P) => <Ink {...p}><path d="M6.6 5.6h5.2c.6 0 1 .4 1 1v4.2M12.4 14c-.2.3-.4.4-.6.4H3.6c-.6 0-1-.4-1-1V6.6c0-.5.3-.9.7-1" /><path d="m12.8 9 4.4-2.6v7.2M3 3l14 14" /></Ink>;
export const IconMic = (p: P) => <Ink {...p}><path d="M10 3a2.2 2.2 0 0 1 2.2 2.2v4.2a2.2 2.2 0 0 1-4.4 0V5.2A2.2 2.2 0 0 1 10 3Z" /><path d="M5.2 9.4a4.8 4.8 0 0 0 9.6 0M10 14.2V17" /></Ink>;
export const IconMicOff = (p: P) => <Ink {...p}><path d="M7.8 8v1.4a2.2 2.2 0 0 0 3.5 1.8M12.2 8.6V5.2A2.2 2.2 0 0 0 8 4.3" /><path d="M5.2 9.4a4.8 4.8 0 0 0 7.5 4M14.8 9.4c0 .7-.1 1.3-.4 1.9M10 14.2V17M3 3l14 14" /></Ink>;
export const IconHangUp = (p: P) => <Ink {...p}><path d="M2.8 11.6c0-1.4 3.2-3.2 7.2-3.2s7.2 1.8 7.2 3.2v1.6c0 .5-.4.8-.9.7l-2.6-.6c-.4-.1-.7-.4-.7-.8v-1.3a9.6 9.6 0 0 0-6 0v1.3c0 .4-.3.7-.7.8l-2.6.6c-.5.1-.9-.2-.9-.7z" /></Ink>;
export const IconFlip = (p: P) => <Ink {...p}><path d="M4 9a6 6 0 0 1 10.6-3.2L16 7.2M16 11a6 6 0 0 1-10.6 3.2L4 12.8" /><path d="M16.2 3.8v3.4h-3.4M3.8 16.2v-3.4h3.4" /></Ink>;
export const IconShrink = (p: P) => <Ink {...p}><path d="M8.4 3.6v4.8H3.6M11.6 16.4v-4.8h4.8" /><path d="M3.8 3.8l4.6 4.6M16.2 16.2l-4.6-4.6" /></Ink>;
export const IconGrow = (p: P) => <Ink {...p}><path d="M11.8 3.8h4.4v4.4M8.2 16.2H3.8v-4.4" /><path d="m16 4-4.8 4.8M4 16l4.8-4.8" /></Ink>;

const KIND: Record<StepKind, (p: P) => ReactNode> = {
  prepare: IconList, place: IconChip, wire: IconWire, solder: IconIron, check: IconMeter, flash: IconCode,
  print_start: IconPrinter, print_watch: IconPrinter, print_collect: IconPrinter, housing: IconBox, close: IconBox,
  wait: IconClock, tryout: IconHand, fix: IconWrench
};
const OUTCOME: Record<OutcomeIcon, (p: P) => ReactNode> = { circuit: IconWire, power: IconPower, code: IconCode, print: IconPrinter, housing: IconBox, device: IconDevice };
const SAFETY: Record<SafetyDomain, (p: P) => ReactNode> = { heat: IconFlame, lithium: IconBattery, mains: IconBolt, wearable: IconWear };

export const KindIcon = ({ kind, ...p }: P & { kind: StepKind }) => (KIND[kind] ?? IconWrench)(p);
export const OutcomeGlyph = ({ icon, ...p }: P & { icon: OutcomeIcon }) => (OUTCOME[icon] ?? IconDevice)(p);
export const SafetyIcon = ({ domain, ...p }: P & { domain: SafetyDomain }) => (SAFETY[domain] ?? IconWarn)(p);

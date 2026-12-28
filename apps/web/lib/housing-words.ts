import type { HousingOption, HousingRegion, KnownFab, KnownHousingPath, KnownJoin } from "./project-types";

// 하우징을 만드는 방식·붙이는 방법·여는 까닭을 사람 말로. 화면도 읽으므로 node 모듈을 쓰지 않는다.
// 방식은 아는 것만 받지 않는다. 아는 방식에는 만드는 기능과 검사가 있고, 모르는 방식은 적힌 그대로 남기고 '검사하지 않음'으로 보인다.

export const UNCHECKED = "검사하지 않음";
export const FAB_LABEL: Record<KnownFab, string> = {
  print_fdm: "3D 프린트(FDM)", print_resin: "레진 3D 프린트", print_flex: "말랑한 3D 프린트(TPU)", resin_cast: "레진 주형", soft_cast: "말랑한 주형(실리콘·우레탄 고무)", pp_sheet: "PP 시트 + 양면테이프",
  plastic_form: "두꺼운 플라스틱 판(PP 등) 자르고 굽히기", laser_cut: "레이저 커팅", foam_board: "폼보드", fabric_sew: "원단·봉제", off_the_shelf: "기성 케이스", none: "하우징 없음"
};
const FAB_ICON: Record<KnownFab, string> = { print_fdm: "🖨", print_resin: "🖨", print_flex: "🖨", resin_cast: "🧪", soft_cast: "🧪", pp_sheet: "✂️", plastic_form: "🔥", laser_cut: "🔺", foam_board: "📐", fabric_sew: "🧵", off_the_shelf: "🛒", none: "—" };
const JOIN_LABEL: Record<KnownJoin, string> = { screw: "나사", heat_insert: "열 인서트", snap: "끼움", magnet: "자석", tape: "양면테이프", glue: "접착", slot: "홈 끼움", sew: "바느질", velcro: "벨크로" };
/** 달그락이 만들거나 재지는 못하지만 자주 쓰는 말의 우리말 */
const MORE: Record<string, string> = { cnc: "CNC 가공", cnc_mill: "CNC 가공", sheet_metal: "금속 판 가공", vacuum_form: "진공 성형", injection: "사출", wood: "나무 가공", hinge: "경첩", press_fit: "억지 끼움", zip_tie: "케이블 타이", cable_tie: "케이블 타이", strap: "끈", pin: "핀", rivet: "리벳", bolt_nut: "볼트와 너트", latch: "걸쇠", clip: "집게", solder: "납땜", weld: "용접", heat_shrink: "열수축", maintenance: "손보기", reset: "다시 켜기", memory_card: "메모리 카드" };
const PURPOSE_LABEL: Record<string, string> = { battery: "배터리", charging: "충전", button: "버튼", debug: "점검" };
export const PATH_LABEL: Record<KnownHousingPath, string> = { ready_made: "기성품에 넣기", hand_made: "손으로 만들기 (PP·폼보드·천)", print_cast: "3D 프린트·주형" };

const own = (table: Record<string, string>, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const said = (value: string) => own(MORE, value.trim().toLowerCase().replace(/[\s-]+/g, "_")) ?? value.replace(/_/g, " ").trim();

export const knownFab = (method: string): method is KnownFab => Object.hasOwn(FAB_LABEL, method);
export const knownJoin = (method: string): method is KnownJoin => Object.hasOwn(JOIN_LABEL, method);
export const fabLabel = (method: string): string => own(FAB_LABEL, method) ?? said(method);
export const fabIcon = (method: string): string => own(FAB_ICON, method) ?? "🔧";
export const joinLabel = (method: string): string => own(JOIN_LABEL, method) ?? said(method);
export const purposeLabel = (purpose: string): string => own(PURPOSE_LABEL, purpose) ?? said(purpose);
export const pathLabel = (option: Pick<HousingOption, "path" | "label">): string => option.label || (own(PATH_LABEL, option.path) ?? said(option.path));

/** 전지를 갈거나 충전하려고 여는 곳인가. 까닭을 자유롭게 적어도 알아듣는다 */
export const opensBattery = (region: Pick<HousingRegion, "access">): boolean => !!region.access && /batter|charg|배터리|전지|충전/i.test(region.access.purpose ?? "");
/** 검사 규칙이 없는 방식과 결합을 한 줄씩. 통과가 아니라 '검사하지 않음'이다 */
export const uncheckedWays = (regions: Array<Pick<HousingRegion, "name" | "method" | "join">>): string[] => regions.flatMap((r) => [
  ...(knownFab(r.method) ? [] : [`${r.name}: 만드는 방식 '${fabLabel(r.method)}'은 ${UNCHECKED}. 달그락에 이 방식의 규칙과 파일 만들기가 없어요.`]),
  ...[...new Set(r.join.map((j) => j.method).filter((m) => !knownJoin(m)))].map((m) => `${r.name}: 결합 '${joinLabel(m)}'은 ${UNCHECKED}. 버티는 힘과 맞는 치수를 재지 않았어요.`)
]);

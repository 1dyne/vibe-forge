import { kindOfPart, type ModelKind } from "../bench/part-models";
import { regionBox } from "../housing-geom";
import type { HousingRegion, LocalProject } from "../project-types";

// 하우징 부위의 '안쪽 부품에 고정'이 실제로 무엇을 고정하는 일인지: 고정 설명에 나온 부품을
// 완성품 형태의 안 부품에서 찾는다. 설명에 없으면 그 부위 상자 안에 있는 것 모두다.
// 단계의 글(steps.ts)과 그림(body-stage.ts)이 같은 답을 쓴다.

const WORDS: Array<[RegExp, ModelKind[]]> = [[/서보 ?(드라이버|컨트롤러)|servo ?(driver|controller)|pca9685/i, ["driver"]], [/(서보|servo)(?! ?(드라이버|컨트롤러|driver|controller))/i, ["servo"]], [/브레드\s?보드|빵판/i, ["breadboard"]], [/화면|디스플레이|oled|lcd/i, ["display"]], [/터치/i, ["touch"]], [/거리|tof/i, ["distance"]], [/DC ?잭|전원 ?잭|전원 단자/i, ["jack"]], [/전지|배터리/i, ["battery"]], [/메인 ?보드|보드(?!.*브레드)/i, ["board", "stick"]], [/진동/i, ["vibration"]], [/스피커|부저/i, ["speaker"]], [/버튼|단추/i, ["button"]]];
// 이름에 한글이 있으면 모델 이름·치수("1.3인치 OLED", "MG90S")는 뗀다
const tidy = (label: string) => { const words = label.replace(/\s*\(.*?\)/g, "").split(/\s+/); const ko = words.filter((w) => w === "DC" || (/[가-힣]/.test(w) && !/^\d/.test(w) && w !== "미니")); return (ko.some((w) => w !== "DC") ? ko : words).join(" ").trim(); };

/** 안 부품의 종류와 화면에 부르는 이름 */
export const innerName = (label: string, model?: string, type?: string) => { const kind = kindOfPart(`${model ?? ""} ${label}`, type); return { kind, name: kind === "jack" ? "DC 전원 잭" : kind === "board" && /[가-힣]/.test(label) ? label.replace(/\s*\(.*?\)/g, "").trim() : tidy(label) || label }; };

export function joinTargets(project: Pick<LocalProject, "build" | "productForm">, region: HousingRegion, join: HousingRegion["join"][number]): { refs: Array<{ ref: string; name: string }>; names: string[]; title: string; /** 다른 부위에 든 서보의 날개에 이 부위를 다는 일이다 */ horn: boolean } {
  const form = project.productForm, box = form ? regionBox(region, form) : null, detail = join.detail ?? "";
  const all = (form?.internals ?? []).map((n) => { const c = project.build?.blueprint.components.find((x) => x.ref === n.ref); return { ref: n.ref, ...innerName(n.label, c?.valueOrModel, c?.type), at: [n.position[0], n.position[1], n.position[2] + n.size[2] / 2] }; });
  const near = (n: (typeof all)[number], pad: number) => !!box && [0, 1, 2].every((k) => n.at[k] >= box.min[k] - pad && n.at[k] <= box.max[k] + pad);
  // "브레드보드"의 '보드'가 메인 보드로 읽히지 않게 먼저 뗀다
  const kinds = WORDS.filter(([re, ks]) => re.test(ks[0] === "board" ? detail.replace(/브레드\s?보드/g, "") : detail)).flatMap(([, ks]) => ks);
  let hit = kinds.length ? all.filter((n) => kinds.includes(n.kind) && near(n, 8)) : all.filter((n) => near(n, 0) && n.kind !== "cap" && n.kind !== "diode" && n.kind !== "resistor");
  if (kinds.length && !hit.length) hit = all.filter((n) => kinds.includes(n.kind));
  // 설명이 그 가운데 하나를 이름으로 부르면 그것만("고개 위아래 서보")
  const named = hit.filter((n) => detail.includes(n.name)); if (named.length && kinds.length <= 1) hit = named;
  // 어깨 서보처럼 몸통에 든 것을 팔 쪽에서 고정하는 일: 부위 이름이 든 서보를 고른다
  const own = hit.filter((n) => n.name.includes(region.name)); if (own.length && own.length < hit.length && kinds.length === 1) hit = own;
  const names = [...(/무게추|와셔/.test(detail) ? ["무게추"] : []), ...hit.map((n) => n.name)];
  const kindsHit = [...new Set(hit.map((n) => n.kind))];
  const title = hit.length > 1 && kindsHit.length === 1 && kindsHit[0] === "servo" ? `서보 ${hit.length}개` : names[0] ? `${names[0].length > 9 && /[가-힣]/.test(names[0]) ? names[0].split(" ").slice(-1)[0] : names[0]}${names.length > 1 ? " 등" : ""}` : "";
  const horn = /혼|날개|horn/i.test(detail) && !/서보를|서보 귀/.test(detail) && hit.length > 0 && hit.every((n) => n.kind === "servo");
  return { horn, refs: hit.map((n) => ({ ref: n.ref, name: n.name })), names, title };
}

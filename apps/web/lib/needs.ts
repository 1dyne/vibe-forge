import { josa } from "./josa";
import { COMPUTER, DATA_CABLE, LINK_CABLE, oneName, uploadsHere } from "./build-guide/finish";
import { codeUploaded } from "./build-guide/postpone";
import { deviceCodeMade, HELPER_ACCOUNTS, usesLan, wantsHelper } from "./linux-device";
import { hasSketch, starterCodeOnly } from "./firmware-shared";
import { OWN_PLAN_LINE } from "./turn-cost";
import type { LocalProject } from "./project-types";
import { unitsOf } from "./units";

// 부품 말고 더 필요한 것: 컴퓨터, 계정, 돈이 드는 단계. 상상하기와 준비하기에서 미리 보인다.
// 만들기 한가운데에서 처음 알게 되면 그때는 이미 부품을 산 뒤다. 계산만 한다.

export type Need = { id: "cable" | "computer" | "code" | "upload" | "account" | "lan" | "backup"; name: string; why: string; note?: string };

/** 상품 이름을 화면의 이름으로: 진동 부품은 '진동 모터' */
const partLabel = (model: string) => /진동|vibrat/i.test(model) ? "진동 모터" : model.replace(/\s*\(.*$/, "");

export function projectNeeds(project: LocalProject, codeCost?: string | null): Need[] {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return [];
  const linux = unitsOf(blueprint).some((u) => u.platform === "linux"), helper = linux && wantsHelper(project);
  const out: Need[] = [];
  if (linux) out.push({ id: "computer", name: "노트북이나 컴퓨터", why: "카드에 운영체제를 넣고, 기기에 들어가 봐요." });
  if (linux && usesLan(project)) out.push({ id: "lan", name: "공유기의 빈 랜 구멍", why: "기기를 랜선으로 이어요.", note: "빈 구멍이 없으면 공유기에 꽂는 스위치 허브가 더 필요해요." });
  if (helper) return [...out, ...HELPER_ACCOUNTS.map((a): Need => ({ id: "account", ...a })), { id: "backup", name: "만일을 위해: 모니터·키보드·마우스", why: "노트북에 기기의 바탕 화면이 안 뜰 때 한 번만 꽂아요.", note: "모니터 선은 기기 쪽이 micro HDMI여야 해요. 미리 사지 않아도 돼요. TV에 꽂거나 빌려도 돼요." }];
  if (linux && deviceCodeMade(project)) return out;
  // 꽂는 부품을 잇는 케이블: 따로 사지 않아도 되는지, 없으면 무엇을 찾는지
  const plugged = blueprint.components.filter((c) => c.connection === "grove" || c.connection === "qwiic"), unit = plugged.find((c) => c.type !== "board");
  if (!linux && unit) { const name = oneName(project, {})(partLabel(unit.valueOrModel)), boxed = /m5stack/i.test(unit.valueOrModel) && /unit|유닛/i.test(unit.valueOrModel); out.push({ id: "cable", name: LINK_CABLE, why: `${josa(name, "과와")} 보드를 이어요.`, note: boxed ? `${name} 상자에 함께 와요. 없으면 'Grove 케이블'로 찾아 하나 사요.` : "부품 상자에 함께 오는지 상품 설명의 구성품을 봐요. 없으면 하나 사요." }); }
  if (!linux) {
    if (codeUploaded(project)) return out;
    const board = (blueprint.components.find((c) => c.type === "board")?.valueOrModel ?? "").replace(/\s*\(.*$/, "").trim() || "이 보드";
    out.push({ id: "computer", name: COMPUTER, why: `보드에 코드를 넣을 때 ${DATA_CABLE}로 이어요. 휴대폰으로는 못 해요.` });
    if (!uploadsHere(project)) out.push({ id: "upload", name: "Arduino IDE", why: `${board}에 코드를 넣는 무료 프로그램이에요.`, note: `이 보드는 아직 달그락 화면에서 바로 올리지 못해요. 컴퓨터에 깔아서 올려요.` });
  }
  const made = linux ? false : (hasSketch(project) && !starterCodeOnly(project)) || !!project.codeSpace;
  if (!made) out.push({ id: "code", name: "코드 만들기", ...(codeCost === OWN_PLAN_LINE ? { why: "만들기에서 대장이 코드를 써요.", note: codeCost } : { why: "만들기에서 대장이 코드를 써요. 돈이 드는 단계예요.", note: codeCost || "비용은 누르기 전에 화면에 나와요." }) });
  return out;
}

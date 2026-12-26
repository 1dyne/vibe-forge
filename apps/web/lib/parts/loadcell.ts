// 로드셀(무게를 재는 막대)을 바꿀 때 사람이 꼭 알아야 하는 것: 다는 방향, 넘기면 안 되는 무게, 눈금이 얼마나 달라지는지.
// 막대형(바형) 로드셀에 공통인 사실만 둔다. 숫자는 부품 이름에 적힌 정격(예: 20kg)에서만 읽고, 없으면 숫자 없이 말한다.

type Named = { valueOrModel: string; catalogId?: string; type?: string };

export const isLoadCell = (c: Named) => /load ?cell|로드셀/i.test(`${c.catalogId ?? ""} ${c.valueOrModel}`) && !/hx711|nau7802|ads1232|앰프/i.test(c.valueOrModel);

/** 이름에 적힌 정격 무게(kg). "20kg 바형 로드셀" → 20, "500g 로드셀" → 0.5. 없으면 null */
export function ratedKg(c: Named): number | null {
  const m = /(\d+(?:\.\d+)?)\s*(kg|g)\b/i.exec(c.valueOrModel);
  if (!m) return null;
  const n = Number(m[1]) / (m[2].toLowerCase() === "g" ? 1000 : 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const kgText = (kg: number) => (kg >= 1 ? `${Number(kg.toFixed(1))}kg` : `${Math.round(kg * 1000)}g`);

/** 다는 방법(막대형 공통). 조립 순서의 '로드셀 달기' 단계가 한 줄씩 보여 준다 */
export function mountLines(c: Named): string[] {
  const kg = ratedKg(c);
  return [
    "막대 옆면의 화살표가 아래(누르는 방향)를 보게 놓아요.",
    "한쪽 끝은 바닥 판에, 반대쪽 끝은 올려놓는 판에 나사로 고정해요. 양 끝만 잡아요.",
    "가운데는 어디에도 닿지 않게 띄워요. 닿으면 무게가 틀려요.",
    kg ? `${kgText(kg)}를 넘겨 올리지 않아요. 넘기면 막대가 휘어 못 써요.` : "적힌 최대 무게를 넘겨 올리지 않아요. 넘기면 막대가 휘어 못 써요."
  ];
}

/** 로드셀을 다른 것으로 바꿀 때 달라지는 것(수정안 카드와 대장의 말에 쓴다) */
export function swapNotes(was: Named | undefined, now: Named): string[] {
  const out: string[] = [];
  const [a, b] = [was ? ratedKg(was) : null, ratedKg(now)];
  if (b) out.push(`최대 ${kgText(b)}까지 올려요. 넘기면 망가져요`);
  if (a && b && a !== b) {
    const ratio = b / a;
    out.push(ratio > 1 ? `눈금이 약 ${Number(ratio.toFixed(1))}배 거칠어져요(가벼운 물건은 덜 정확해요)` : `눈금이 약 ${Number((1 / ratio).toFixed(1))}배 촘촘해져요`);
  }
  out.push("달 때는 화살표가 아래를 보게, 양 끝만 고정해요");
  return out;
}

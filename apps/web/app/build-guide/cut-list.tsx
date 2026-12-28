"use client";

import { MEASURE_TIP, STRIP_MM, cutColor, cutLength, cutRows, type CutList, type CutRow, type WireCut } from "../../lib/build-guide/wire-cut";
import { WIRE_HEX } from "../../lib/build-guide/diagram";
import { IconRuler, IconWarn } from "./icons";
import s from "./build-guide.module.css";

const Wire = ({ color }: { color: WireCut["color"] }) => <i className={s.wireDot} style={{ background: WIRE_HEX[color] }} aria-hidden="true" />;
const Row = ({ row, units = 1 }: { row: CutRow; units?: number }) => <li><Wire color={row.color} /><span>{cutColor(row.color)}</span><b>{cutLength(row)}</b>{(row.count > 1 || units > 1) && <em>{row.count * units}개</em>}</li>;

/** 할 일 바로 아래: 이 단계의 선을 몇 cm로 자르는지. 끝을 벗기는 길이는 장치마다 처음 한 번만 말한다 */
export function StepCuts({ cuts, strip }: { cuts: WireCut[]; strip?: boolean }) {
  const rows = cutRows(cuts), keep = cuts.filter((c) => c.how === "keep"), about = rows.some((r) => r.about && r.cm != null), unknown = rows.some((r) => r.cm == null), jumper = rows.some((r) => r.how === "jumper");
  return <div className={s.cuts} data-cut="step">
    {rows.length > 0 && <ul aria-label={jumper ? "선 고르기" : "선 자르기"}><li className={s.cutIcon}><IconRuler size={16} /></li>{rows.map((r) => <Row key={`${r.color}${r.how}${r.cm}${r.about ?? ""}`} row={r} />)}{strip && <li className={s.cutStrip}>양 끝 {STRIP_MM}mm씩 벗겨요</li>}</ul>}
    {about && <p>몸을 따라가는 선이라 어림이에요. 자리에 대 보고 잘라요.</p>}
    {unknown && <p>{MEASURE_TIP}</p>}
    {keep.some((c) => c.cell) ? <p className={s.cutWarn}><IconWarn size={15} />전지에 달린 선은 자르지 않아요. 두 가닥을 함께 자르면 합선돼요.</p> : keep.length > 0 && <p>부품에 달린 선은 자르지 않고 써요.</p>}
  </div>;
}

/** 꺼내 놓기: 미리 잘라 둘 선. 같은 장치가 여러 대면 모두 만들 때의 수를 적는다 */
export function PrepareCuts({ list, who }: { list: CutList; /** 몇 대의 선인지 다르게 부를 때 */ who?: string }) {
  const jumper = list.rows.every((r) => r.how === "jumper"), unknown = list.rows.some((r) => r.cm == null), about = list.rows.some((r) => r.about && r.cm != null);
  return <section className={s.cuts} data-cut="list" aria-label={jumper ? "고를 선" : "자를 선"}>
    <b className={s.cutTitle}><IconRuler size={16} />{jumper ? "고를 선" : "자를 선"}{(who || list.units > 1) && <em>{who ?? `${list.units}대 모두`}</em>}</b>
    <ul>{list.rows.map((r) => <Row key={`${r.color}${r.how}${r.cm}${r.about ?? ""}`} row={r} units={list.units} />)}</ul>
    {(unknown || about) && <p>{unknown ? `길이가 없는 선은 ${MEASURE_TIP}` : "'약'은 어림이에요. 자리에 대 보고 잘라요."}</p>}
  </section>;
}

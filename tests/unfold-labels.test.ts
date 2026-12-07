import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { netSvg, netTexts, unfoldNet, type Net } from "../apps/web/lib/housing-unfold";
import { netPdf, netSvgEmbedded } from "../apps/web/lib/housing-unfold-pdf";
import { subsetFont, textWidth } from "../apps/web/lib/unfold-font";
import { boxesOverlap, charAdvance, crossings, insideFace, placeLabels, segmentCrossesBox, textAdvance, textBox, wrapToWidth, MIN_LABEL_SIZE, type Box, type Seg } from "../apps/web/lib/unfold-labels";
import { sampleForm, sampleNets, sampleRegion, sampleRegions } from "./unfold-samples";

// 전개도의 글(면 이름·구멍 이름·눈금 글·안내)이 서로 겹치지 않는가.
// 글 상자는 전개도 글꼴의 글자 폭으로 잰다. 견본은 tests/unfold-samples.ts.

const nets = sampleNets();
const boxesOf = (net: Net) => netTexts(net).map((t) => ({ t, box: textBox(t) }));
function overlaps(net: Net): string[] {
  const list = boxesOf(net), out: string[] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (boxesOverlap(list[i].box, list[j].box)) out.push(`${list[i].t.text} × ${list[j].t.text}`);
  return out;
}
const linesOf = (net: Net): Seg[] => [...net.cut, ...net.fold, ...net.grooves, ...net.flaps].flatMap((p) => { const pts = p.closed ? [...p.pts, p.pts[0]] : p.pts; return pts.slice(1).map((b, i) => [pts[i][0], pts[i][1], b[0], b[1]] as Seg); });
const hidden = (net: Net) => boxesOf(net).filter(({ box }) => crossings(box, linesOf(net)) > 0).map(({ t }) => t.text);

describe("전개도 글자 폭 표: 글꼴 파일의 값과 같다", () => {
  it("견본에 쓰인 글자와 흔한 글자의 폭이 IBM Plex Sans KR과 같다", () => {
    const text = Object.values(nets).flatMap((net) => netTexts(net).map((t) => t.text)).join("") + "가힣ㄱㅏABCxyz0123456789 .,:;()[]/×·…°±→℃%+-_~";
    const sub = subsetFont(text);
    expect(sub.missing).toEqual([]);
    for (const ch of new Set([...text])) expect(charAdvance(ch), `글자 ${ch}`).toBeCloseTo(textWidth(ch, sub), 3);
    expect(textAdvance("1. 충전 구멍")).toBeCloseTo(textWidth("1. 충전 구멍", subsetFont("1. 충전 구멍")), 3);
  });

  it("글 상자: 가운데 맞춘 글, 왼쪽 맞춘 글, 세운 글", () => {
    const w = textAdvance("뚜껑") * 5;
    expect(textBox({ x: 50, y: 20, size: 5, text: "뚜껑", center: true })).toEqual({ x0: 50 - w / 2, y0: 20 - 5.425, x1: 50 + w / 2, y1: 22.075 });
    expect(textBox({ x: 50, y: 20, size: 5, text: "뚜껑" }).x0).toBe(50);
    expect(textBox({ x: 50, y: 20, size: 5, text: "뚜껑", center: true, rot: true })).toEqual({ x0: 50 - 5.425, y0: 20 - w / 2, x1: 52.075, y1: 20 + w / 2 });
    const box: Box = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(segmentCrossesBox([-5, 5, 15, 5], box)).toBe(true); expect(segmentCrossesBox([-5, 12, 15, 12], box)).toBe(false);
    expect(segmentCrossesBox([0, -5, 0, 15], box)).toBe(false); // 가장자리에 닿기만 한 선은 가리지 않는다
    expect(segmentCrossesBox([-2, 5, 5, -2], box)).toBe(true); expect(segmentCrossesBox([-6, 5, 5, -6], box)).toBe(false);
  });
});

describe("전개도 글 자리: 서로 겹치지 않는다", () => {
  it("견본이 모양(각진·둥근·통·띠) × 뚜껑(붙음·따로) × 판(얇은·두꺼운)을 다 담는다", () => {
    const kinds = new Set(Object.values(nets).map((n) => `${n.style}/${n.lid}/${n.thick ? "두꺼운" : "얇은"}`));
    for (const need of ["box/attached/얇은", "box/attached/두꺼운", "box/separate/얇은", "box/separate/두꺼운", "rounded_box/separate/얇은", "rounded_box/separate/두꺼운", "wrap/separate/얇은", "wrap/separate/두꺼운", "band/none/얇은", "band/none/두꺼운"]) expect(kinds, need).toContain(need);
    // 작은 면에 구멍이 여럿인 견본이 있다
    expect(nets["각진-상자-얇은"].holes.filter((h) => h.piece === "앞").length).toBeGreaterThanOrEqual(4);
  });

  it.each(Object.entries(nets))("%s: 글 상자끼리 교차가 0이고, 글이 그림 밖으로 나가지 않는다", (_name, net) => {
    expect(overlaps(net)).toEqual([]);
    for (const { t, box } of boxesOf(net)) {
      expect(box.x0, t.text).toBeGreaterThanOrEqual(0); expect(box.x1, t.text).toBeLessThanOrEqual(net.w);
      expect(box.y0, t.text).toBeGreaterThanOrEqual(0); expect(box.y1, t.text).toBeLessThanOrEqual(net.h);
      expect(t.size, t.text).toBeGreaterThanOrEqual(MIN_LABEL_SIZE);
    }
  });

  it.each(Object.entries(nets))("%s: 글이 자르는 선·접는 선·구멍 윤곽을 가리지 않는다", (_name, net) => {
    expect(hidden(net)).toEqual([]);
  });

  it.each(Object.entries(nets))("%s: 구멍 이름 상자(번호만 적은 것도)가 제 면 안에 있다", (_name, net) => {
    const texts = netTexts(net);
    let seen = 0;
    for (const h of net.holes) for (const t of texts.filter((x) => x.center && (x.text === `${h.n}. ${h.name}` || x.text === `${h.n}`))) {
      seen++;
      expect(insideFace(textBox(t), h.area), `${t.text} (${h.piece})`).toBe(true);
    }
    expect(seen).toBe(net.holes.length); // 구멍마다 그림에 이름이나 번호가 하나 있다
  });

  it("면 밖 빈 종이에는 구멍 이름을 두지 않는다: 아래 자르는 선 가까이의 구멍", () => {
    const net = nets["각진-상자-얇은"], h = net.holes.find((x) => x.name === "상태 알림 등")!;
    const t = netTexts(net).find((x) => x.text === `${h.n}. ${h.name}` || x.text === `${h.n}`)!;
    expect(insideFace(textBox(t), h.area)).toBe(true);
    // 둥근 면: 네모 귀퉁이(원 밖)는 면 안이 아니다
    expect(insideFace({ x0: 0.5, y0: 0.5, x1: 3, y1: 2 }, { x: 0, y: 0, w: 40, h: 40, r: 20 })).toBe(false);
    expect(insideFace({ x0: 15, y0: 15, x1: 25, y1: 20 }, { x: 0, y: 0, w: 40, h: 40, r: 20 })).toBe(true);
    expect(insideFace({ x0: -1, y0: 5, x1: 3, y1: 8 }, { x: 0, y: 0, w: 40, h: 40 })).toBe(false);
  });

  it("고치기 전에 겹치던 자리: 앞면 가운데의 구멍 이름과 면 이름 '앞'이 떨어져 있다", () => {
    const net = nets["각진-상자-얇은"], texts = netTexts(net);
    const front = texts.find((t) => t.text === "앞")!, charge = texts.find((t) => t.text === "1. 충전 구멍")!;
    expect(front).toBeTruthy(); expect(charge).toBeTruthy();
    expect(boxesOverlap(textBox(front), textBox(charge))).toBe(false);
    // 구멍마다 번호가 그림에 있다: 이름까지 적었거나, 번호만 적고 이름은 아래 목록에 있다
    for (const h of net.holes) {
      const full = texts.some((t) => t.text === `${h.n}. ${h.name}`), only = texts.some((t) => t.text === `${h.n}`);
      expect(full || only, `${h.n}. ${h.name}`).toBe(true);
      if (!full) expect(net.notesKo.join("\n")).toContain(`${h.n}. ${h.name} (${h.piece})`);
    }
  });

  it("자리가 없으면 구멍에는 번호만 두고, 이름은 아래 안내 목록으로 내린다", () => {
    const net = nets["꼬마-상자-얇은"], texts = netTexts(net).map((t) => t.text);
    const listed = net.holes.filter((h) => !texts.includes(`${h.n}. ${h.name}`));
    expect(listed.length).toBeGreaterThan(0);
    for (const h of listed) { expect(texts).toContain(`${h.n}`); expect(texts).toContain(`${h.n}. ${h.name} (${h.piece})`); }
    expect(net.notesKo.join("\n")).toContain("그림에 번호만 적은 구멍의 이름이에요");
    // 이름을 다 적은 그림에는 그 안내가 없다
    expect(nets["큰-상자-얇은"].notesKo.join("\n")).not.toContain("번호만 적은 구멍");
  });

  it("작은 면에서는 글자 크기를 하한까지만 줄이고, 좁고 긴 면에서는 글을 세운다", () => {
    const sizes = Object.values(nets).flatMap((net) => net.labels.map((l) => l.size));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(MIN_LABEL_SIZE);
    expect(sizes.some((s) => s < 5 && s >= MIN_LABEL_SIZE)).toBe(true);
    // 폭 8mm, 높이 40mm인 면: 가로로는 크기 3.5도 들어가지 않아 세워서 적는다
    const tall = placeLabels({ holes: [], faces: [{ ko: "오른쪽", area: { x: 10, y: 10, w: 8, h: 40 }, size: 5, prefer: "center", gray: true }], lines: [], bounds: { x0: 0, y0: 0, x1: 100, y1: 100 } });
    expect(tall.labels).toHaveLength(1); expect(tall.labels[0].rot).toBe(true); expect(tall.labels[0].size).toBe(4);
    const b = textBox({ ...tall.labels[0], text: tall.labels[0].ko, center: true });
    expect(b.x0).toBeGreaterThanOrEqual(10); expect(b.x1).toBeLessThanOrEqual(18); expect(b.y0).toBeGreaterThanOrEqual(10); expect(b.y1).toBeLessThanOrEqual(50);
    // 글보다 작은 면: 겹치게 두지 않고, 적지 못했다고 알려 준다
    const none = placeLabels({ holes: [], faces: [{ ko: "가", area: { x: 1, y: 1, w: 2, h: 2 }, size: 5, prefer: "center", gray: true }, { ko: "나", area: { x: 1, y: 1, w: 2, h: 2 }, size: 5, prefer: "center", gray: true }], lines: [], bounds: { x0: 0, y0: 0, x1: 4, y1: 4 } });
    expect(none.labels.map((l) => l.ko)).toEqual(["가"]); expect(none.unplacedFaces).toEqual(["나"]);
  });

  it("구멍이 빽빽해도 겹치지 않는다: 구멍 스무 개를 4mm 간격으로 놓은 면", () => {
    const features = Array.from({ length: 20 }, (_, i) => ({ name: `구멍 ${i + 1}`, kind: "port" as const, facing: "front" as const, position: [-25 + (i % 10) * 5.5, -20, 7 + Math.floor(i / 10) * 8] as [number, number, number], size: [3, 3] as [number, number] }));
    const net = unfoldNet(sampleRegion(), { ...sampleForm, features }).net!;
    expect(net.holes).toHaveLength(20);
    expect(overlaps(net)).toEqual([]);
    const texts = netTexts(net).map((t) => t.text);
    for (const h of net.holes) expect(texts.some((t) => t === `${h.n}` || t.startsWith(`${h.n}. `)), `${h.n}`).toBe(true);
    for (const h of net.holes) expect(texts.some((t) => t.startsWith(`${h.n}. ${h.name}`)), h.name).toBe(true); // 이름은 그림이나 아래 목록 어디엔가 있다
  });

  it("같은 입력이면 같은 배치가 나온다", () => {
    for (const [name, region] of Object.entries(sampleRegions)) {
      const a = unfoldNet(region, sampleForm).net!, b = unfoldNet(structuredClone(region), structuredClone(sampleForm)).net!;
      expect(netTexts(a), name).toEqual(netTexts(b));
      expect(netSvg(a)).toBe(netSvg(b));
    }
  });

  it("안내 글은 그림 폭 안에서 줄을 나눈다", () => {
    expect(wrapToWidth("가나 다라 마바", 3.5, 3.5 * 0.892 * 2 + 0.1)).toEqual(["가나", "다라", "마바"]);
    expect(wrapToWidth("가나다라마", 3.5, 3.5 * 0.892 * 2 + 0.1)).toEqual(["가나", "다라", "마"]);
    expect(wrapToWidth("짧은 글", 3.5, 100)).toEqual(["짧은 글"]);
  });
});

describe("전개도 글 자리: SVG와 PDF가 같다", () => {
  const streams = (pdf: Uint8Array) => { const text = Buffer.from(pdf).toString("latin1"), out: string[] = []; const re = /\/Filter \/FlateDecode \/Length (\d+)[^\n]*? >>\nstream\n/g; for (let m = re.exec(text); m; m = re.exec(text)) out.push(inflateSync(Buffer.from(pdf).subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString("latin1")); return out; };

  it.each(Object.entries(nets))("%s: PDF의 글이 SVG와 같은 수, 같은 크기, 같은 자리다 (세운 글도)", (_name, net) => {
    const PT = 72 / 25.4, texts = netTexts(net), svg = netSvg(net);
    const body = streams(netPdf(net)).find((s) => s.includes(" Tj ET") && s.includes(" re W n") === false && s.includes(" S"))!;
    const shown = [...body.matchAll(/BT \/F1 ([\d.]+) Tf (?:(0 1 -1 0) ([\d.-]+) ([\d.-]+) Tm|([\d.-]+) ([\d.-]+) Td) <([0-9a-f]+)> Tj ET/g)].map((m) => ({ size: Number(m[1]), rot: !!m[2], x: Number(m[3] ?? m[5]), y: Number(m[4] ?? m[6]) }));
    expect(shown).toHaveLength(texts.length);
    expect((svg.match(/<text /g) ?? []).length).toBe(texts.length);
    const sub = subsetFont(texts.map((t) => t.text).join(""));
    shown.forEach((s, i) => {
      const t = texts[i], half = t.center ? (textWidth(t.text, sub) * t.size) / 2 : 0;
      expect(s.size).toBeCloseTo(t.size * PT, 1); expect(s.rot).toBe(t.rot);
      expect(s.x).toBeCloseTo((t.rot ? t.x : t.x - half) * PT, 1);
      expect(s.y).toBeCloseTo((t.rot ? net.h - t.y - half : net.h - t.y) * PT, 1);
    });
    for (const t of texts.filter((x) => x.rot)) expect(svg).toContain(`transform="rotate(-90 ${Math.round(t.x * 100) / 100} ${Math.round(t.y * 100) / 100})">${t.text}</text>`);
    expect((svg.match(/transform="rotate\(-90 /g) ?? []).length).toBe(texts.filter((t) => t.rot).length);
  });

  it("세운 글이 있는 견본이 있다", () => {
    expect(Object.values(nets).some((net) => netTexts(net).some((t) => t.rot))).toBe(true);
  });
});

// 눈으로 볼 그림을 꺼낸다: UNFOLD_LABEL_DUMP=<폴더> npx vitest run tests/unfold-labels.test.ts
const dump = process.env.UNFOLD_LABEL_DUMP;
describe.skipIf(!dump)("견본 그림 꺼내기", () => {
  it("글꼴을 넣은 SVG와 PDF, 글 상자 목록을 폴더에 쓴다", () => {
    if (!existsSync(dump!)) mkdirSync(dump!, { recursive: true });
    for (const [name, net] of Object.entries(nets)) {
      writeFileSync(path.join(dump!, `${name}.svg`), netSvgEmbedded(net));
      writeFileSync(path.join(dump!, `${name}.pdf`), netPdf(net));
      writeFileSync(path.join(dump!, `${name}.boxes.json`), JSON.stringify(boxesOf(net).map(({ t, box }) => ({ text: t.text, ...box }))));
    }
  });
});

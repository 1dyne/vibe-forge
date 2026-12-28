// 단계 그림의 틀: 작게 볼 때도 크게 볼 때도 이름표와 짚는 곳이 칸 안에 다 들어온다 (여덟째 바깥 테스트: "VCC"가 "CC"로, "VIN"이 "IN"으로 잘렸다)
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computerStage, type Stage } from "../apps/web/lib/bench/computer-models";
import { deriveBuildGuide } from "../apps/web/lib/build-guide";
import { boxCorners, carriers, frameStage, framedLabels, labelSize, markBoxes, onScreen, placeLabels, type Room } from "../apps/web/lib/build-guide/frame";
import { nowText } from "../apps/web/lib/build-guide/guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import type { LocalProject } from "../apps/web/lib/project-types";

const load = (name: string): LocalProject => { const raw = JSON.parse(readFileSync(new URL(`./${name}.fixture.json`, import.meta.url), "utf8")); return raw.project ?? raw; };
/** 휴대폰 작게·크게, 노트북 작게·크게. floor는 크게 볼 때 할 일 글이 차지하는 높이 */
const ROOMS: Record<string, Room> = { "휴대폰 작게": { w: 362, h: 279, floor: 6, big: false }, "휴대폰 크게": { w: 390, h: 844, floor: 130, big: true }, "노트북 작게": { w: 640, h: 344, floor: 6, big: false }, "노트북 크게": { w: 1280, h: 860, floor: 70, big: true } };
type Case = { name: string; stage: Stage };
function cases(name: string): Case[] {
  const p = load(name), steps = deriveBuildGuide(p).steps, out: Case[] = [];
  const add = (key: string, stage: Stage | undefined) => { if (!stage) return; const { lines, ...whole } = stage; if (!lines || lines.some((l) => !l)) out.push({ name: key, stage: whole }); lines?.forEach((l, i) => l && out.push({ name: `${key} 줄${i + 1}`, stage: l })); };
  const variants: Array<[string, typeof steps]> = [["", steps], [" (미룬 뒤)", steps.map((s) => nowText(s, { inBody: false, postponed: true }))], [" (몸 안에서)", steps.map((s) => nowText(s, { inBody: true, postponed: true }))]];
  for (const [tag, list] of variants) { const scene = buildScene(p, list); list.forEach((s, i) => { if (tag && s === steps[i]) return; const x = scene.steps[s.id]; add(`${s.id}${tag}`, x?.computer ? computerStage(x.computer) : x?.stage); x?.stages?.forEach((q, k) => q && add(`${s.id}${tag} 차례${k + 1}`, q)); }); }
  return out;
}
const problems = ({ stage }: Case, room: Room): string[] => {
  const sizes = stage.labels.map(labelSize), v = frameStage(stage, room, sizes), out: string[] = [], boxes = placeLabels(stage, v, room, sizes), framed = framedLabels(stage), low = room.h - room.floor;
  const inside = (p: [number, number, number]) => { const q = onScreen(p, v); return q.ahead && q.x >= -1 && q.x <= room.w + 1 && q.y >= -1 && q.y <= low + 1; };
  stage.labels.forEach((l, i) => {
    const b = boxes[i]; if (l.tone === "tick") return;
    if (b.hide) { if (framed[i]) out.push(`숨은 글자 ${l.text}`); return; }
    if (b.x < 0 || b.y < 0 || b.x + b.w > room.w + 1 || b.y + b.h > low + 1) out.push(`잘린 글자 ${l.text}`);
    const over = markBoxes(stage, v).find((m) => { const w = Math.min(b.x + b.w, m.x + m.w) - Math.max(b.x, m.x), h = Math.min(b.y + b.h, m.y + m.h) - Math.max(b.y, m.y); return w > 0 && h > 0 && (w * h) / Math.max(1, m.w * m.h) > 0.25; });
    if (over && !(l.tone === "pin" && !l.loose)) out.push(`짚는 곳을 덮은 이름표 ${l.text}`);
    boxes.forEach((c, j) => { if (j < i && !c.hide && stage.labels[j].tone !== "tick" && Math.min(b.x + b.w, c.x + c.w) - Math.max(b.x, c.x) > 1 && Math.min(b.y + b.h, c.y + c.h) - Math.max(b.y, c.y) > 1) out.push(`겹친 이름표 ${l.text}·${stage.labels[j].text}`); });
  });
  if (!stage.marks.every((m) => boxCorners(m.at, m.size).every(inside))) out.push("짚는 곳이 잘림");
  // 크게 볼 때: 짚는 자리가 달린 물건이 통째로 보인다(가까이 보기로 정한 그림은 그 둘레까지)
  if (room.big && !stage.near?.length) for (const i of carriers(stage)) if (!i.prims.every((p) => inside([i.at[0] + p.at[0], i.at[1] + p.at[1], i.at[2] + p.at[2]]))) out.push(`물건이 잘림 ${i.id}`);
  return out;
};

describe.each(["desk-robot", "robot-breadboard", "computer-pi5", "forearm-band"])("그림의 틀: %s", (name) => {
  const list = cases(name);
  it.each(Object.entries(ROOMS))("%s: 이름표와 짚는 곳이 다 들어온다", (_n, room) => {
    expect(list.length).toBeGreaterThan(5);
    expect(list.flatMap((c) => problems(c, room).map((x) => `${c.name}: ${x}`))).toEqual([]);
  });
});

#!/usr/bin/env node
// 뱀부 스튜디오의 프리셋 이름표를 다시 만든다: 필라멘트 이름, 기종마다의 판 크기·노즐 종류, 기종과 노즐에 맞는 프리셋 이름만 뽑는다(설정값은 옮기지 않는다).
//   node scripts/bambu-names.mjs <BambuStudio 저장소>/resources/profiles
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const from = process.argv[2]; if (!from) { console.error("쓰는 법: node scripts/bambu-names.mjs <BambuStudio>/resources/profiles"); process.exit(1); }
const json = (p) => JSON.parse(readFileSync(path.join(from, p), "utf8")), index = json("BBL.json");
const load = (list) => new Map(index[list].map((e) => [e.name, json(path.join("BBL", e.sub_path))]));
const filaments = load("filament_list"), machines = load("machine_list");
const get = (map, name, key) => { for (let n = name; n && map.has(n); n = map.get(n).inherits) if (map.get(n)[key] !== undefined) return map.get(n)[key]; return undefined; };
const plain = (name) => name.split(" @")[0], NOZZLES = ["0.4", "0.2", "0.6", "0.8"];

const usable = [...filaments].filter(([, f]) => f.instantiation === "true").map(([name]) => name);
const names = [...new Set(usable.map(plain))].sort((a, b) => Number(b.startsWith("Generic")) - Number(a.startsWith("Generic")) || Number(b.startsWith("Bambu")) - Number(a.startsWith("Bambu")) || (a < b ? -1 : 1));
const at = new Map(); for (const name of usable) for (const m of get(filaments, name, "compatible_printers") ?? []) at.set(`${m}|${plain(name)}`, name.slice(plain(name).length));
const tails = [], letter = (tail) => { if (tail === undefined) return "."; let i = tails.indexOf(tail); if (i < 0) i = tails.push(tail) - 1; return String.fromCharCode(i < 26 ? 97 + i : 65 + i - 26); };

const models = index.machine_model_list.map(({ name }) => {
  const first = `${name} 0.4 nozzle`, area = get(machines, first, "printable_area").map((p) => p.trim().split("x").map(Number));
  return { name, bed: [Math.max(...area.map((p) => p[0])), Math.max(...area.map((p) => p[1])), Number(get(machines, first, "printable_height"))], heads: get(machines, first, "extruder_type"),
    nozzles: Object.fromEntries(NOZZLES.map((d) => { tails.length = 0; const key = `${name} ${d} nozzle`, fits = names.map((n) => letter(at.get(`${key}|${n}`))).join(""); return [d, { process: get(machines, key, "default_print_profile"), tails: [...tails], fits }]; })) };
});
const out = `// scripts/bambu-names.mjs가 만든 이름표. 손으로 고치지 않는다.
// 뱀부 스튜디오 프로파일 ${index.version}에서 이름과 맞는 기종만 옮겼다(온도·속도 같은 설정값은 없다).
// fits의 n번째 글자가 n번째 필라멘트의 꼬리(tails)이다. a=첫째, 점은 그 기종과 노즐에 프리셋이 없다는 뜻.

export type BambuNozzle = { process: string; tails: string[]; fits: string };
export type BambuModel = { name: string; /** 출력할 수 있는 크기 mm */ bed: [number, number, number]; /** 노즐마다의 밀어내는 방식. 둘이면 노즐이 둘이다 */ heads: string[]; nozzles: Record<string, BambuNozzle> };
export const BAMBU_FILAMENTS: string[] = ${JSON.stringify(names, null, 2)};
export const BAMBU_MODELS: BambuModel[] = [
${models.map((m) => `  { name: ${JSON.stringify(m.name)}, bed: ${JSON.stringify(m.bed)}, heads: ${JSON.stringify(m.heads)}, nozzles: {\n${Object.entries(m.nozzles).map(([d, n]) => `    ${JSON.stringify(d)}: ${JSON.stringify(n)}`).join(",\n")}\n  } }`).join(",\n")}
];
`;
writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../apps/web/lib/filament/bambu-table.ts"), out);
console.log(`필라멘트 ${names.length} · 기종 ${models.length} · 프로파일 ${index.version}`);

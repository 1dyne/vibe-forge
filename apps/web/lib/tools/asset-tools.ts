import { z } from "zod";
import male from "../../public/assets/human/male.json";
import female from "../../public/assets/human/female.json";
import anatomy from "../../public/assets/human/anatomy/parts.json";
import { CATEGORY_LABEL, buildSolids, findAsset, searchAssets, type AssetInfo } from "../assets/catalog";
import { ANATOMY, HUMAN_BODIES, POSES, type HumanBodyId } from "../assets/humans";
import { ToolError, type ToolDefinition } from "../tool-kit";

// 기본 제공 에셋을 이름으로 찾고(list_assets) 읽는(get_asset) 도구. 프로젝트를 바꾸지 않는다.
// 에셋은 재료다: 치수·관절·부품의 자리 같은 사실만 주고, 무엇을 어디에 붙일지는 정해 주지 않는다. 그 판단은 설계하는 달그락의 일이다.

const BODY_DATA: Record<HumanBodyId, typeof male> = { "human/male": male, "human/female": female as typeof male };
type AnatomyPart = { id: string; name: string; layer: string; system: string; center: number[]; size: number[] };
const PARTS = (anatomy as { parts: AnatomyPart[] }).parts;
const origin = (dashboardUrl: string) => { try { return new URL(dashboardUrl).origin; } catch { return ""; } };
const BASIS: Record<AssetInfo["basis"], string> = { source: "출처에서 확인한 치수", standard: "규격이 정한 치수", representative: "대표값(제조사마다 달라요. 실물을 재 주세요)", model: "3D 모델에서 잰 값" };
const line = (a: AssetInfo) => `- ${a.id} — ${a.name} · ${a.sizeMm.join("×")}mm · ${BASIS[a.basis]}${a.params ? ` · params: ${Object.keys(a.params).join(", ")}` : ""}${a.layers ? ` · layers: ${Object.keys(a.layers).join(", ")}` : ""}${a.poses ? ` · pose: ${Object.keys(a.poses).join(", ")}` : ""}`;

export const tools: ToolDefinition[] = [
  {
    name: "list_assets", title: "기본 제공 에셋 찾기", annotations: { readOnlyHint: true },
    description: "달그락이 기본으로 주는 3D 에셋의 목록을 본다: 사람 몸(남·여, 뼈대가 있어 자세를 바꿀 수 있다), 사람 몸속 해부 구조(뼈·근육·장기·혈관·신경), 로봇 부품(서보·모터·바퀴·프로파일·전지), 로봇 조합(차체·팔·집게), 크기를 견줄 물건(책상·의자·스마트폰), 부품 카드의 전자 부품. 사람 몸에 차는 물건, 사람이 쓰는 물건의 크기, 로봇의 배치를 이야기하거나 설계할 때, 그리고 사람 몸을 코드로 그리거나 계산해야 할 때 먼저 부른다. 사용자가 '더미'·'마네킹'·'사람 모형'을 찾을 때도 이 도구다(올린 파일이 아니라 여기 있는 human/male, human/female). 프로젝트를 바꾸지 않는다.",
    inputSchema: { type: "object", additionalProperties: false, properties: { category: { type: "string", enum: Object.keys(CATEGORY_LABEL), description: "갈래. 비우면 전부" }, query: { type: "string", description: "이름에 들어간 말 (예: 서보, 사람, esp32)" } } },
    run: async (input) => {
      const { category, query } = z.object({ category: z.string().max(20).optional(), query: z.string().max(60).optional() }).strict().parse(input);
      const found = searchAssets(query, category);
      const groups = Object.entries(CATEGORY_LABEL).map(([key, label]) => ({ label, items: found.filter((a) => a.category === key) })).filter((g) => g.items.length);
      const text = found.length
        ? `기본 제공 에셋 ${found.length}개예요. 이름(id)으로 show_concept의 assets에 넣어 작업대에 놓거나, get_asset으로 치수와 자리를 읽어요.\n\n${groups.map((g) => `[${g.label}]\n${g.items.map(line).join("\n")}`).join("\n\n")}`
        : "맞는 에셋이 없어요. query를 빼고 다시 보거나, 없는 물건은 show_concept의 parts(기본 도형)로 직접 그려 주세요.";
      return { text, data: { assets: found } };
    }
  },
  {
    name: "get_asset", title: "에셋의 치수와 자리 읽기", annotations: { readOnlyHint: true },
    description: `에셋 하나의 사실을 읽는다. 프로젝트를 바꾸지 않는다. 좌표는 모두 mm이고 [x, y, z] = [왼쪽(+x, 사람이면 그 사람의 왼쪽), 앞(+y), 위(+z)], 원점은 바닥 가운데다. (1) 사람 몸(human/male, human/female): 키, 관절 자리(joints), 마디마다의 길이와 세 군데에서 잰 둘레·가운데에서 겉면까지의 거리(segments), 몸통의 둘레(목·가슴·허리·엉덩이), 자세 이름. heightMm을 주면 그 키로 늘린 값을 준다. detail을 "bones"로 주면 뼈 163개의 이름과 자리(자세를 직접 잡거나 코드에서 움직일 때)를 준다. (2) 몸속 구조(${ANATOMY.id}): find에 영어 해부학 이름의 일부(예: "vertebra", "femur", "heart", "gluteus")를 넣으면 그 부품들의 이름·층·가운데 자리·크기를 준다. layer로 층을 좁힌다. (3) 그 밖의 에셋: 도형 목록, 크기, 뜻 있는 자리(축·나사 구멍·관절·얹는 면), 치수의 근거. params를 주면 그 값으로 만든 결과를 준다. 모든 에셋에 파일 주소(files)가 함께 나온다: 사람 몸을 코드로 그려야 하면 그 GLB(three.js의 GLTFLoader로 읽는다. 뼈 이름으로 돌리면 자세가 바뀐다)와 JSON을 그대로 받아 쓴다. 에셋은 재료일 뿐이다. 물건을 몸의 어디에 어떻게 붙일지는 이 값들을 보고 네가 정한다.`,
    inputSchema: { type: "object", additionalProperties: false, required: ["asset"], properties: {
      asset: { type: "string", description: "에셋 이름 (list_assets의 id)" },
      heightMm: { type: "number", description: "사람 몸: 이 키로 늘린 값을 받는다" },
      detail: { type: "string", enum: ["summary", "bones"], description: "사람 몸: bones면 뼈 전체" },
      find: { type: "string", description: "몸속 구조: 부품 이름의 일부(영어). 쉼표로 여러 개" },
      layer: { type: "string", enum: Object.keys(ANATOMY.layers), description: "몸속 구조: 층" },
      params: { type: "object", additionalProperties: { type: "number" }, description: "도형 에셋: 바꿀 치수" }
    } },
    run: async (input, context) => {
      const q = z.object({ asset: z.string().trim().min(1).max(80), heightMm: z.number().min(300).max(2500).optional(), detail: z.enum(["summary", "bones"]).default("summary"), find: z.string().max(200).optional(), layer: z.string().max(20).optional(), params: z.record(z.string().max(30), z.number().finite()).optional() }).strict().parse(input);
      const info = findAsset(q.asset);
      if (!info) throw new ToolError(`'${q.asset}': 그런 에셋이 없어요. list_assets로 이름을 확인해 주세요.`);
      const base = origin(context.dashboardUrl);
      const head = `${info.name} (${info.id})\n${info.summary}\n치수의 근거: ${info.basisNote}\n라이선스: ${info.license}`;
      if (info.id in HUMAN_BODIES) {
        const data = BODY_DATA[info.id as HumanBodyId];
        const k = (q.heightMm ?? data.heightMm) / data.heightMm;
        const scale = (v: unknown): unknown => typeof v === "number" ? Math.round(v * k * 10) / 10 : Array.isArray(v) ? v.map(scale) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([key, x]) => [key, key === "t" || typeof x === "string" ? x : scale(x)])) : v;
        const files = { model: `${base}${HUMAN_BODIES[info.id as HumanBodyId].file}`, data: `${base}${HUMAN_BODIES[info.id as HumanBodyId].data}` };
        const body = { asset: info.id, heightMm: Math.round(data.heightMm * k * 10) / 10, armSpanMm: Math.round(data.armSpanMm * k * 10) / 10, measuredIn: data.pose, scaledBy: Math.round(k * 1000) / 1000, joints: scale(data.joints), segments: scale(data.segments), ...(q.detail === "bones" ? { bones: scale(data.bones) } : {}), poses: Object.fromEntries(Object.entries(POSES).map(([key, v]) => [key, v.label])), files, license: info.license, note: data.note };
        return { text: `${head}\n키 ${body.heightMm}mm${q.heightMm ? ` (원래 ${data.heightMm}mm를 ${body.scaledBy}배로 늘린 값. 몸의 비율은 그대로예요)` : ""}. 관절 자리·마디 길이·둘레는 data에 있어요.\n- segments의 samples는 마디의 시작에서 끝으로 15%·50%·85% 지점에서 잰 것이에요: center(뼈가 지나는 가운데), girthMm(둘레), toSurfaceMm(가운데에서 겉면까지: left·right·front·back·up·down).\n- 값은 팔을 벌리고 선 자세에서 잰 것이라, 자세(pose)를 바꾸면 팔다리의 자리가 달라져요.\n- 평균 체형 모델의 값이에요. 실제로 쓸 사람의 치수를 아는 것이 더 정확해요. 모르면 사용자에게 재 달라고 하세요.\n- 코드에서 쓰기: ${files.model} (glTF, 뼈 이름으로 돌려 자세를 바꿔요) · ${files.data}`, data: body };
      }
      if (info.id === ANATOMY.id) {
        const k = (q.heightMm ?? ANATOMY.heightMm) / ANATOMY.heightMm;
        const files = { ...Object.fromEntries(Object.keys(ANATOMY.layers).map((l) => [l, `${base}${ANATOMY.file(l)}`])), data: `${base}${ANATOMY.data}` };
        const words = (q.find ?? "").toLowerCase().split(",").map((w) => w.trim()).filter(Boolean);
        const pool = PARTS.filter((p) => !q.layer || p.layer === q.layer);
        const counts = Object.fromEntries(Object.keys(ANATOMY.layers).map((l) => [l, PARTS.filter((p) => p.layer === l).length]));
        if (!words.length) return { text: `${head}\n층마다 부품 수: ${Object.entries(counts).map(([l, n]) => `${l}(${ANATOMY.layers[l as keyof typeof ANATOMY.layers]}) ${n}`).join(", ")}.\nfind에 영어 해부학 이름의 일부를 넣으면 그 부품의 자리와 크기를 줘요(예: find "thoracic vertebra", "femur, tibia", "heart").\n화면에 놓기: show_concept의 assets에 { asset: "${ANATOMY.id}", layers: ["skin", "skeleton"], opacity: 0.4, highlight: ["seventh thoracic vertebra"] }처럼 넣어요.`, data: { asset: info.id, heightMm: ANATOMY.heightMm, layers: ANATOMY.layers, partCounts: counts, files, license: info.license } };
        const found = pool.filter((p) => words.some((w) => p.name.toLowerCase().includes(w)));
        const shown = found.slice(0, 80).map((p) => ({ name: p.name, id: p.id, layer: p.layer, system: p.system, center: p.center.map((v) => Math.round(v * k * 10) / 10), size: p.size.map((v) => Math.round(v * k * 10) / 10) }));
        return { text: found.length ? `${info.name}: '${words.join("', '")}'에 맞는 부품 ${found.length}개${found.length > shown.length ? ` 가운데 ${shown.length}개` : ""}예요(키 ${Math.round(ANATOMY.heightMm * k)}mm 기준).\n${shown.map((p) => `- ${p.name} [${p.layer}] 가운데 (${p.center.join(", ")}) · 크기 ${p.size.join("×")}mm`).join("\n")}\n성인 남성 한 사람의 몸이에요. 사람마다 다르니 자리는 어림으로 쓰고, 몸에 영향을 주는 판단은 전문가가 확인해야 해요.` : `'${words.join("', '")}'에 맞는 부품이 없어요. 영어 해부학 이름으로 찾아 주세요(예: vertebra, femur, deltoid, kidney).`, data: { asset: info.id, parts: shown, total: found.length, files, license: info.license } };
      }
      const made = buildSolids(info.id, q.params);
      if (!made) throw new ToolError(`'${q.asset}'를 읽지 못했어요.`);
      if (made.errors.length) throw new ToolError(made.errors.join("\n"));
      return { text: `${head}\n크기 ${made.sizeMm.join("×")}mm (가로 x · 앞뒤 y · 높이 z), 원점은 바닥 가운데.${info.params ? `\nparams: ${Object.entries(info.params).map(([key, p]) => `${key}(${p.label}, 기본 ${p.default}, ${p.min}~${p.max})`).join(", ")}` : ""}${made.features.length ? `\n뜻 있는 자리:\n${made.features.map((f) => `- ${f.name}: (${f.at.map((v) => Math.round(v * 10) / 10).join(", ")})${f.axis ? ` 방향 (${f.axis.join(", ")})` : ""}${f.note ? ` — ${f.note}` : ""}`).join("\n")}` : ""}`, data: { asset: info.id, sizeMm: made.sizeMm, basis: info.basis, basisNote: info.basisNote, params: info.params ?? null, features: made.features, solids: made.solids, license: info.license } };
    }
  }
];

export const GUIDE_SECTION = `## 기본 제공 에셋 (list_assets, get_asset, show_concept의 assets)
- 달그락에는 이름으로 불러 쓰는 3D 에셋이 있다: 사람 몸(human/male, human/female), 사람 몸속 구조(${ANATOMY.id}), 로봇 부품과 조합, 크기를 견줄 물건, 부품 카드의 전자 부품. list_assets로 찾는다.
- **더미**: 사용자가 '더미'·'마네킹'·'사람 모형'이라고 하면 기본으로 주는 사람 몸 에셋(human/male, human/female)을 뜻한다. 올릴 필요가 없는 것이라 '외형 파일'에서 찾지 않고, '더미가 없다'거나 '올려 달라'고 말하지 않는다. list_assets와 get_asset으로 읽어 show_concept의 assets에 세운다. 사용자가 자기 파일을 직접 올렸다고 말한 경우에만 list_shape_uploads를 본다.
- 쓰는 때: 몸에 차거나 몸에 닿는 물건(웨어러블·보조기·재활 기기), 사람이 쥐거나 앉거나 올려놓고 쓰는 물건의 크기와 자리, 로봇의 뼈대와 배치, 그리고 사람 몸을 코드로 그리거나 관절 각도를 계산해야 할 때.
- 에셋은 재료일 뿐이다. 물건을 몸의 어디에 붙일지, 부품을 어디에 놓을지는 네가 정한다. get_asset으로 관절 자리·마디 길이·둘레·겉면까지의 거리(사람 몸), 부품의 이름과 자리(몸속 구조), 축과 고정면(로봇 부품)을 읽고, 그 숫자로 position을 계산해 show_concept에 넣는다. 서버는 자리를 대신 정해 주지 않는다.
- 사용자의 성별·키를 알면 그에 맞는 몸과 heightMm을 쓴다. 모르면 묻거나, 가정한 것을 말한다. 평균 체형 모델이라 실제 사람과 다르니, 띠 길이처럼 몸 치수에 걸리는 값은 사용자가 잰 값으로 확인한다.
- 몸속 구조는 성인 남성 한 사람의 실제 몸에서 나온 모델이다(여성의 몸속 구조는 없다). 뼈나 근육의 자리를 근거로 삼을 때는 그렇게 말하고, 건강에 닿는 판단은 전문가의 확인이 필요하다고 말한다.
- 치수의 근거가 '대표값'인 부품은 실물과 다를 수 있다. 맞춤이 중요한 자리(나사 구멍, 끼움)는 사용자가 실물을 재거나 판매 페이지의 도면을 줄 때까지 확정하지 않는다.
- 사람 몸이나 부품을 코드에서 써야 하면(앱의 3D 화면, 자세 계산) get_asset의 files 주소에 있는 GLB와 JSON을 그대로 받아 쓴다. 새로 그리지 않는다.
- 사용자가 자기 메시(직접 만든 몸 모형, 스캔한 몸, 기성품 모양)를 작업대의 '외형 파일'에 올렸으면(STL·3MF·GLB·OBJ) list_shape_uploads로 id와 크기를 읽고 show_concept의 assets에 { asset: "upload/<id>" }로 세운다. 파일의 −y쪽을 앞으로 보고 바닥 가운데가 position에 온다. 방향이 다르면 rotation으로 돌리고, heightMm로 높이를 맞춘다. 올린 메시에는 관절 자리가 없으니, 자리는 크기(sizeMm)와 화면을 본 사용자의 말로 잡는다. 목록에 없으면 올라오지 않은 것이니 다시 올려 달라고 한다.`;

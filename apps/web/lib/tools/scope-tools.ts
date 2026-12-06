import { randomUUID } from "node:crypto";
import { z } from "zod";
import { mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { BLOCK_KEYS, BRAIN, MOTION, RECEIPT_KINDS, RISK_DOMAINS, TIER_NAME, VERIFIED_BUILDS, checkAtFor, checkScope, nextTierName, normalizeUrl, referenceFindings, territoryOf, type ProjectReference, type ProjectScope } from "../scope";

// 첫 대화 구간의 도구: 급 안내 + 기능 블록(set_project_scope), 참고 링크(record_reference).
// 영수증은 설계도(set_build_plan)의 cost.receipt로 받는다(mcp-tools.ts).

export const GUIDE_SECTION = `## 첫 대화: 급 → 기능 블록 → 참고 링크 → 영수증 (설계도 전에)
"로봇"도 "하드웨어"도 너무 넓다. 아이디어를 받으면 설계(set_product_form·set_build_plan)에 들어가기 전에 이 순서로 자리를 잡아 준다. 사용자는 하드웨어도 AI도 처음인 비개발자다.
1. **급 안내 (set_project_scope)**: "이건 이런 급의 물건이에요"를 한두 문장으로 먼저 말한다. 기준은 둘 — 움직이는가(motion: none 안 움직임 / little 고개·문처럼 조금 / mobile 돌아다니거나 물건을 다룸 / learned 배워서 움직임) × 두뇌가 어디 있는가(brain: external 바깥의 PC·서버·클라우드 / onboard 몸 안). 예: 카메라·스피커·작은 화면·무선이 달리고 두뇌가 로컬 AI 서버에 있으면 로봇 직전의 "AI 기기", 거기에 고개 모터를 달면 "데스크봇". 로봇이 아닌 물건(센서 장치·조명·저울)도 같은 칸에 놓는다.
   - 급마다 대략의 비용(minKRW~maxKRW)·기간·난이도(1~5)·위험과 "한 칸 더 가면 무엇이 더 필요한지(nextTier)"를 넣는다. 어림이면 basis assumed.
   - 위험·법규가 걸리는 영역(드론 drone, 리튬 전지 lithium, 220V mains, 무선 판매 radio, 힘센 기구 heavy, 몸에 붙이는 것·건강 관련 wearable, 카메라·마이크로 사람을 찍거나 녹음 recording, 내 계정으로 로그인한 AI·프로그램이 도는 기기 accounts)은 domains에 넣는다. 서버가 안전 검토의 필수 항목과 "공식 기준을 확인할 곳"을 붙인다. 법규는 단정하지 말고 "공식 기준을 확인하세요"와 확인할 곳을 안내한다.
   - 몸에 차는 물건, 운동·재활·자세 피드백처럼 건강과 관련된 쓰임은 거절하지 않는다. wearable을 넣고 "참고로 보여 줄 뿐, 진단하거나 치료하지 않는다"를 위험(risks)과 화면 문구에 분명히 적는다. 의료기기에 해당하는지는 네가 판단하지 않고 확인할 곳(식품의약품안전처)을 안내한다. 병을 진단·치료한다고 내세우는 설계로 바꾸지 않는다.
   - 카메라·마이크가 다른 사람을 찍거나 녹음할 수 있으면 recording, 사용자의 계정으로 로그인한 AI 에이전트·프로그램이 기기 안에서 돌면 accounts를 넣는다(기기를 잃어버리면 그 계정도 함께 넘어간다는 것을 사용자에게 말한다).
   - 달그락이 실물로 만들어 확인해 공개한 기준 설계는 아직 없다(verifiedBuild는 null). 서버가 모든 프로젝트를 "아직 달그락에서 실물로 확인되지 않은 영역"으로 표시한다. 그래도 길을 막지 않는다 — 기판 주문, 움직이는 로봇, 드론도 방향과 영수증을 제시한다.
2. **기능 블록 (set_project_scope의 blocks)**: 아이디어를 보기·듣기·말하기·보여 주기·움직이기·느끼기(센서)·생각하기(두뇌)·연결·전원·몸으로 나눈다. 블록마다 고를 수 있는 기술 2~3개와 차이(비용·난이도·좋은 점·포기하는 점)를 넣고, 권고(recommended)와 이유를 붙인다. 사람은 화면에서 고르거나 권고를 받는다. get_project의 scope.blocks[].chosen이 사람이 고른 것이다(없으면 권고대로 간다고 가정). 이것은 "무엇으로 이루어지는가"이고, 설계도(set_build_plan)의 structure·stages는 그 뒤에 "어떻게 잇고 어떤 순서로 만드는가"다.
3. **참고 링크 (record_reference)**: 사용자가 따라 해 보고 싶은 링크(GitHub 저장소, 튜토리얼, 영상, 공개 프로젝트)를 주면 "그대로 / 이 부분을 바꿔서" 중 무엇인지 묻는다. 달그락 서버는 링크를 열지 않는다. 네가 웹을 읽을 수 있으면 읽고 출처 URL·라이선스·원작자·부품·연결을 record_reference로 남긴다. 읽을 수 없으면 지어내지 말고, 사람에게 원문의 부품 목록·연결·라이선스를 붙여 달라고 하거나(readStatus pasted) 웹을 읽을 수 있는 커넥터·연결 앱으로 읽게 안내한다. 라이선스·원작자를 모르면 null로 둔다. 온보딩 추천에서 넘어온 프로젝트는 이미 참고 링크로 들어 있다(get_project의 references).
4. **최소 비용 영수증 (set_build_plan의 cost.receipt)**: 예산은 사용자의 것이다. 장비·돈의 한계를 미리 가정해 길을 막지 않는다. 넣은 (심리적) 예산에 맞는 가격대의 부품을 고르고 cost.priceBand(lowest/mid/high)와 모듈마다 grade로 적는다. 예산이 모자라면 "왜 최소 N원이 필요한지"를 줄마다 무엇 · 얼마 · 왜 뺄 수 없는지(required: true) 또는 무엇으로 바꾸면 얼마가 줄고 무엇을 잃는지(required: false + swap)로 적는다. 그래픽카드·클라우드 대여(compute), 도구(tool), 출력·기판 대행(service), 배송(shipping)도 영수증의 줄이다. 1억이든 10억이든 방향은 제시하고, 감당할지는 사용자가 정한다. 서버가 영수증과 설계도 합계, 예산 판정과 문장을 대조해 cost.receiptCheck로 돌려준다.
- 조립 설명서 버튼으로 온 턴(묻지 않고 진행)에서는 급 안내를 한 줄로 말하고, 블록은 권고대로 고른 것으로 가정하고, 참고 링크는 있는 것만 쓰고, 영수증은 어림으로 넣는다.
`;

const MotionEnum = z.enum(Object.keys(MOTION) as [keyof typeof MOTION, ...Array<keyof typeof MOTION>]);
const BrainEnum = z.enum(Object.keys(BRAIN) as [keyof typeof BRAIN, ...Array<keyof typeof BRAIN>]);
const DomainEnum = z.enum(Object.keys(RISK_DOMAINS) as [keyof typeof RISK_DOMAINS, ...Array<keyof typeof RISK_DOMAINS>]);
const BlockKeyEnum = z.enum(Object.keys(BLOCK_KEYS) as [keyof typeof BLOCK_KEYS, ...Array<keyof typeof BLOCK_KEYS>]);
const Krw = z.number().int().min(0).max(10_000_000_000);
const Difficulty = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

const ScopeInput = z.object({
  projectId: z.string().uuid(),
  scope: z.object({
    motion: MotionEnum, brain: BrainEnum,
    label: z.string().trim().max(40).optional(),
    why: z.string().trim().min(1).max(500),
    examples: z.array(z.string().trim().min(1).max(80)).max(4).default([]),
    estimate: z.object({ minKRW: Krw.nullable(), maxKRW: Krw.nullable(), weeks: z.string().trim().min(1).max(40), difficulty: Difficulty, basis: z.enum(["assumed", "reference"]) }).strict(),
    risks: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
    domains: z.array(DomainEnum).max(8).default([]),
    nextTier: z.object({ label: z.string().trim().max(40).optional(), needs: z.array(z.string().trim().min(1).max(160)).min(1).max(6), addedKRW: Krw.nullable() }).strict().nullable(),
    verifiedBuild: z.string().max(40).nullable().optional(),
    blocks: z.array(z.object({
      key: BlockKeyEnum, need: z.string().trim().min(1).max(200),
      options: z.array(z.object({ name: z.string().trim().min(1).max(80), costKRW: Krw.nullable(), difficulty: Difficulty, good: z.string().trim().min(1).max(200), tradeoff: z.string().trim().min(1).max(200) }).strict()).min(1).max(4),
      recommended: z.number().int().min(0).max(3), why: z.string().trim().min(1).max(300)
    }).strict()).min(1).max(10)
  }).strict()
}).strict();

const ReferenceInput = z.object({
  projectId: z.string().uuid(),
  /** 고칠 때 기존 참고 링크 id. 없으면 같은 주소를 찾아 고치고, 없으면 새로 넣는다 */
  id: z.string().max(40).optional(),
  url: z.string().trim().url().max(500),
  title: z.string().trim().min(1).max(120),
  kind: z.enum(["repo", "tutorial", "video", "project", "datasheet", "other"]),
  mode: z.enum(["as_is", "modify", "undecided"]).optional(),
  changes: z.string().trim().max(600).optional(),
  license: z.string().trim().max(60).nullable(),
  author: z.string().trim().max(80).nullable(),
  parts: z.array(z.string().trim().min(1).max(100)).max(40).default([]),
  connections: z.array(z.string().trim().min(1).max(160)).max(40).default([]),
  summary: z.string().trim().max(800).default(""),
  readStatus: z.enum(["read", "pasted", "not_read"])
}).strict();

const blockSchema = {
  type: "object", additionalProperties: false, required: ["key", "need", "options", "recommended", "why"],
  properties: {
    key: { type: "string", enum: Object.keys(BLOCK_KEYS), description: Object.entries(BLOCK_KEYS).map(([k, v]) => `${k}=${v}`).join(", ") },
    need: { type: "string", description: "이 물건에서 이 블록이 하는 일 (예: 책상 위 사람 얼굴을 알아본다)" },
    options: { type: "array", minItems: 1, maxItems: 4, description: "고를 수 있는 기술 2~3개", items: { type: "object", additionalProperties: false, required: ["name", "costKRW", "difficulty", "good", "tradeoff"], properties: { name: { type: "string", description: "예: ESP32-S3 카메라 모듈, USB 웹캠 + PC" }, costKRW: { type: ["integer", "null"], description: "이 선택의 어림 비용(원). 모르면 null" }, difficulty: { type: "integer", minimum: 1, maximum: 5 }, good: { type: "string", description: "좋은 점" }, tradeoff: { type: "string", description: "포기하는 점" } } } },
    recommended: { type: "integer", minimum: 0, maximum: 3, description: "달그락의 권고 (options 번호, 0부터)" },
    why: { type: "string", description: "왜 그것을 권하는지" }
  }
};

export const tools: ToolDefinition[] = [
  {
    name: "set_project_scope", title: "급 안내와 기능 블록 저장",
    description: "설계에 들어가기 전에 '이건 어떤 급의 물건인가'(움직이는가 × 두뇌가 어디 있는가, 대략의 비용·기간·난이도·위험, 한 칸 더 가면 필요한 것)와 '무엇으로 이루어지는가'(보기·듣기·말하기·보여 주기·움직이기·느끼기·두뇌·연결·전원·몸 블록마다 고를 수 있는 기술과 권고)를 저장한다. 서버가 달그락이 실물로 확인한 영역인지 정하고, 위험 영역(드론·리튬·220V 등)의 안전 항목과 공식 기준을 확인할 곳을 붙인다. 다시 부르면 덮어쓰되 사람이 고른 블록은 유지한다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "scope"], properties: { projectId: projectIdSchema, scope: { type: "object", additionalProperties: false, required: ["motion", "brain", "why", "estimate", "nextTier", "blocks"], properties: {
      motion: { type: "string", enum: Object.keys(MOTION), description: Object.entries(MOTION).map(([k, v]) => `${k}=${v}`).join(" / ") },
      brain: { type: "string", enum: Object.keys(BRAIN), description: Object.entries(BRAIN).map(([k, v]) => `${k}=${v}`).join(" / ") },
      label: { type: "string", description: "사람에게 보일 급 이름 (예: AI 기기, 데스크봇, 센서 장치). 비우면 칸의 기본 이름" },
      why: { type: "string", description: "왜 이 급인지 쉬운 말로 1~2문장" },
      examples: { type: "array", maxItems: 4, items: { type: "string" }, description: "같은 급의 익숙한 물건 예" },
      estimate: { type: "object", additionalProperties: false, required: ["minKRW", "maxKRW", "weeks", "difficulty", "basis"], properties: { minKRW: { type: ["integer", "null"] }, maxKRW: { type: ["integer", "null"] }, weeks: { type: "string", description: "예: 2~4주" }, difficulty: { type: "integer", minimum: 1, maximum: 5 }, basis: { type: "string", enum: ["assumed", "reference"], description: "어림이면 assumed, 참고 프로젝트에 근거하면 reference" } } },
      risks: { type: "array", maxItems: 6, items: { type: "string" } },
      domains: { type: "array", items: { type: "string", enum: Object.keys(RISK_DOMAINS) }, description: Object.entries(RISK_DOMAINS).map(([k, v]) => `${k}=${v.label}`).join(" / ") },
      nextTier: { type: ["object", "null"], additionalProperties: false, required: ["needs", "addedKRW"], description: "한 칸 더 가면 무엇이 되고 무엇이 더 필요한지", properties: { label: { type: "string" }, needs: { type: "array", minItems: 1, maxItems: 6, items: { type: "string" } }, addedKRW: { type: ["integer", "null"] } } },
      verifiedBuild: { type: ["string", "null"], description: `달그락이 실물로 확인한 기준 설계를 따르면 그 id (${VERIFIED_BUILDS.map((b) => `${b.id}=${b.name}`).join(", ") || "지금은 없음"}). 아니면 null` },
      blocks: { type: "array", minItems: 1, maxItems: 10, items: blockSchema }
    } } } },
    run: async (input, context) => {
      const { projectId, scope: s } = ScopeInput.parse(input) as z.infer<typeof ScopeInput> & { scope: { motion: ProjectScope["motion"]; brain: ProjectScope["brain"] } };
      const project = await kit.ownedProject(projectId, context);
      const blocks = (s.blocks as ProjectScope["blocks"]);
      const draft = { ...s, label: s.label || TIER_NAME[s.motion][s.brain], examples: s.examples ?? [], risks: s.risks ?? [], domains: [...new Set(s.domains ?? [])], nextTier: s.nextTier ? { label: s.nextTier.label || nextTierName(s.motion, s.brain) || "다음 단계", needs: s.nextTier.needs, addedKRW: s.nextTier.addedKRW } : null, blocks } as Omit<ProjectScope, "territory" | "checkAt" | "updatedAt">;
      const { errors, notes } = checkScope(draft);
      if (errors.length) throw new ToolError(`급 안내를 저장하지 못했어요:\n${errors.map((e) => `- ${e}`).join("\n")}`);
      // 사람이 고른 블록은 같은 블록·같은 선택지 이름이 남아 있으면 유지한다
      const before = new Map((project.scope?.blocks ?? []).map((b) => [b.key, b]));
      for (const block of draft.blocks) {
        const old = before.get(block.key);
        if (old?.chosen == null) continue;
        const name = old.options[old.chosen]?.name;
        const kept = block.options.findIndex((o) => o.name === name);
        if (kept >= 0) Object.assign(block, { chosen: kept, chosenAt: old.chosenAt });
      }
      const territory = territoryOf(project, s.motion, s.brain, s.verifiedBuild);
      const saved: ProjectScope = { ...(({ verifiedBuild: _v, ...rest }) => rest)(draft as typeof draft & { verifiedBuild?: unknown }), territory, checkAt: checkAtFor(draft.domains), updatedAt: new Date().toISOString() };
      const updated = await mutateProject(projectId, (p) => {
        p.scope = saved;
        p.messages.push({ id: randomUUID(), role: "assistant", agent: "chief", channel: "main", shared: true, createdAt: saved.updatedAt, text: `이건 '${saved.label}' 급의 물건이에요.\n${saved.why}\n\n- ${MOTION[saved.motion]}\n- ${BRAIN[saved.brain]}\n- ${territory.verified ? "달그락이 실물로 확인한 영역이에요." : "아직 달그락에서 실물로 확인되지 않은 영역이에요."}\n\n작업대의 '첫 대화'에서 기능 블록을 골라 주세요.` });
      });
      const unchosen = saved.blocks.filter((b) => b.chosen == null).length;
      const lines = [
        `급 안내를 저장했어요: ${saved.label} (${MOTION[saved.motion]} · ${BRAIN[saved.brain]}).`,
        territory.verified ? territory.note : "서버 판정: 아직 달그락에서 실물로 확인되지 않은 영역이에요. 사용자에게 그대로 알리되 길을 막지는 마세요.",
        saved.checkAt.length ? `위험·법규 영역: ${saved.checkAt.map((c) => c.label).join(", ")} — 안전 검토에 필수 항목이 붙었어요. 법규는 단정하지 말고 확인할 곳을 안내하세요: ${saved.checkAt.flatMap((c) => c.where).slice(0, 4).join(" / ")}` : "",
        notes.length ? `확인할 것:\n${notes.map((n) => `- ${n}`).join("\n")}` : "",
        `기능 블록 ${saved.blocks.length}개 중 사람이 아직 안 고른 것 ${unchosen}개 — 작업대의 '첫 대화'에서 고르거나 권고를 받게 안내하세요. 따라 하고 싶은 링크가 있는지도 물어보세요(record_reference). 그다음 설계도(set_build_plan)에서 예산이 모자라면 cost.receipt로 영수증을 넣으세요.`
      ].filter(Boolean);
      return kit.stored(updated, context, lines.join("\n"));
    }
  },
  {
    name: "record_reference", title: "참고 링크 기록",
    description: "사용자가 따라 해 보고 싶은 링크(GitHub 저장소·튜토리얼·영상·공개 프로젝트)와 거기서 읽은 출처·라이선스·원작자·부품·연결을 기록한다. 달그락 서버는 링크를 열지 않는다: 네가 읽었으면 readStatus read, 사람이 붙여 준 내용이면 pasted, 아직 아무도 못 읽었으면 not_read(부품·연결은 비운다). 모르는 라이선스·원작자는 null(지어내지 않는다). 같은 주소나 id를 보내면 고친다. mode(그대로/바꿔서)는 사람이 정한 것만 넣는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "url", "title", "kind", "license", "author", "readStatus"], properties: {
      projectId: projectIdSchema, id: { type: "string", description: "고칠 참고 링크의 id (get_project의 references)" },
      url: { type: "string", description: "원문 주소 (https)" }, title: { type: "string" },
      kind: { type: "string", enum: ["repo", "tutorial", "video", "project", "datasheet", "other"] },
      mode: { type: "string", enum: ["as_is", "modify", "undecided"], description: "사람이 정한 것: 그대로(as_is) / 바꿔서(modify). 아직이면 생략" },
      changes: { type: "string", description: "바꿀 부분 (modify일 때)" },
      license: { type: ["string", "null"], description: "원문에 적힌 라이선스 그대로 (MIT, CC-BY-SA 4.0 등). 모르면 null" },
      author: { type: ["string", "null"], description: "원작자. 모르면 null" },
      parts: { type: "array", maxItems: 40, items: { type: "string" }, description: "원문의 부품 목록" },
      connections: { type: "array", maxItems: 40, items: { type: "string" }, description: "원문의 연결 (예: HX711 DT → D2)" },
      summary: { type: "string", description: "무엇을 하는 프로젝트인지 2~3문장" },
      readStatus: { type: "string", enum: ["read", "pasted", "not_read"] }
    } },
    run: async (input, context) => {
      const parsed = ReferenceInput.parse(input);
      if (!/^https:\/\//i.test(parsed.url)) throw new ToolError("https로 시작하는 원문 주소만 기록해요.");
      if (parsed.readStatus === "not_read" && (parsed.parts.length || parsed.connections.length)) throw new ToolError("아무도 읽지 않은 링크(not_read)에 부품·연결을 적을 수 없어요. 읽었으면 read, 사람이 붙여 준 내용이면 pasted로 보내 주세요.");
      const project = await kit.ownedProject(parsed.projectId, context);
      const url = normalizeUrl(parsed.url);
      const now = new Date().toISOString();
      let saved: ProjectReference | null = null;
      const updated = await mutateProject(project.id, (p) => {
        const list = p.references ?? [];
        const index = list.findIndex((r) => (parsed.id && r.id === parsed.id) || normalizeUrl(r.url) === url);
        const old = index >= 0 ? list[index] : null;
        if ((p.references ?? []).length >= 12 && !old) throw new ToolError("참고 링크는 12개까지 남길 수 있어요. 안 쓰는 링크를 화면에서 지운 뒤 다시 넣어 주세요.");
        saved = {
          id: old?.id ?? randomUUID().slice(0, 8), url, title: parsed.title, kind: parsed.kind,
          mode: parsed.mode ?? old?.mode ?? "undecided", changes: parsed.changes ?? old?.changes ?? "",
          license: parsed.license ?? old?.license ?? null, author: parsed.author ?? old?.author ?? null,
          parts: parsed.parts, connections: parsed.connections, summary: parsed.summary,
          addedBy: old?.addedBy ?? "ai", readStatus: parsed.readStatus, addedAt: old?.addedAt ?? now, updatedAt: now
        };
        p.references = index >= 0 ? list.map((r, i) => i === index ? saved! : r) : [...list, saved];
      });
      const findings = referenceFindings(saved!);
      return kit.stored(updated, context, `참고 링크를 기록했어요: ${saved!.title}${saved!.mode === "undecided" ? "\n그대로 따라 할지, 어느 부분을 바꿀지 사용자에게 물어보세요(화면의 '첫 대화'에서도 고를 수 있어요)." : ""}${findings.length ? `\n확인할 것:\n${findings.map((f) => `- ${f}`).join("\n")}` : ""}`);
    }
  }
];

/** 사람이 화면에서 기능 블록의 선택지를 고른다 (workflow 경로가 부른다) */
export function chooseBlock(p: LocalProject, key: string, option: number | null) {
  const block = p.scope?.blocks.find((b) => b.key === key);
  if (!block) throw new Error("기능 블록을 찾을 수 없어요.");
  if (option != null && !block.options[option]) throw new Error("고를 수 있는 선택지가 아니에요.");
  block.chosen = option;
  block.chosenAt = new Date().toISOString();
}

/** 사람이 화면에서 참고 링크를 넣는다. 서버는 링크를 열지 않고 주소와 사람의 방향만 적는다 */
export function addReferenceByPerson(p: LocalProject, input: { url: string; mode: ProjectReference["mode"]; changes: string; title?: string }): ProjectReference {
  const url = normalizeUrl(input.url);
  if (!/^https:\/\//i.test(url)) throw new Error("https로 시작하는 주소를 넣어 주세요.");
  const list = p.references ?? [];
  const now = new Date().toISOString();
  const old = list.find((r) => normalizeUrl(r.url) === url);
  if (old) { Object.assign(old, { mode: input.mode, changes: input.changes, updatedAt: now }); return old; }
  if (list.length >= 12) throw new Error("참고 링크는 12개까지 넣을 수 있어요.");
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "링크"; } })();
  const kind: ProjectReference["kind"] = /github\.com|gitlab\.com/.test(host) ? "repo" : /youtube\.com|youtu\.be|vimeo\.com/.test(host) ? "video" : /hackster|projecthub|instructables|printables|thingiverse/.test(host) ? "project" : "tutorial";
  const ref: ProjectReference = { id: randomUUID().slice(0, 8), url, title: input.title?.trim() || host, kind, mode: input.mode, changes: input.changes, license: null, author: null, parts: [], connections: [], summary: "", addedBy: "person", readStatus: "not_read", addedAt: now, updatedAt: now };
  p.references = [...list, ref];
  return ref;
}

export { RECEIPT_KINDS };

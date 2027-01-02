import { randomUUID } from "node:crypto";
import { isWearable } from "../scope";
import { offBodyProblem, wrongSpotProblem } from "../wear-check";
import { z } from "zod";
import { CONCEPT_SHOWS, ConceptInput, LOOK_MISSING, MAX_CONCEPT_IMAGE_CHARS, buildConcept, isWholeLook, wholeLook, withConcept } from "../concept";
import { placeAsset } from "../assets/catalog";
import { placeUpload, UPLOAD_PREFIX } from "../assets/upload-asset";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";

// 아이디어 단계에서도 쓰는 도구 둘.
// - show_concept: 3D 도형이나 그림 한 장을 작업대의 '스케치'에 바로 띄운다. 설계가 아니라 이야기용 그림이라 '설계 받기' 전에도 된다.
// - close_tasks: 아이디어가 바뀌어 필요 없어진 '할 일'을 닫는다. 닫지 않으면 옛 설계의 질문이 계속 쌓여 사람이 무엇에 답해야 하는지 모른다.

const AGENT = ["chief", "hwlead", "hw", "sw", "me", "id"] as const;

export const tools: ToolDefinition[] = [
  {
    name: "show_concept", title: "스케치·작동 목업 보여 주기 (3D · 그림 · 움직이는 목업)",
    description: `사용자와 아이디어를 이야기하다가 "어떻게 생겼는지", "어디에 다는지", "3D로 보여 줘"처럼 눈으로 보면 빨리 통하는 순간에 부른다. 작업대에 바로 열린다. '설계 받기' 전에도 쓴다. 네 가지 중 하나만 넣고 shows를 적는다. 완성품의 모습(shows: product)은 어떤 물건이든 (4) html로 전체 모습과 디자인을 보여 준다. 기본 도형(1)은 자리·크기·착용 위치(placement)에만 쓰고, 연결도·원리 그림(diagram)은 모습을 대신하지 않는다. (1) 3D: parts와 assets 가운데 하나나 둘 다. 좌표는 mm이고 [x, y, z] = [왼쪽(+x, 사람이면 그 사람의 왼쪽), 앞(+y), 위(+z)]. parts는 기본 도형(box·sphere·cylinder·cone)이다: size는 [가로 x, 앞뒤 y, 높이 z], position은 바닥 중심, rotation은 도형의 가운데를 축으로 x·y·z 차례로 돌리는 각도(도. 원기둥을 눕히려면 [90, 0, 0]이나 [0, 90, 0]). assets는 기본 제공 에셋을 이름으로 부른다(list_assets로 찾는다): 사람 몸 { asset: "human/female", heightMm: 1620, pose: "arms_down" }, 몸속 구조 { asset: "human/anatomy", layers: ["skin", "skeleton"], opacity: 0.35, highlight: ["first lumbar vertebra"] }, 로봇 부품 { asset: "actuator/servo-sg90", position: [0, 40, 20], rotation: [0, 0, 90] }, 치수를 바꾸는 에셋 { asset: "robot/arm", params: { upperArm: 120 } }. 에셋의 position은 그 에셋의 바닥 가운데가 놓일 자리다. 몸에 붙이는 물건의 자리는 서버가 정해 주지 않는다: get_asset으로 그 몸의 관절 자리와 겉면까지의 거리를 읽고 네가 position을 계산해 parts로 놓는다. 자세를 직접 잡으려면 joints에 뼈 이름과 각도를 넣는다(get_asset의 detail "bones"). (2) image: 네가 만든 그림 파일(PNG·JPEG·WEBP)을 dataUrl(data:image/png;base64,…)로. 글자 수 ${MAX_CONCEPT_IMAGE_CHARS.toLocaleString("en-US")}자까지(넘으면 줄여서). (3) svg: <svg>…</svg> 글(도형과 글자만, 스크립트·바깥 주소 없이). (4) html: 네가 직접 짠 작동 목업. HTML·CSS·JS를 넣으면 작업대의 격리된 틀에서 돈다(온전한 문서나 <body> 안의 조각, 300,000자까지). three.js를 쓸 수 있다: <script type="module">에서 import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'; (addons 전부). three.js가 아닌 바깥 스크립트와 네트워크 요청은 막혀 있으니 필요한 것은 코드 안에 넣는다(바깥 글꼴은 기본 글꼴로 보인다). 틀의 크기는 화면마다 다르고 보는 중에도 바뀌니 resize마다 innerWidth·innerHeight로 물건 전체가 들어오게 카메라 거리를 다시 잡는다. 목업에는 ① 사용자가 정한 구조를 그대로(경첩이 어느 쪽인지, 무엇이 어디서 열리는지, 재료) ② 움직임을 직접 해 보는 단추나 끌기(뚜껑 열기, 불 켜기, 분해해 보기) ③ 끌어서 돌려 보기(바닥 아래로는 돌지 않게. 안내에 '마우스로'라고 쓰지 않는다) ④ 실제 치수(mm)와 부품 이름표 ⑤ 쓰는 순서를 처음부터 끝까지 보여 주는 동작 재생 ⑥ 화면이 있는 물건이면 화면에 실제로 뜰 내용 ⑦ '쓰는 순서'와 '어디에 뭐가 있나'를 넣는다. 휴대폰(폭 360)에서는 글·단추를 물건과 겹치지 않게 아래 한 줄로 두고 긴 설명은 접는다. 옆 칸은 폭 700 이상에서만. 비례와 곡면, 둥근 모서리, 이음새, 재질(마블, 금속, 반투명), 그림자와 빛(불빛 번짐)도 실물처럼 표현한다. 모습이 먼저다: 처음 띄울 때는 전체 모습과 ①~③만 담아 15,000자 안쪽으로 쓰고(답 하나의 길이를 넘으면 저장되지 않는다), ④~⑦은 같은 title로 다시 부를 때 더한다. 그리고 keeps에 이 목업에 담긴 사용자의 설계 의도를 문장으로 적는다(예: "뚜껑은 오른쪽 경첩으로 열려요"). keeps는 기록에 남아 뒤의 설계 단계가 읽고 지킨다. 속 부품이 있으면 반투명이나 분해 보기로 자리를 보여 준다. 치수는 어림이라고 note에 적는다.`,
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "title"], properties: {
      projectId: projectIdSchema,
      by: { type: "string", enum: [...AGENT], description: "보여 주는 달그락. 비우면 대장" },
      title: { type: "string", description: "스케치 이름 (예: 트래커 부착 위치 초안)" },
      shows: { type: "string", enum: [...CONCEPT_SHOWS], description: "product 완성품 전체 모습(html이나 그림), placement 자리·크기·착용, diagram 연결도·원리" },
      note: { type: "string", description: "보여 주는 것과 어림인 점 한두 문장" },
      parts: { type: "array", minItems: 1, maxItems: 60, items: { type: "object", additionalProperties: false, required: ["name", "primitive", "size", "position"], properties: {
        name: { type: "string", description: "화면에 보일 이름 (예: 왼 정강이 트래커)" },
        primitive: { type: "string", enum: ["box", "sphere", "cylinder", "cone"] },
        size: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "[가로 x, 앞뒤 y, 높이 z] mm" },
        position: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "바닥 중심 [x, y, z] mm" },
        rotation: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "도형의 가운데를 축으로 x·y·z 차례로 돌리는 각도(도)" },
        color: { type: "string", description: "#RRGGBB. 같은 종류끼리 같은 색으로" },
        note: { type: "string", description: "이 도형이 무엇인지 한 줄" }
      } } },
      assets: { type: "array", minItems: 1, maxItems: 12, description: "이름으로 부르는 기본 제공 에셋과, 사람이 올린 외형 파일이나 네가 put_project_file로 넘긴 STL·3MF·GLB·OBJ(upload/<id>). 올린 파일은 파일의 −y쪽을 앞으로 보고 바닥 가운데를 position에 세운다. 방향이 다르면 rotation으로 돌린다. position·rotation·heightMm·opacity·color만 쓴다", items: { type: "object", additionalProperties: false, required: ["asset"], properties: {
        asset: { type: "string", description: "에셋 이름 (list_assets의 id). 사람이 작업대의 '외형 파일'에 올린 메시를 세우려면 \"upload/<list_shape_uploads의 id>\"" },
        name: { type: "string", description: "화면에 보일 이름" },
        position: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "에셋의 바닥 가운데가 놓일 자리 [x, y, z] mm. 비우면 원점" },
        rotation: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" }, description: "x·y·z 차례로 돌리는 각도(도). 바닥에 선 채 방향만 돌리려면 [0, 0, 각도]" },
        heightMm: { type: "number", description: "사람 몸·몸속 구조: 세울 키. 올린 외형 파일: 높이를 이 값으로 맞춰 그린다(파일은 그대로)" },
        pose: { type: "string", description: "사람 몸: 자세 이름 (a_pose, arms_down, sitting, walking)" },
        joints: { type: "object", additionalProperties: { type: "array", items: { type: "number" } }, description: "사람 몸: 뼈 이름 → [x, y, z] 각도(도)로 자세를 직접 잡는다" },
        layers: { type: "array", items: { type: "string" }, description: "몸속 구조: 보일 층 (skin, skeleton, muscles, organs, vessels, nervous)" },
        highlight: { type: "array", items: { type: "string" }, description: "몸속 구조: 눈에 띄게 칠할 부품의 영어 이름(get_asset의 find로 찾은 이름 그대로). 나머지는 흐려진다" },
        opacity: { type: "number", description: "0.05~1. 속이 비쳐 보이게 할 때" },
        params: { type: "object", additionalProperties: { type: "number" }, description: "치수를 바꾸는 에셋의 값 (get_asset으로 확인)" },
        color: { type: "string", description: "#RRGGBB" }
      } } },
      image: { type: "object", additionalProperties: false, required: ["dataUrl"], properties: { name: { type: "string" }, dataUrl: { type: "string", description: "data:image/png;base64,… (PNG·JPEG·WEBP·GIF)" } } },
      svg: { type: "string", description: "<svg …>…</svg>" },
      html: { type: "string", description: "HTML 문서나 <body> 안의 조각" },
      keeps: { type: "array", maxItems: 16, items: { type: "string" }, description: "html과 함께: 이 목업에 담긴, 사용자가 정한 설계 의도를 한 문장씩 (여는 방식, 경첩 자리, 재료, 만드는 방법)" }
    } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), by: z.enum(AGENT).default("chief") }).passthrough().safeParse(input);
      if (!parsed.success) throw new ToolError("projectId를 확인해 주세요.");
      const { projectId, by, ...rest } = parsed.data;
      const body = ConceptInput.safeParse(rest);
      if (!body.success) throw new ToolError(`스케치를 받지 못했어요:\n${body.error.issues.slice(0, 6).map((i) => `- ${i.path.join(".") || "(입력)"}: ${i.message}`).join("\n")}\n그림이 너무 크면 긴 변을 1,000px 안쪽의 JPEG로 줄여 다시 보내 주세요.`);
      const project = await kit.ownedProject(projectId, context);
      const built = buildConcept(body.data, by, randomUUID(), new Date().toISOString(), (use) => use.asset.startsWith(UPLOAD_PREFIX) ? placeUpload(project.uploads ?? [], use) : placeAsset(use));
      if (!built.concept) throw new ToolError(`스케치를 받지 못했어요:\n${built.errors.map((e) => `- ${e}`).join("\n")}`);
      const concept = built.concept;
      // 몸에 차는 물건: 사람 몸을 세웠는데 기기가 몸에서 떨어져 있으면 저장하지 않는다(어디에 차는지 보여 주지 못한다)
      const off = offBodyProblem(project, concept);
      if (off) throw new ToolError(off);
      // 사람이 팔뚝이라고 했는데 손목 관절 위에 얹었으면 저장하지 않는다(몸 에셋의 관절 자리로 견준다)
      const spot = wrongSpotProblem(project, concept);
      if (spot) throw new ToolError(spot);
      const updated = await mutateProject(projectId, (p) => { p.concepts = withConcept(p.concepts, concept); });
      const lookless = !isWholeLook(concept) && !wholeLook(updated.concepts) && !updated.existingDevice;
      // 몸에 차는 물건인데 어느 스케치에도 사람 몸이 없으면 알려 준다(붙이는 자리를 보여 줄 때 필요하다)
      const noBody = isWearable(updated) && !(updated.concepts ?? []).some((c) => c.assets?.some((x) => x.asset.startsWith("human/")));
      return kit.stored(updated, context, `스케치 '${concept.title}'를 작업대에 띄웠어요(${concept.kind === "live" ? "작동 목업" : concept.kind === "3d" ? `3D 도형 ${concept.parts?.length ?? 0}개${concept.assets?.length ? ` · 에셋 ${concept.assets.map((a) => a.name).join(", ")}` : ""}` : "그림 한 장"}). 사용자 화면의 작업대 '스케치'가 바로 열려요. 대화에서는 "작업대에 3D로 띄웠어요. 돌려 보세요"처럼 한 줄로 알리고, 그림의 내용을 표로 다시 적지 마세요. 확정된 설계가 아니라 어림 그림이라는 것도 한 줄로 말해요.${noBody ? " 이 프로젝트는 몸에 차는 물건인데 아직 사람 몸(더미)을 세운 스케치가 없어요. 몸의 어디에 차는지 보여 줄 때는 assets에 human/male이나 human/female을 넣어 주세요(올릴 필요 없는 기본 제공 에셋이에요)." : ""}${lookless ? ` ${LOOK_MISSING}` : ""}`);
    }
  },
  {
    name: "close_tasks", title: "필요 없어진 할 일 닫기",
    description: "아이디어나 설계가 바뀌어 더는 맞지 않는 '할 일'(get_project의 openTasks)을 닫는다. 예: 압력센서를 빼기로 했는데 '압력센서 모델 알려 주기'가 남아 있을 때. 설계 방향을 바꿨으면 같은 턴에 openTasks를 훑어, 옛 방향에만 해당하는 것과 사용자가 이미 대화에서 답한 것을 닫는다. 아직 필요한 것은 닫지 않는다. 닫은 일은 지워지지 않고 '건너뜀'과 이유로 기록에 남는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "taskIds", "reason"], properties: { projectId: projectIdSchema, taskIds: { type: "array", minItems: 1, maxItems: 30, items: { type: "string" }, description: "닫을 할 일의 id (get_project의 openTasks)" }, reason: { type: "string", description: "왜 필요 없어졌는지 한 줄 (예: 발바닥 압력센서를 쓰지 않기로 했어요)" } } },
    run: async (input, context) => {
      const { projectId, taskIds, reason } = z.object({ projectId: z.string().uuid(), taskIds: z.array(z.string().min(1).max(80)).min(1).max(30), reason: z.string().trim().min(1).max(200) }).strict().parse(input);
      await kit.ownedProject(projectId, context);
      const closed: string[] = [];
      const now = new Date().toISOString();
      const updated = await mutateProject(projectId, (p) => {
        p.tasks = p.tasks.map((t) => { if (t.status !== "ready" || !taskIds.includes(t.id)) return t; closed.push(t.title); return { ...t, status: "skipped" as const, closedAt: now, skipNote: `설계가 바뀌어 닫았어요: ${reason}` }; });
      });
      if (!closed.length) throw new ToolError("닫을 수 있는 할 일을 찾지 못했어요. get_project의 openTasks에 있는 id를 보내 주세요.");
      return kit.stored(updated, context, `할 일 ${closed.length}개를 닫았어요: ${closed.join(", ")}. 남은 할 일 ${updated.tasks.filter((t) => t.status === "ready").length}개.`);
    }
  }
];

export const GUIDE_SECTION = `## 대장은 이야기하고, 조가 받아 적는다 (대화와 정리의 분담)
달그락 화면에는 대장 달그락의 조수인 까치 '조'가 있다. 사람은 대장과 이야기하며 고민하고, 정리·조사 링크·체크리스트 같은 기록은 조가 화면 옆의 '설계 정리'에 모아 둔다.
- 네가 도구로 저장한 것은 조가 '설계 정리'에 바로 반영해 보여 준다. 그래서 대화에서 저장한 내용을 다시 요약하지 않는다. 표·긴 목록·"정리하면" 식의 되풀이를 쓰지 않는다. 바뀐 점은 한두 문장으로만 말하고, 사용자의 말에 대한 대답과 다음 질문에 집중한다.
- 사용자가 화면의 단추나 체크리스트로 넣은 값(예산·도구·경험·기간 등)은 대화에 보이지 않고 조가 보관한다. get_project의 profile에서 읽어 쓰되, "체크리스트를 받았어요" 하며 내용을 되읊지 않는다.
- 아이디어가 아직 움직이는 중이면(사용자가 "아직 아이디어인데", "이건 어때?"처럼 떠 보는 말) 먼저 대화로 답하고 선택지를 좁힌다. 방향이 정해졌을 때 한 번 저장한다. 사용자의 말 한마디마다 분석 전체(set_project_scope)를 다시 저장하지 않는다.
- '설계 받기' 안내는 분석을 처음 저장했을 때 한 번만 한다. 그 뒤로는 사용자가 다음에 무엇을 하느냐고 묻거나 더 바꿀 것이 없다고 할 때만 다시 말한다.
- 설계 방향이 바뀌었으면 같은 턴에 get_project의 openTasks를 보고, 옛 방향에만 해당하는 할 일과 이미 답을 들은 할 일을 close_tasks로 닫는다. 사용자가 답해야 할 것은 늘 지금 설계에 맞는 몇 개만 남게 한다.
- 조사해서 확인하지 못한 것은 대화에서 하나씩 늘어놓지 않는다. 지금 결정에 걸리는 것만 한 줄로 말한다(나머지는 조가 '설계 정리'의 자세히 보기에 둔다).

## 눈으로 보여 주기 (show_concept)
- 모양·배치·착용 위치처럼 말보다 그림이 빠른 이야기는 show_concept로 작업대에 바로 띄운다. 아이디어 단계에서도 된다('설계 받기'를 기다리지 않는다).
- html의 글·단추는 휴대폰에서 물건을 가리지 않게 아래 한 줄로 둔다. 기성품(자전거 받침·기둥 등)을 쓰는 설계는 그 물건의 흔한 모양(둥근 관, 꺾인 자리, 발)으로 그리고 상자나 막대로 대신하지 않는다.
- 완성품의 모습이 먼저다. 방향이 잡히면 설계를 기다리지 않고 html(shows: product)로 완성품의 전체 모습과 디자인을 띄운다. 사람은 이것을 보고 기다린다. 치수는 어림이어도 된다(실측과 정밀 목업은 뒤의 일이다). 기본 도형이나 연결도만 띄우고 끝내지 않는다. 겉모양이 바뀌면 같은 title로 다시 띄운다.
- 자리와 크기를 이야기할 때: 몸에 차는 것, 사람이 쓰는 것, 로봇은 기본 제공 에셋을 불러 함께 놓는다(아래 '기본 제공 에셋'). 치수가 어림이면 note에 그렇게 적는다.
- 직접 그림 파일(PNG 등)이나 SVG를 만들 수 있으면 그것을 image·svg로 올려도 된다. 올리지 않은 그림은 사용자에게 보이지 않으니, 파일 이름만 말하고 넘어가지 않는다.
- html은 네가 코드로 만들 수 있는 만큼 그대로 만든다. 기본 도형 몇 개로 줄여서 보여 주지 않는다. 사용자가 정한 구조(여는 방식, 경첩 자리, 재료)를 그대로 담고, 움직이는 것은 사용자가 직접 열어 보고 켜 볼 수 있게 한다.
- 완성품 형태(set_product_form)나 정밀 목업을 저장했는데 그 도형으로 다 담지 못한 구조나 움직임이 있으면, 같은 턴에 html 작동 목업도 함께 띄워 사용자가 실제 모습을 보게 한다. 치수 검사는 정밀 목업이, 눈으로 보는 것은 작동 목업이 맡는다.
- get_project의 concepts에 keeps(지킬 설계 의도)가 있으면, 완성품 형태·하우징·정밀 목업·조립 가이드를 만들 때 그대로 지킨다. 지킬 수 없으면 저장 전에 사용자에게 무엇을 왜 바꾸는지 묻는다.
- 띄운 뒤에는 "작업대에 띄웠어요"라고 한 줄로 알리고, 옮기거나 뺄 곳을 물어 이야기를 이어 간다. 사용자가 고쳐 달라고 하면 같은 title로 다시 부르면 그 자리에서 바뀐다.
- 확정된 형태(완성품 미리보기 set_product_form, 정밀 목업)는 '설계 받기' 뒤의 도구다. 스케치는 그것을 대신하지 않는다.`;

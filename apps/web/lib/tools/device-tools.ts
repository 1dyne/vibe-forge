import { z } from "zod";
import { INGEST_LIMITS, latestValues, strokeShape, type Sample } from "../device/data";
import { EXAMPLE_FILES } from "../device/examples";
import { KIND_INFO } from "../device/notify";
import { DEVICE_SCOPES, kindsFor, listDevices, readData, READ_LIMITS } from "../device/registry";
import { DEVICE_LIMITS } from "../device/store";
import { putDeviceExamples } from "../device/workbench-files";
import { RATE_LIMITS } from "../rate-limit";
import { RISK_DOMAINS } from "../scope";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { currentVault } from "../vault";

// 만든 기기와 달그락이 주고받는 길(기기 API)을 설계에 쓰기 위한 도구.
// 기기를 만들고 열쇠를 보는 것은 사람만 한다. 이 파일의 어떤 도구도 열쇠 값을 받거나 돌려주지 않는다.

export const GUIDE_SECTION = `## 만든 기기와 달그락 잇기 (device_api_guide · put_device_examples · read_device_data)
만든 기기가 달그락의 알림을 받아 보여 주거나(예: 캐릭터 키링), 측정값·필기 획을 달그락 화면으로 보내려면 기기 API를 쓴다.
- 기기 등록은 사람만 한다. 사람이 작업대의 '기기 데이터' 화면에서 기기를 만들면 그 기기 전용 열쇠가 한 번만 보인다. 너는 열쇠를 묻지도, 받아 적지도, 코드에 넣어 주지도 않는다. 사람이 대화에 열쇠를 붙여 넣으면 쓰지 말고 "그 열쇠는 끊고 새로 만들어 주세요"라고 안내한다. ESP32에서는 열쇠와 Wi-Fi 값을 코드에 적지 않는다: #include "dalgrak_secrets.h"의 dgkDeviceKey() · dgkWifiSsid() · dgkWifiPass()로 읽고, 사람이 '보드에 올리기' 화면의 칸에 넣는다(그 사람의 브라우저에서만 펌웨어에 들어간다).
- 열쇠의 범위는 좁다: 그 기기의 알림 읽기와, 묶인 프로젝트로 데이터 보내기뿐이다. 설계 고치기·대화·계정 정보는 못 한다. 기기를 잃어버리면 같은 화면의 '끊기'로 바로 막는다. 이 두 가지를 기기를 만들라고 안내할 때 함께 말한다.
- 먼저 device_api_guide로 경로·형식·제한과 지금 등록된 기기(이름·마지막 접속)를 읽는다. 지어내지 않는다.
- 알림은 종류·짧은 제목·프로젝트 이름·시각·중요도·색·아이콘 코드뿐이다(대화 원문 없음). 작은 화면·LED에 그대로 쓸 수 있게 설계한다.
- 받는 길은 둘: 마이크로컨트롤러는 주기적으로 묻기(조건부 요청), 리눅스 미니컴퓨터는 오래 물고 있기(SSE). 보드에 맞는 쪽을 고른다.
- 기기가 데이터를 보내려면 프로젝트에 데이터 약속(set_data_contract)이 있어야 한다. 서버가 줄마다 약속으로 검사하고, 틀린 줄은 이유와 함께 거절한다. 약속의 보드→앱 메시지에 x, y(와 있으면 pen·t·p)가 있으면 화면이 필기로 그린다.
- 예제가 필요하면 put_device_examples로 ESP32(아두이노)·리눅스(파이썬) 예제를 작업대에 둔다. 열쇠 자리는 비어 있고, TLS 인증서 확인을 끄지 않는다. 예제는 실제 보드에서 돌려 본 코드가 아니라고 말한다.
- 기기가 보낸 값은 read_device_data로 읽는다(최근 ${DEVICE_LIMITS.dataDays}일, 기기마다 정해진 양까지만 보관). 값이 없으면 없다고 말하고 꾸며내지 않는다.
`;

const origin = (dashboardUrl: string) => { try { return new URL(dashboardUrl).origin; } catch { return "https://dalgrak.app"; } };
const perMin = (kind: keyof typeof RATE_LIMITS) => `${RATE_LIMITS[kind].limit}회/분`;

export function deviceApiText(base: string): string {
  const accounts = RISK_DOMAINS.accounts.safety.slice(0, 2).map((line) => `- ${line.replace(/^[a-z-]+: /, "")}`).join("\n");
  return `# 기기 API (${base}/api/device/v1)
모든 요청: HTTPS, 머리말 Authorization: Bearer <기기 열쇠>. 열쇠는 사람이 '기기 데이터' 화면에서 기기를 만들 때 한 번만 본다.
열쇠가 할 수 있는 일: ${DEVICE_SCOPES.join(", ")} (그 기기의 알림 읽기·읽음 처리, 묶인 프로젝트로 데이터 보내기). 그 밖의 것은 못 한다.

## 사람에게 꼭 알릴 것
${accounts}
- 기기를 잃어버리면 '기기 데이터' 화면에서 그 기기의 '끊기'를 눌러요. 그 열쇠는 바로 쓸 수 없게 돼요.

## 알림 받기
- GET /notifications?after=<순번>&limit=<1~${READ_LIMITS.maxItems}>&max_bytes=<256~${READ_LIMITS.maxBytes}>&fmt=<json|text>
  after를 빼면 읽음 처리한 자리 뒤부터. 기본 ${READ_LIMITS.defaultItems}건·${READ_LIMITS.defaultBytes}바이트. 응답의 ETag를 If-None-Match로 다시 보내면 새 알림이 없을 때 304(본문 없음).
  json: {"items":[{"seq":12,"k":"reply","t":"달그락의 답이 도착했어요","p":"프로젝트 이름","at":"…Z","lv":"info","c":"3B82F6","i":"chat"}],"next":12,"last":12,"unread":1,"more":false}
  text: 첫 줄 "#next=12 unread=1 more=0", 그 뒤 한 줄에 알림 하나(순번·종류·중요도·색·아이콘·시각·제목·프로젝트, 탭으로 나눔)
- POST /notifications/read?upTo=<순번> (또는 본문 {"upTo":12}): 읽음 처리
- GET /notifications/stream: SSE. event: notice, id: 순번. 서버가 4분 30초 뒤 닫는다. 다시 붙을 때 Last-Event-ID를 보낸다. 기기당 동시에 2개까지.
- 종류(k): ${kindsFor("user").map((kind) => `${kind}(${KIND_INFO[kind].label}, 색 ${KIND_INFO[kind].color}, 아이콘 ${KIND_INFO[kind].icon})`).join(" · ")}
- 중요도(lv): info · warn · urgent. urgent의 색은 EF4444.
- 제목은 ${40}자, 프로젝트 이름은 ${24}자 이하. 대화 원문·사용자가 쓴 글은 없다.

## 데이터 보내기
- POST /data  본문: 줄바꿈으로 나눈 글(text/plain) 또는 {"lines":["…"]}. 한 번에 ${INGEST_LIMITS.linesPerPost}줄·${INGEST_LIMITS.bytesPerPost}바이트·한 줄 ${INGEST_LIMITS.lineChars}자까지.
  프로젝트의 데이터 약속(보드→앱 메시지)으로 줄마다 검사한다. 응답: {"accepted":2,"rejected":1,"problems":[{"n":3,"line":"…","errors":["temp=abc는 숫자가 아니에요"]}]}
  한 줄도 안 맞으면 422. 프로젝트에 묶이지 않은 기기·약속이 없는 프로젝트는 409.
- GET /me: 열쇠 확인과 한도.

## 제한
- 묻기 ${perMin("deviceRead")}, 스트림 붙기 ${perMin("deviceStream")}, 데이터 보내기 ${perMin("deviceData")} (기기당). 넘으면 429와 Retry-After(초).
- 알림은 기기마다 최근 ${DEVICE_LIMITS.eventsPerDevice}건·${DEVICE_LIMITS.eventDays}일, 데이터는 ${DEVICE_LIMITS.dataDays}일·기기마다 약 ${Math.round(DEVICE_LIMITS.dataBytesPerDevice / 1_000_000)}MB까지 보관하고 오래된 것부터 지운다.
- 지연: 서버를 거치는 길은 화면이 1초마다 새 값을 읽으므로 기기가 보낸 뒤 보통 1~2초 뒤에 보인다. USB(Web Serial)·블루투스(Web Bluetooth)로 브라우저에 직접 이으면 서버를 거치지 않아 거의 바로 보이지만, 그 브라우저가 열려 있는 동안만 받고 서버에는 남지 않는다.`;
}

export const tools: ToolDefinition[] = [
  {
    name: "device_api_guide", title: "기기 API 안내 (기기 만들기·경로·제한)",
    description: "만든 기기가 달그락의 알림을 받거나 데이터를 보내게 설계할 때 먼저 읽는다. 사람이 기기를 만드는 방법, 열쇠의 범위와 분실 시 끊는 법, 경로·형식·제한, 지금 등록된 기기(이름·마지막 접속)를 돌려준다. 열쇠 값은 돌려주지 않는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      const devices = (await listDevices(context.user.id)).filter((d) => d.projectId === null || d.projectId === projectId)
        .map((d) => ({ name: d.name, for: d.projectId ? "이 프로젝트" : "계정(모든 프로젝트 알림)", lastSeenAt: d.lastSeenAt, revoked: !!d.revokedAt, canSendData: !!d.projectId && d.hasContract && !d.revokedAt }));
      const shape = strokeShape(project.dataContract);
      const steps = `기기 만들기(사람이 해요): 달그락 화면 → 이 프로젝트의 작업대 → '기기 데이터' → 기기 이름을 적고 '기기 만들기'. 열쇠는 그때 한 번만 보이니 기기에만 넣어요.`;
      return {
        text: `${steps}\n\n${deviceApiText(origin(context.dashboardUrl))}`,
        data: { devices, hasDataContract: !!project.dataContract, penMessage: shape ? shape.messageId : null, exampleFiles: Object.values(EXAMPLE_FILES) }
      };
    }
  },
  {
    name: "put_device_examples", title: "기기 쪽 예제 코드 작업대에 두기",
    description: "ESP32(아두이노)와 리눅스(파이썬)의 알림 받기·데이터 보내기 최소 예제를 작업대에 둔다. 열쇠 자리는 비어 있고(사람이 채운다) TLS 인증서 확인을 끄지 않는다. 데이터 약속이 있으면 그 예시 줄을 보내는 코드가 들어간다. 다시 부르면 같은 이름의 예제를 새로 만든다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      await kit.ownedProject(projectId, context);
      const updated = await putDeviceExamples(projectId, origin(context.dashboardUrl));
      if (!updated) throw new ToolError("프로젝트를 찾을 수 없어요.");
      return kit.stored(updated, context, `기기 쪽 예제를 작업대에 뒀어요: ${Object.values(EXAMPLE_FILES).join(", ")}\n열쇠는 넣지 않았어요. 사람이 '기기 데이터' 화면에서 기기를 만들고 자기 기기에만 넣어요. 실제 보드에서 돌려 본 코드는 아니에요.`);
    }
  },
  {
    name: "read_device_data", title: "기기가 보낸 최근 데이터 읽기",
    description: "이 프로젝트의 기기가 보낸 최근 값을 읽는다: 이름별 가장 최근 값, 최근 줄, 약속에 안 맞아 표시된 줄과 이유. 보관 기간이 지난 값은 없다. 값이 없으면 빈 결과를 그대로 돌려준다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, lines: { type: "integer", minimum: 1, maximum: 100, description: "돌려줄 최근 줄 수 (기본 20)" } } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId, lines = 20 } = z.object({ projectId: z.string().uuid(), lines: z.number().int().min(1).max(100).optional() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      const vault = currentVault();
      if (!vault || vault.ownerId !== context.user.id) throw new ToolError("지금은 기기 데이터를 열 수 없어요. 다시 연결한 뒤 시도해 주세요.");
      const { batches } = await readData({ ownerId: vault.ownerId, key: vault.key }, projectId, -1, 40);
      const samples: Sample[] = batches.flatMap((batch) => batch.lines.map((line) => ({ at: batch.at, line })));
      const good = samples.filter((s) => s.line.ok), bad = samples.filter((s) => !s.line.ok);
      const latest = project.dataContract ? latestValues(project.dataContract, samples) : [];
      const text = !samples.length
        ? `기기가 보낸 값이 아직 없어요(최근 ${DEVICE_LIMITS.dataDays}일 기준).${project.dataContract ? "" : " 데이터 약속(set_data_contract)도 아직 없어요."}`
        : `최근 값 ${good.length}줄${bad.length ? `, 약속에 안 맞은 줄 ${bad.length}개` : ""}.\n${latest.map((v) => `- ${v.messageId}.${v.field} = ${v.value}${v.unit ? ` ${v.unit}` : ""} (${v.at})`).join("\n")}`;
      return { text, data: { latest, recent: good.slice(-lines).map((s) => ({ at: s.at, line: s.line.l })), rejected: bad.slice(-10).map((s) => ({ at: s.at, line: s.line.l, errors: s.line.e ?? [] })), retentionDays: DEVICE_LIMITS.dataDays } };
    }
  }
];

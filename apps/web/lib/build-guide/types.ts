// 만들기(Build) 가이드의 자료 모양. 계산만 하는 파일들이 함께 쓴다(Node 모듈 없음, 화면도 읽는다).
//
// 사람의 단위는 '하루(한 번 앉는 자리)'다: 메이커스페이스에 가서 출력을 걸고, 도는 동안 납땜하고,
// 끝나면 손에 무엇이 남는지를 먼저 본다. 그래서 가이드는 단계의 긴 목록이 아니라
// 자리(session) → 그 자리에서 나란히 도는 줄(track) → 한 번에 하나인 단계(step)로 짠다.

export type StepKind =
  | "prepare"        // 부품·도구 꺼내 놓기
  | "print_start"    // 출력 걸기 (기계가 도는 줄의 시작)
  | "print_watch"    // 첫 층이 붙는지 보기
  | "print_collect"  // 출력물 떼기
  | "place"          // 놓기·꽂기 (소켓, 브레드보드, 케이블)
  | "wire"           // 점퍼선 잇기
  | "solder"         // 납땜
  | "check"          // 중간 테스트 (눈·통전·전압·전원·시리얼)
  | "wait"           // 기다리기 (접착제 굳기, 충전, 출력 끝나기)
  | "flash"          // 코드 올리기
  | "housing"        // 하우징에 넣기·대 보기·고정
  | "close"          // 덮기 (이 뒤에는 안쪽에 손이 닿지 않는다)
  | "tryout"         // 손에 들고 써 보기
  | "fix"            // 막혔을 때 끼워 넣는 고치기 단계
  | (string & {});   // 달그락이 자유롭게 적은 종류 (윤활하기, 색칠하기 …). 그림과 아이콘은 두루 쓰는 것으로 보인다

export type Where = "makerspace" | "home" | "any";
export type SafetyDomain = "lithium" | "mains" | "heat" | "wearable";
export type WireColor = "red" | "black" | "yellow" | "green" | "blue" | "orange" | "white" | "purple";

/** 선의 한쪽 끝. label은 보드에 인쇄된 이름 그대로다(부품 카드의 핀 이름) */
export type GuidePin = { ref: string; pin: string; label: string; partName: string; /** 부품에서 나온 선 자체가 이 끝이다(로드셀의 빨간 선처럼) */ lead?: boolean; /** 무슨 부품인지 쉬운 말(진동 모터, 보드). 단계 제목에 쓴다 */ plain?: string; /** 헤더로 나오지 않은 납땜 자리(보드 뒷면의 전지 패드처럼): 점퍼선·브레드보드로는 닿지 않는다 */ pad?: boolean };
export type GuideConnection = { from: GuidePin; to: GuidePin; net: string; netKind: "power" | "ground" | "signal"; color: WireColor; /** 자를 길이("7cm", "약 32cm"). 설계에서 잴 수 있을 때만 (wire-cut.ts) */ cutLength?: string };

export type StepCheck = {
  how: "look" | "continuity" | "voltage" | "power_on" | "serial" | "behavior";
  /** 멀티미터 모드. 눈으로 보는 확인이면 null */
  meter: "통전(삐 소리)" | "DC 전압" | null;
  /** 리드를 대는 두 자리들. 눈으로 보는 확인이면 비어 있다 */
  probes: Array<{ a: GuidePin; b: GuidePin }>;
  /** 맞게 됐을 때 보이는·들리는 것 */
  expect: string;
  /** 다르면 먼저 할 일 */
  ifNot: string;
  /** 이 확인이 지키는 단계들(방금 한 위험한 단계) */
  guards: string[];
};

/** 빵판의 구멍: 홈의 왼쪽·오른쪽, 줄(USB 단자 쪽 끝이 1번), 칸(왼쪽 0~4, 오른쪽 7~11). 레일이면 rail과 차례 n */
export type BreadHole = { side?: "L" | "R"; row?: number; col?: number; rail?: "L+" | "L-" | "R+" | "R-"; n?: number };
/** 선의 끝: 빵판의 구멍이거나 부품의 핀("DISP1.VCC") */
export type BreadEnd = { hole: BreadHole; pin?: undefined } | { pin: string; hole?: undefined };
export type BreadWire = { from: BreadEnd; to: BreadEnd; color: WireColor };
export type BreadSeat = { ref: string; legs: Array<{ pin: string; label: string; hole: BreadHole }>; /** 보드: 차지하는 줄 수 */ rows?: number; board?: boolean };
/** 이 단계가 빵판에 하는 일 (lib/build-guide/breadboard.ts가 정한 자리) */
export type StepBread = { seats?: BreadSeat[]; wires?: BreadWire[]; /** 이 단계가 만드는 모음 줄 */ bus?: { name: string; rows: number[]; side: "L" | "R"; rail?: string }; /** 빵판에 꽂지 않고 옆에 두는 보드의 ref: 판과 보드를 놓고 1번 줄을 정하는 단계 */ beside?: string };
/** 플러그째 꽂는 일: 서보를 드라이버의 번호 자리에, 어댑터를 전원 잭에 */
export type StepPlug = { kind: "servo"; servo: string; driver: string; channel: number } | { kind: "dc"; jack: string; adapter: string; /** 회로에 잇기 전에 어댑터만 꽂아 전압을 잰다 */ measure?: true };
/** 몸체 단계의 한 줄이 하는 일 하나. 그림(body-stage.ts)이 줄마다 이것을 그린다: 대 보기 · 넣기 · 나사 · 테이프 · 날개에 끼우기 · 날개 나사 · 닫기 · 올리기 · 부위 나사 · 선 꽂기 · 켜 보기 */
export type BodyView = { do: "fit" | "mount" | "screw" | "tape" | "attach" | "fix" | "close" | "join" | "bolt" | "wire" | "power" | "loose" | "usb" | "whole" | /** 선 끝을 꽂는 자리를 크게 */ "plug" | /** 전원 넣기 전에 다시 보기 */ "recheck" | /** 서보가 들어갈 자리를 먼저 본다 */ "seats"; refs?: string[]; /** fit: 앞 줄에서 이미 놓아 본 것 */ seen?: string[]; /** whole: 다 만든 몸체. 전원을 꽂는 그림, 날개 자리를 짚는 그림 */ plug?: true; horns?: true; /** 아직 닫지 않은 부위: 앞쪽 조각을 옆에 둔 모습 */ open?: string[]; /** whole: 이 줄에서 볼 창(형태의 이름) */ spots?: string[]; /** usb: 구멍이 없어 이 부위를 들어 올려야 닿는다 */ lift?: string; /** 무게추(와셔) */ weight?: true; /** power: 다시 뺀다 */ off?: true; /** 나사 수. 설계에 적힌 것만 */ screws?: number; /** 나사 구멍이 없어 양면테이프로 붙인다 */ tape?: true; /** wire: 꽂을 드라이버 자리 */ channel?: number; /** wire: 꽂을 핀과 선의 색 */ leads?: LooseLead[] };
/** 부품 하나에 꽂혀 있던 선: 부품에 적힌 핀 이름과 선의 색 */
export type LooseLead = { pin: string; color: WireColor };

export type GuideStep = {
  id: string;
  kind: StepKind;
  /** hands: 사람이 손으로 하는 줄(한 번에 하나) / machine: 기계나 시간이 하는 줄(사람은 다른 일을 한다) */
  track: "hands" | "machine";
  /** 짧은 이름 (목록용) */
  title: string;
  /** 지금 할 한 가지. 해요체 한 문장 */
  action: string;
  /** 이 단계를 더 잘게 나눈 줄. 있으면 화면이 한 줄씩 넘기며 보여 준다(달그락이 쓴 쉬운 순서) */
  lines?: string[];
  parts: Array<{ ref: string; name: string }>;
  connections: GuideConnection[];
  /** 이 단계의 선을 몇 cm로 자르는지 (wire-cut.ts) */
  cuts?: import("./wire-cut").WireCut[];
  /** 이 장치에서 처음 자르는 단계: 끝을 얼마나 벗기는지 한 번 말한다 */ strip?: true;
  /** 꺼내 놓기: 미리 잘라 둘 선의 목록 */
  cutList?: import("./wire-cut").CutList;
  /** 납땜을 몰아서 하는 단계: 전선 준비, 또는 기판 한쪽의 구멍 차례 (solder-plan.ts) */
  join?: import("./solder-plan").StepJoin;
  /** 첫 대와 똑같은 나머지를 한 장으로: 되풀이하는 차례와 한 대마다의 표시 (repeat.ts) */
  repeat?: import("./repeat").StepRepeat;
  /** 도구별로 몰아서 하는 묶음. 먼저 하나를 끝까지 만든 뒤 납땜 → 코드 → 전지 → 켜 보기 → 몸체 (place-board.ts) */
  batch?: import("./place-board").BatchId;
  /** 전지를 재고 잇는 단계 */ cell?: true;
  /** 모두 켜 보기: 한 대씩 켜졌는지 표시하는 자리들 */
  turnOn?: Array<{ key: string; label: string; no?: string }>;
  /** 이 단계가 대신하는 예전 단계들. 모두 끝낸 기록이 있으면 이 단계도 끝난 것이다 */
  was?: string[];
  /** 안전 테스트: 전원이나 전지를 잇기 전에 재는 단계 (safety-test.ts) */
  safetyTest?: true;
  tools: string[];
  /** 제대로 됐을 때의 모습 */
  doneLook: string;
  /** 이 단계에서 가장 흔한 실수. 이 단계에 맞는 것이 없으면 빈 글이다(화면은 줄을 빼고, 상관없는 말을 채우지 않는다) */
  mistake: string;
  /** 이 단계에 걸리는 안전 한 줄씩 */
  safety: Array<{ domain: SafetyDomain; line: string }>;
  check?: StepCheck;
  /** 손이 가는 시간(분). machine 줄이면 걸어 두는 데 드는 시간 */
  minutes: number;
  /** machine·wait: 기다리는 시간(분). 모르면 null */
  waitMinutes?: number | null;
  where: Where;
  /** 납땜 자리 수 */
  joints: number;
  /** 이 단계 전에 끝나 있어야 하는 것: 출력(print) */
  needs?: "print";
  /** 하우징 부위 id (출력·하우징 단계) */
  regionId?: string;
  /** 어디서 나온 단계인지: 회로 기록에서 서버가 만듦 / 달그락이 쓴 조립 가이드 / 막혔을 때 끼움 */
  origin: "circuit" | "assembly" | "housing" | "tests" | "fix";
  /** 조립의 걸음: bench = 책상 위에서 잇고 켜 보기(몸체에 넣기 전), body = 몸체를 만들고 그 안에 넣기, try = 다 만든 것을 써 보기. 목록에서 한 걸음은 한 번만 나온다 */
  phase?: "bench" | "body" | "try";
  /** 코드가 올라가 있어야 할 수 있는 단계. 코드를 나중으로 미루면 끝난 것으로 치지 않고 "코드 올린 뒤에"로 남긴다 */
  needsCode?: boolean;
  /** 이 단계가 끝났는지를 달그락 화면의 연결 상태로 안다. 카드에 그 상태를 그대로 보인다 */
  live?: "helper";
  /** 기기에 단추를 누르는 일: 어느 단추인지와 언제 먹는지 */
  button?: { name: string; note: string };
  /** 리눅스 컴퓨터 조립에서 이 단계가 하는 일 (그림과 순서 검사가 읽는다) */
  role?: ComputerRole;
  /** 노트북에서 하는 단계: 번호 붙은 따라 하기 카드 */
  howto?: HowTo;
  /** 브레드보드에 꽂는 자리와 선의 끝. 빵판이 설계에 있을 때만 있다 */
  bread?: StepBread;
  /** 커넥터째 꽂는 단계 (서보 ↔ 드라이버, 어댑터 ↔ 전원 잭) */
  plug?: StepPlug;
  /** 책상 회로를 몸 안으로 옮기는 단계: 빼기 전(out), 다시 잇기(in) */
  move?: "out" | "in";
  /** 직접 만든 몸체 모양의 단계: 어느 조각과 부품을 보일지 (lib/body) */
  shape?: { pieces: string[]; parts: string[] };
  /** 하우징 부위가 떨어진 조각 여럿일 때(왼팔·오른팔) 이 단계가 다루는 도형들(productForm.shape의 차례) */
  shapes?: number[];
  /** 서보의 흰 날개: 골라 끼운다(fit), 가운데를 맞춘다(center), 다 만든 뒤 각도를 본다(align) */
  horn?: "fit" | "center" | "align";
  /** 코드 올리기: USB를 꽂으면 보드의 이 핀을 지나 서보·모터까지 컴퓨터가 먹여 살린다. 그 선을 빼 두거나(apart), 뺄 수 없으면 손을 떼고 짧게 한다(brief) */
  usbFeed?: { pin: string; way: "apart" | "brief" };
  /** 코드 올리기를 미뤘을 때의 글. 줄 수는 lines와 같다(그림을 함께 쓴다) */
  later?: Partial<Pick<GuideStep, "action" | "lines" | "doneLook" | "mistake">>;
  /** 코드 올리기: 몸체를 다 닫은 뒤에 돌아왔을 때의 글과 그림(그림은 만든 몸체에 USB를 꽂는 자리) */
  closed?: { lines: string[]; /** 몸체 그림. 몸에 차는 물건처럼 몸체 그림이 없으면 비운다 */ view?: BodyView; /** 줄마다 다른 그림 */ views?: BodyView[] };
  /** 지금 그 글로 보이는 중이다: 책상이 아니라 다 만든 몸에서 한다 */ atBody?: boolean;
  /** 꺼내 놓기: 줄마다 늘어놓는 무리 */
  groups?: Array<"parts" | "power" | "body" | "small" | "tools">;
  /** 몸체 단계의 줄마다 하는 일 (lines와 같은 차례) */
  views?: BodyView[];
  /** 있으면 좋은 도구: 없어도 할 수 있는 방법을 단계가 말한다 */
  optionalTools?: string[];
  /** 미리 해 둔 단계 (가져온 부품에 이미 돼 있다) */
  prepared?: boolean;
  /** 장치가 여럿일 때 이 단계가 다루는 장치. label은 목록의 묶음 이름, guide면 조립 가이드(연습)의 자리로 그린다 */
  unit?: { id: string; name: string; label: string; instance?: string; guide?: boolean; /** 보드에 적는 번호. 이름 속에 이미 있으면 없다 */ no?: string; /** 납땜이 같은 것까지 모두 몇 대인가 */ all?: number };
  /** 그대로 두기: 달그락이 직접 쓴 단계. 서버가 글을 다듬거나 다른 단계로 바꾸지 않는다 */
  keep?: true;
  /** 고치기 단계: 어느 막힘에서 나왔는지 */
  stuckId?: string;
};

/** 리눅스 컴퓨터(보드를 케이스에 넣는 기기) 조립에서 단계가 하는 일. 선을 잇는 회로의 단계에는 없다 */
export type ComputerRole = "layout" | "os_image" | "insert_card" | "seat_board" | "fan_cable" | "close_lid" | "power" | "login" | "setup" | "desktop" | "signin" | "verify";
/** 노트북에서 하는 단계의 따라 하기 카드: 무엇을 열고, 무엇을 고르고, 무엇을 치는지 */
export type HowToItem = { text: string; /** 그대로 복사해 쓰는 글자(명령·기기 이름) */ copy?: string; /** 노트북에서 치는 명령이 윈도우와 맥에서 다를 때 */ os?: OsCopy; /** 공식 내려받기·문서 */ link?: { url: string; label: string }; /** 작업대의 파일(내려받기) */ file?: { itemId: string; name: string }; /** 노트북 화면의 이 자리를 본뜬 그림 */ pic?: "imager_device" | "imager_os" | "imager_storage"; /** 그림에 적을 고를 것 */ pick?: string };
/** 컴퓨터마다 다른 명령. 화면은 윈도우·맥 가운데 하나를 골라 보인다 */
export type OsCopy = { win: string; mac: string };
export type HowTo = { /** 이 일이 무엇인지 쉬운 말 세 줄까지 */ intro?: string[]; /** 그림에 보일 잇는 방법 */ net?: "lan" | "wifi"; items: HowToItem[]; /** 먼저 갖춰야 하는 계정과 쓰는 까닭 */ needs?: NeedRow[]; /** 위의 길이 막혔을 때의 다른 길 */ fallback?: { title: string; items: HowToItem[] } };
/** 미리 갖출 것 한 줄: 이름, 무엇에 쓰는지, 값이나 없을 때의 길 */
export type NeedRow = { name: string; why: string; note?: string };

export type OutcomeIcon = "circuit" | "power" | "code" | "print" | "housing" | "device";
export type Outcome = { icon: OutcomeIcon; text: string };

export type SessionTrack = {
  id: "hands" | "print" | "wait";
  label: string;
  minutes: number | null;
  stepIds: string[];
  /** print·wait 줄: 이 단계가 끝난 뒤에 시작한다 */
  startsAfter?: string | null;
  /** 이 자리 안에 끝나는지. 끝나지 않으면 다음 자리에서 찾는다 */
  finishesHere?: boolean;
};

/** from 이상 to 미만 */
export type SessionPart = { from: number; to: number };
export type BuildSession = {
  id: string;
  index: number;
  title: string;
  where: Exclude<Where, "any">;
  /** 그날 하는 일: "조종기 납땜". 예전에 만든 가이드에는 없다 */
  work?: string;
  /** 되풀이 단계를 이 날에 몇 번째부터 몇 번째까지 하는지. 여러 날에 나눈 단계는 stepIds에 날마다 나온다 */
  parts?: Record<string, SessionPart>;
  /** 손이 가는 시간의 합(분), 기다림 포함 */
  minutes: number;
  /** 출력이 끝나기를 기다리는 시간(분). 할 일이 먼저 끝났을 때만 */
  idleMinutes?: number;
  /** 오늘 끝나면 갖게 될 것 */
  outcome: Outcome[];
  tracks: SessionTrack[];
  /** 사람이 하는 순서 그대로 */
  stepIds: string[];
  /** 이 자리에 챙겨 갈 도구 */
  tools: string[];
  /** 왜 여기서 자리를 끊었는지 (안쪽 기록) */
  breakReason?: string; // 사람 화면으로 내보내지 않는다 (SessionView에는 없다)
};

export type PrintJob = {
  regionId: string;
  /** 파일(조각)이 둘 이상으로 나뉘어 나오면 그 수 */
  files?: number;
  name: string;
  /** 출력에 걸리는 시간(분). 모르면 null */
  minutes: number | null;
  /** 감싸는 상자 크기 mm */
  sizeMm: [number, number, number] | null;
  /** 프린터 판에 들어가는지. 판 크기를 모르면 null */
  fitsBed: boolean | null;
  /** 값의 근거: estimator(출력 추정기) / housing_time(하우징 계획에 적힌 시간) / rough(상자 겉넓이로 어림) / unknown */
  basis: "estimator" | "housing_time" | "rough" | "unknown";
};

export type BuildGuide = {
  version: 1;
  /** 무엇에서 만들었는지의 지문. 회로·하우징·준비물이 바뀌면 달라져 다시 만든다 */
  basis: string;
  generatedAt: string;
  source: "circuit" | "assembly" | "housing_only";
  sessions: BuildSession[];
  steps: GuideStep[];
  print: { jobs: PrintJob[]; totalMinutes: number | null; where: "makerspace" | "home" | "service" | "none" };
  /** 만들면서 서버가 채우지 못한 것 (안쪽 기록) */
  notes: string[];
  /** 달그락이 고친 가이드를 순서·안전 검사에 돌려 찾은 것. 사람에게 보인다. 없으면 자리도 없다 */
  /** 이 가이드를 만들 때의 잇는 방식(바로 납땜인가, 꽂아 보고 납땜인가). 바뀌면 끝낸 기록을 옮긴다 */
  way?: "solder" | "breadboard";
  findings?: GuideFinding[];
};

/** must: 하기 전에 꼭 볼 것 / look: 알아 둘 것. restore는 되돌릴 수 있는 뺀 단계의 id */
/** for: "agent"는 달그락만 읽는다(사람 화면에는 없다). title은 빠진 단계의 이름, line은 그 단계에 있던 안전 안내 */
export type GuideFinding = { code: string; level: "must" | "look"; message: string; stepId?: string; restore?: string; for?: "agent"; title?: string; line?: string };

/** 단계를 놓을 자리: 앞뒤 단계의 id를 가까운 것부터 적어 둔다. 가이드를 다시 만들어 하나가 사라져도 그다음 것을 찾아 선다 */
export type StepAnchor = { first: "after" | "before"; after: string[]; before: string[] };
/** 달그락이 쓴 단계. 선은 "부품.핀"으로 적고, 화면에 보일 핀 이름은 가이드를 만들 때 회로에서 읽는다 */
export type OwnStep = { title: string; action: string; lines?: string[]; doneLook?: string; mistake?: string; kind?: string; parts?: string[]; wires?: Array<{ from: string; to: string }>; tools?: string[]; minutes?: number; waitMinutes?: number; where?: Where; phase?: "bench" | "body" | "try"; needsCode?: boolean };
/** 달그락이 가이드에 한 일. 차례대로 다시 얹으므로 설계가 바뀌어 가이드를 새로 만들어도 남는다 */
export type StepEdit =
  | { op: "add"; id: string; at: string; anchor: StepAnchor; step: OwnStep }
  | { op: "move"; id: string; at: string; anchor: StepAnchor }
  | { op: "remove"; id: string; at: string; title: string; why?: string }
  | { op: "keep"; id: string; at: string; anchor: StepAnchor; step: GuideStep; /** 부품이나 선을 바꿨으면 그것 */ change?: Pick<OwnStep, "parts" | "wires"> };

export type StepStatus = "todo" | "done" | "stuck" | "redo" | "skipped";
export type StepRecord = { status: StepStatus; at: string; by: "person" | "agent"; note?: string; attempts: number };

export type StuckAdapt =
  | { type: "insert_fix"; fix: Pick<GuideStep, "title" | "action" | "doneLook" | "mistake" | "tools" | "minutes"> }
  | { type: "redo" }
  | { type: "stop"; line: string }
  | { type: "ask" };

export type StuckSymptom = { id: string; label: string; icon: "heat" | "bridge" | "loose" | "find" | "meter" | "dead" | "fit" | "print" | "code" | "other"; firstAid: string; adapt: StuckAdapt; urgent?: boolean };

export type StuckReport = {
  id: string;
  stepId: string;
  symptomId: string;
  symptomLabel: string;
  text: string;
  hasPhoto: boolean;
  at: string;
  status: "open" | "resolved";
  /** 바로 해 볼 것 (서버가 아는 것) */
  firstAid: string;
  /** 가이드가 어떻게 바뀌었는지 */
  adapted: "fix_inserted" | "redo_marked" | "stopped" | "asked";
  fixStepId?: string;
  resolvedAt?: string;
  resolution?: string;
  resolvedBy?: "person" | "agent";
};

/** 고치기 단계: beforeId 단계 바로 앞에 끼운다 */
export type FixStep = GuideStep & { beforeId: string };

/** 달그락이 다듬은 단계의 글. 가이드를 다시 만들어도 같은 단계 id에 남는다 */
export type StepOverride = { title?: string; action?: string; /** 빈 목록이면 줄을 나누지 않고 action 한 장으로 보인다 */ lines?: string[]; doneLook?: string; mistake?: string; kind?: string; tools?: string[]; minutes?: number; waitMinutes?: number; where?: Where; phase?: "bench" | "body" | "try"; needsCode?: boolean };
export type GuideState = { results: Record<string, StepRecord>; /** 단계 안에서 하나씩 끝낸 것(구멍, 자른 선, 한 대): 이름 → 끝낸 때. 빈 글은 사람이 지운 것 */ ticks?: Record<string, string>; /** 되풀이 단계에서 오늘 만들 개수 */ repeats?: Record<string, import("./repeat").RepeatPlan>; /** 자리 이름 대신 번호로 두기로 한 장치 */ placesKept?: Record<string, true>; stuck: StuckReport[]; fixes: FixStep[]; startedAt: string | null; updatedAt: string; overrides?: Record<string, StepOverride>; /** 달그락이 더하고 옮기고 빼고 그대로 두기로 한 단계 */ edits?: StepEdit[] };
export type BuildGuideRecord = { guide: BuildGuide; state: GuideState; /** 한 자리에 쓸 수 있는 시간(분). 사람이 예약한 시간에 맞춘다 */ options?: { sessionMinutes?: number } };

/** 빈 만들기 화면을 보이지 않으려고 서버가 내는 판정 */
export type Readiness =
  | { ok: true }
  | { ok: false; code: "no_design" | "circuit_blocked" | "no_sessions" | "empty_session" | "step_incomplete" | "no_tests" | "no_outcome"; /** 안쪽 이유 (사람에게 보이지 않는다) */ internal: string; /** 달그락(AI)이 다음에 할 일 */ agentNext: string; /** 사람에게 보일 한 줄 */ personLine: string };

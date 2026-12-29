export type SlotKey = "power" | "wireless" | "sensing" | "actuation" | "data_sink" | "form" | "runtime" | "fab";
export type SlotStatus = "empty" | "assumed" | "filled";

export type DesignSlot = {
  key: SlotKey;
  label: string;
  status: SlotStatus;
  valueText: string | null;
  assumption: string | null;
  acknowledged: boolean;
};

export type ProjectTask = {
  id: string;
  kind: "confirm_spec" | "confirm_availability" | "measure" | "run_firmware" | "provide_info";
  title: string;
  plain: string;
  // completed = 결과를 적어서 냈다. checked = 확인만 하고 넘겼다(결과 없음).
  // skipped = 안 하고 넘겼다. 권장했지만 하지 않은 일이라 지우지 않고 남긴다.
  // 나중에 문제가 생겼을 때 "여기는 확인 안 하고 지나갔다"를 되짚을 수 있어야 한다.
  status: "ready" | "completed" | "checked" | "skipped";
  closedAt?: string;
  skipNote?: string;
};

// 권장했지만 사람이 하지 않고 넘어간 일. 문제가 생기면 여기부터 의심한다.
export const skippedTasks = (tasks: ProjectTask[]) => tasks.filter((t) => t.status === "skipped");
export const openTasks = (tasks: ProjectTask[]) => tasks.filter((t) => t.status === "ready");

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  agent?: AgentId;
  channel?: ChatChannel;
  mode?: "work" | "evaluate";
  attachments?: ImageAttachment[];
  shared?: boolean;
  /** 사람이 쓴 말이 아니라 대장이 자동 진행으로 넘긴 지시 */
  auto?: boolean;
  /** 사람이 적은 말이 아니라 화면의 단추가 대신 보낸 말. 대화에는 말풍선이 아니라 한 줄로 보인다. lib/action-line.ts */
  button?: boolean;
  /** 대장이 넘긴 일이 어느 작업 카드의 것인지. 대화를 카드별로 묶어 보여줄 때 쓴다 */
  cardTitle?: string;
  /** 대장이 맡긴 일(뒤에서 도는 턴)이 남긴 말. 그 턴의 id. 대화에는 끝난 것 한 줄만 보이고 나머지는 그 안에 접힌다. lib/jo.ts */
  behind?: string;
  /** 새 명세서를 알리는 말. 대화에 '명세서' 단추가 함께 보인다. lib/sw-brief.ts */
  spec?: true;
  /** 사람이 하위 달그락의 채팅에서 직접 한 말과 그 답. 대장과의 대화에는 보이지 않는다 (lib/crew-say.ts) */
  direct?: true;
  /** 맡긴 일이 끝났을 때 대화에 보이는 한 줄: 무엇이 끝났고 사람이 지금 할 수 있는 것 */
  outcome?: string;
  /** 답이 끝까지 오지 못했다. 여기까지 온 글은 text에 있고, 이것은 까닭이다. lib/turn-save.ts */
  cut?: string;
  /** 연결 앱이 내 컴퓨터에서 코드 작업을 한 턴의 요약(명령 원문은 저장하지 않는다. lib/helper-activity.ts) */
  work?: import("./helper-activity").HelperWork;
  /** 웹 안의 AI가 이 턴에 한 일(도구 이름표와 됐는지만). 답 아래 '한 일 n가지'로 접어 둔다. lib/turn-progress.ts */
  steps?: import("./turn-progress").TurnStep[];
  /** 이 말이 저장한 아이디어 분석의 사본. 대화 안에 그래프 카드로 그린다. lib/analysis-card.ts */
  analysis?: import("./analysis").IdeaAnalysis;
  /** 이 말(턴)이 바꾼 '설계 정리'의 구역. 대화에는 칩 한 줄로, 문서에는 '방금 바뀜'으로 보인다. 도구 층이 붙인다. lib/design-doc.ts */
  changes?: Array<{ section: string; label: string }>;
  /** 조(대장의 조수 까치)가 받아 적은 기록. 대화에는 말풍선이 아니라 조의 한 줄로 접혀 보인다. lib/jo.ts */
  by?: "jo";
};

/** 아는 방식: builtin·socket·qwiic·grove·breadboard·solder. 그 밖의 방식(커넥터, 나사 단자)도 적힌 그대로 둔다 */
export type ConnectionKind = string;
// arduino → .ino, micropython → main.py for Pico, linux → Python for Raspberry Pi (Linux).
/** 아는 방식: arduino·micropython·linux. 그 밖의 방식(ESP-IDF, CircuitPython)도 적힌 그대로 둔다(lib/firmware-kinds.ts) */
export type FirmwarePlatform = string;
export type CircuitComponent = { ref: string; type: string; valueOrModel: string; reason: string; connection?: ConnectionKind; catalogId?: string };
// Rough outer form for the 3D mockup, in mm, origin at the floor centre.
/** 파일로 된 모양: 대장이 만든 조각(set_body_shapes의 id) 또는 올린 외형 파일의 id */
export type MeshRef = { from: "piece" | "upload"; id: string };
export type ShapePart = { name: string; primitive: "box" | "sphere" | "cylinder" | "cone"; size: [number, number, number]; position: [number, number, number]; color?: string; /** 도형의 가운데를 축으로 x·y·z 차례로 돌리는 각도(도) */ rotation?: [number, number, number]; /** 있으면 이 파일이 모양이고, primitive·size는 감싸는 상자다 */ mesh?: MeshRef };
export type CircuitNet = { name: string; kind: "power" | "ground" | "signal"; members: string[] };
export type PinAssignment = { symbol: string; pin: number; /** 아는 쓰임은 lib/firmware-kinds.ts의 PIN_ROLES. 그 밖의 쓰임(i2c_sda, i2s_bck, 터치)도 적힌 그대로 둔다 */ role: string };

export type BuildBlueprint = {
  title: string;
  board: string;
  supplyVoltage: number;
  components: CircuitComponent[];
  nets: CircuitNet[];
  enclosure: { widthMm: number; depthMm: number; heightMm: number; wallMm: number };
  /** 크기를 아직 정하지 않았다. enclosure는 자리만 채운 값이라 크기로 보이지 않는다 */
  sizeUnknown?: true;
  firmware: { platform: FirmwarePlatform; behavior: string; pinAssignments: PinAssignment[]; loopSteps: string[] };
  assumptions: string[];
  humanChecks: string[];
  shape?: ShapePart[];
  /** 코드가 올라가는 장치들(보드가 여럿이거나 같은 장치를 여러 대 만들 때). 없으면 board·firmware 하나가 곧 장치 하나다. lib/units.ts */
  units?: import("./units").DesignUnit[];
  /** 장치 사이 연결(선·USB·무선, 전원과 공통 접지). lib/units.ts */
  links?: import("./units").UnitLink[];
};

export type RuleCheck = { id: string; verdict: "pass" | "fail" | "unknown"; message: string; severity?: "info" | "warning" | "blocked"; affectedRefs?: string[]; evidence?: string;
  /** 고치는 방법 (배선 검사기 결과에만 있다) */ fix?: string; /** 출처를 확인하지 못한 기준에서 나온 결과 (lib/checkers/severity.ts) */ assumption?: boolean };
export type EvaluatorReport = {
  summary: string;
  hw: { verdict: "pass" | "fail" | "unknown"; findings: string[]; requiredMeasurements: string[] };
  sw: { verdict: "pass" | "fail" | "unknown"; findings: string[]; requiredRuns: string[] };
};

export type ProjectArtifact = {
  id: string;
  kind: "firmware" | "cad" | "circuit";
  filename: string;
  mimeType: string;
  content: string;
  createdAt: string;
  /** 어느 장치의 파일인지(장치가 여럿일 때). lib/units.ts */
  unitId?: string;
};

export type BuildResult = {
  status: "ready" | "needs_input";
  blueprint: BuildBlueprint;
  checks: RuleCheck[];
  evaluator: EvaluatorReport;
  artifacts: ProjectArtifact[];
  createdAt: string;
};

export type LocalProject = {
  id: string;
  /** 아이디어 스케치(3D 도형·그림). 설계가 아니라 이야기용 그림이라 설계 받기 전에도 생긴다. lib/concept.ts */
  concepts?: import("./concept").ConceptSketch[];
  /** 되묻지 않기: 사람이 알려 준 것·정한 것·맡긴 것("어림으로", "알아서 정해 주세요"). lib/known.ts */
  known?: import("./known").KnownEntry[];
  /** 쪽지: 작업 중에 나온 딴 이야기(개선 아이디어·디자인 피드백·질문)를 분야 꼬리표와 함께 적어 둔 것. lib/memo.ts */
  memos?: import("./memo").Memo[];
  /** 조와의 채팅: 대장과의 대화와 따로 남는 대화와 "내가 배운 것". lib/jo-chat.ts */
  jo?: import("./jo-chat").JoState;
  // 현황판: 작업 카드(누구 차례인지)와 화면 밖 현실의 상태. board.ts
  board?: import("./board").Board;
  /** 조 장바구니: 가게 장바구니에 담아 본 결과와 사람이 바꾼 상품 (lib/cart-jobs.ts) */
  cart?: import("./cart-jobs").CartBook;
  // 정밀 목업: 하우징 부위와 실측 부품을 실제 치수로 놓고 서버가 겹침·틈을 잰다. mockup.ts
  preciseMockup?: import("./mockup").MockupSpec;
  /** 대장이 직접 만든 몸체 모양. 있으면 도형에서 저절로 만들던 조각을 대신한다. lib/body */
  bodyDesign?: import("./body/types").BodyDesign;
  /** 조각마다 쓸 필라멘트와 예약 시간. 가진 것은 제작 프로필에 있다. lib/filament */
  filaments?: import("./filament/filament").ProjectFilaments;
  /** 외형 기록: 몸체마다 실제 치수와 안 부품 자리. 목업·정밀 목업·출력 정보·조립 가이드가 이것을 읽는다. lib/shape/record.ts */
  shapeRecord?: import("./shape/record").ShapeRecord;
  /** ID 초안과 사람이 마무리할 길 */
  designFinish?: import("./tools/finish-labels").DesignFinish;
  // 제작 후 수정: 승인된 설계에 대한 수정안과 그 영향. revision.ts
  revision?: import("./revision").RevisionState;
  // 제작 후 QA 체크리스트와 문제 기록. qa.ts
  qa?: import("./qa").QaState;
  // 완성과 버전(v1 얼리기, v2 시작). release.ts
  release?: import("./release").ReleaseState;
  /** 로봇의 관절 힘·무게중심 계산 결과(마지막 것). lib/robot-statics.ts */
  robotStatics?: import("./tools/robot-tools").RobotStatics;
  /** 이미 만든 기기를 들여온 프로젝트. 달그락이 적은 것과 사람이 알려 준 때. release.ts */
  existingDevice?: import("./release").ExistingDevice;
  // 회로 검증 사다리의 진행과 사람이 준 값. verify-ladder.ts
  verify?: import("./verify-ladder").VerifyState;
  // 이 펌웨어가 하는 일(에이전트가 남긴 구조 데이터)과 올린 기록. firmware-notes.ts
  firmware?: import("./firmware-notes").FirmwareState;
  /** 코드 작업 공간의 요약과 파일 묶음 열쇠. 파일 내용은 따로 저장한다. lib/code-space */
  codeSpace?: import("./code-space/types").CodeSpaceMeta;
  // 파일마다의 표시(초안·최종·대체됨, 만든 달그락). file-tree.ts
  fileMarks?: import("./file-tree").FileMarks;
  // Invited user who owns the project; absent for the operator's own projects.
  ownerId?: string;
  // Where the conversation happens: the in-app agents or the owner's own Claude.
  origin?: "web" | "connector";
  /** 시작 방법: 기본은 조립 설명서 한 장(묻지 않고 기본값). 사람이 "하나씩 정하며 만들게요"를 고르면 step(대화형 체크리스트) */
  startMode?: "instruction" | "step";
  /** 온보딩에서 가져온 아이디어로 만든 프로젝트의 표시(같은 쪽지로 두 번 만들지 않게) */
  seedStamp?: string;
  // 사람이 끌어놓아 정한 목록 순서. 한 번도 정하지 않았으면 없고, 그때는 최근 작업 순서를
  // 따른다. 한 번 정하면 그 사람의 모든 프로젝트에 0..n-1이 매겨진다.
  order?: number;
  name: string;
  idea: string;
  oneLiner: string;
  stage: "idea" | "spec" | "workshop";
  workflow?: Workflow;
  /** 첫 대화: 어떤 급의 물건인지와 기능 블록. scope.ts */
  scope?: import("./scope").ProjectScope;
  /** 따라 해 보고 싶은 참고 링크(출처·라이선스·원작자 포함). scope.ts */
  references?: import("./scope").ProjectReference[];
  /** 사전 조사: 전문 분야의 자료를 모아 온 것(질문·확인한 사실·출처·확인하지 못한 것·비용). 없으면 조사한 적이 없다. research.ts */
  researchBriefs?: import("./research").ResearchBrief[];
  /** 대장이 보내려던 사전 조사. 사용자 몫의 조사는 사람이 화면에서 '조사하기'를 눌러야 보낸다(건너뛰면 지운다) */
  researchAsk?: { question: string; focus: string[]; why: string; health: boolean; at: string };
  /** 부품 조사 요청과 결과(작업 줄). 대장이 올리고, 조사하는 쪽이 가져가 결과를 돌려준다. part-scout.ts */
  partScouts?: import("./part-scout").PartScout[];
  /** 공개된 원작을 그대로 만들 때: 원작에서 읽어 들여온 것(부품·배선·펌웨어 위치·외형 파일·라이선스)과 사람의 판단 기록. lib/reference-build */
  referenceBuild?: import("./reference-build/types").ReferenceBuild;
  /** 사람이 올린 외형 파일(STL·3MF·STEP)과 AI가 만들어 넘긴 파일(put_project_file)의 요약. 내용은 따로 저장한다. lib/uploads */
  uploads?: import("./uploads/types").ShapeUpload[];
  /** AI가 나눠 보내는 중인 파일(put_project_file). 다 오거나 때가 지나면 지운다. lib/uploads/hand.ts */
  filesPending?: import("./uploads/types").PendingFile[];
  /** 설계 받기 문. 새 프로젝트는 startedAt null로 태어나고 사람이 '설계 받기'를 눌러야 찬다. 이 필드가 없으면 문이 생기기 전 프로젝트라 이미 시작한 것으로 본다. analysis.ts */
  buildStart?: import("./analysis").BuildStart;
  buildPlan?: BuildPlan;
  productForm?: ProductForm;
  assembly?: AssemblyGuide;
  housing?: HousingPlan;
  /** 하우징 정하기: 세 갈래 비교(기성품·손으로 만들기·3D 프린트·주형)와 기성품 후보(사용자가 잰 값). housing-fit.ts */
  housingChoice?: HousingChoice;
  power?: PowerBudget;
  testPlan?: TestPlan;
  safety?: SafetyReview;
  history?: DesignSnapshot[];
  dataContract?: DataContract;
  /** 장치 쌍마다의 데이터 약속(모터 보드 ↔ 리눅스 컴퓨터). between이 꼭 있다. lib/units.ts */
  unitContracts?: DataContract[];
  /** 장치마다의 설정: 같은 장치 여러 대의 개별 값, 리눅스 설정, 기기에서 돌리는 AI. lib/unit-setup.ts */
  unitSetup?: Record<string, import("./unit-setup").UnitSetup>;
  /** 필기 쪽: 기기가 보낸 획을 사람이 쪽 단위로 저장한 것. lib/device/data.ts */
  penPages?: import("./device/data").PenPage[];
  /** SW 명세서(write_dev_spec)가 적은 통신 방식·형식 — 데이터 약속과 대조한다 */
  swInterface?: { transport: string; format: string; description?: string; at: string };
  /** 앱을 어떻게 맡겼는지: 내 요청대로 · 알아서, 사용자가 말한 것 그대로. lib/sw-brief.ts */
  swBrief?: import("./sw-brief").SwBrief;
  /** 만들기 가이드: 자리(하루)·단계·중간 테스트와 사람의 진행 기록. 회로·하우징에서 서버가 만든다. lib/build-guide */
  buildGuide?: import("./build-guide/types").BuildGuideRecord;
  assemblyReports?: AssemblyReport[];
  assemblyDetails?: AssemblyDetail[];
  assemblyRequests?: AssemblyRequest[];
  liveStatus?: LiveStatus;
  /** 웹 안의 AI가 '설계 받기'로 설계를 만들던 턴의 끝 상태. cut이면 비용·시간이 다해 중간에 멈춘 것이고, 화면이 '이어서 설계' 단추를 보인다. lib/web-ai/instruction.ts */
  designRun?: import("./web-ai/instruction").DesignRun;
  activity?: ActivityEntry[];
  workspaceFiles?: Array<{ id: string; agent: AgentId; filename: string; content: string; createdAt: string }>;
  /** 도구가 설계를 바꿨지만 아직 어느 말에도 붙지 않은 '설계 정리'의 바뀐 구역. 다음 달그락의 말에 붙으며 비워진다. lib/design-doc.ts */
  docPending?: Array<{ section: string; label: string }>;
  designRevision: number;
  slots: DesignSlot[];
  tasks: ProjectTask[];
  messages: ChatMessage[];
  build: BuildResult | null;
  lastAgentMode: "mock" | "live";
  createdAt: string;
  updatedAt: string;
};

// hwlead = 하드웨어 달그락(전자회로 hw와 기구설계 me를 조율). hw는 예전부터 전자회로를 뜻한다.
export type AgentId = "chief" | "hwlead" | "hw" | "sw" | "me" | "id";
export type ChatChannel = "main" | AgentId;
export type ImageAttachment = { name: string; dataUrl: string };
// 자주 가는 메이커스페이스. 예약 자체는 공간마다 제각각이라 여기서 걸지 않고,
// 어디에 무엇이 있는지와 예약 페이지 링크를 들고 있는다. 출력 크기를 적어두면
// ME 달그락이 그 장비로 낼 수 있는 크기 안에서 설계한다.
export type MakerSpace = { id: string; name: string; where: string; printers: string; maxPrintMm: [number, number, number] | null; url: string; note: string;
  /** 그 프린터의 노즐 지름·층 높이·출력 오차(±mm, 설계 여유와 다름). 사람에게 물어 채운다. 설계 검사(lib/checkers)가 쓴다 */
  nozzleMm?: number | null; layerHeightMm?: number | null; printToleranceMm?: number | null };

// 이미 가지고 있는 부품. 서랍에 있는 것을 또 사게 하지 않으려고 적어둔다.
// catalogId가 붙으면 부품 카드의 전압·로직레벨·전류를 호환성 검사에 함께 넣는다.
// 붙지 않아도(카드에 없는 부품) 목록에는 남아서 "이건 있으니 빼세요"로 쓰인다.
export type OwnedPart = { id: string; name: string; qty: number; catalogId: string | null; note: string };

export type MakerProfile = {
  // 학습 모드: 켜면 단계마다 "왜 이렇게 하는지"를 더 자세히 풀어 준다
  learningMode?: boolean;
  // 체크리스트의 추가 질문 답(측정 도구, 작업 여건, 사용 환경 등). 키는 checklist.ts의 EXTRA_QUESTIONS
  extras?: Record<string, string | string[]>;
  // 추가 질문 가운데 이 프로젝트에만 해당하는 답(사용 환경, 완성도 기대)
  projectExtras?: Record<string, string | string[]>;
  tools: string[]; toolsConfirmed: boolean; firmwareExperience: "unanswered" | "none" | "guided" | "independent"; coreBehavior: string;
  makerspaces?: MakerSpace[];
  // 가진 부품. 장비(tools)는 고정된 선택지지만 부품은 사람마다 제각각이라 직접 적는다.
  ownedParts?: OwnedPart[];
  /** 가진 필라멘트. 색과 재질은 사람마다 제각각이라 적은 그대로 둔다. lib/filament */
  ownedFilaments?: import("./filament/filament").Filament[];
  // 코딩 경험과 즐겨 쓰는 도구도 사람에게 붙는다. 프로젝트마다 다시 물을 이유가 없다.
  // 영역별로 따로 둔다: 웹은 짜지만 펌웨어는 처음인 사람이 흔하다(firmwareExperience와 별개).
  devProfile?: DevProfile;
  // Extended checklist; optional so older projects keep loading.
  solderingSkill?: "unanswered" | "none" | "tried" | "comfortable";
  // makerspace_have = 다니는 메이커스페이스가 있다, makerspace = 알아보고 싶다(예전의 뭉뚱그린 답도 이쪽으로 읽는다)
  printerAccess?: "unanswered" | "own" | "makerspace_have" | "makerspace" | "service" | "none";
  region?: string;
  budgetKRW?: number | null;
  /** 이 프로젝트는 예산을 정하지 않는다(묻지도, 예산으로 부품을 낮추지도 않는다) */
  budgetOff?: boolean;
  /** 자주 쓰는 구매처. 부품을 찾을 때 먼저 본다 (계정에 붙는다) */
  preferredShops?: string[];
  purpose?: "unanswered" | "personal" | "gift" | "sell" | "lecture";
  targetPriceKRW?: number | null;
  travelRange?: "unanswered" | "walk" | "transit30" | "transit60" | "car";
  timelineWeeks?: number | null;
};

// What the finished product looks like, settled before any circuit: the
// outer form, where the screen/camera/buttons sit and the real parts inside.
// linkedRef ties a visible feature (e.g. the charging port) to the internal
// part that must line up with it; the server checks they actually meet.
export type ProductFeature = { name: string; kind: "screen" | "camera" | "button" | "speaker" | "mic" | "port" | "light" | "other"; facing: "front" | "back" | "top" | "bottom" | "left" | "right"; position: [number, number, number]; size: [number, number]; linkedRef?: string };
export type ProductInternal = {
  ref: string; label: string; size: [number, number, number]; position: [number, number, number];
  /** 부품 카드 ID. 있으면 서버가 카드 치수와 견준다 */
  catalogId?: string;
  /** 위에서 볼 때 시계 반대 방향 회전. 90·270이면 size의 가로·세로가 바뀌어 놓인다 */
  rotation?: 0 | 90 | 180 | 270;
  /** 이 크기를 어디서 얻었나. assumed이거나 비어 있으면(카드도 없으면) 실측이 필요하다 */
  sizeBasis?: "card" | "datasheet" | "measured" | "assumed";
  /** 헤더·소켓으로 서로 꽂히는 부품의 ref. 이 쌍의 겹침은 허용한다 */
  stackedWith?: string[];
};
/** 몸의 느낌. 형태 질문에서 가장 먼저 받고, 하우징 방식 제안의 출발점이 된다 */
export type BodyFeel = "rigid" | "soft" | "fabric" | "ready_made" | "undecided";
/** 서버가 붙이는 '다시 확인 필요'. 사람이 확인하거나, 고쳐서 다시 저장하면 풀린다. housing-fit.ts */
export type RecheckReason = { code: "method_changed" | "wall_changed" | "join_changed" | "size_short" | "shape_missing" | "parts_changed" | "circuit_parts_changed"; message: string };
export type Recheck = { reasons: RecheckReason[]; since: string; /** 무엇이 바뀌어 붙었는지 (도구 이름) */ from: string };
export type ProductForm = {
  /** 몸의 느낌 (딱딱함·말랑함·천·밴드·기성품에 넣기·아직 모름). 예전 프로젝트에는 없다 */
  bodyFeel?: BodyFeel;
  /** 임시(부품만): 하우징을 아직 안 정해서 외형(shape) 없이 안 부품 배치만 저장한 상태. 회로로는 갈 수 있고, 목업 승인·제작 파일·하우징 조립 단계는 막힌다 */
  partsOnly?: boolean;
  /** 하우징 방식이나 회로 부품이 바뀌어 이 형태를 다시 확인해야 하는 이유 */
  recheck?: Recheck;
  summary: string;
  answers: Array<{ question: string; answer: string }>;
  shape: ShapePart[];
  features: ProductFeature[];
  internals: ProductInternal[];
  material: string;
  updatedAt: string;
};

// Step-by-step build on the real board footprint, with trouble cards the
// person checks and reports back from.
export type AssemblyPart = { ref: string; label: string; x: number; y: number; width: number; height: number; color?: string; pins?: Array<{ name: string; x: number; y: number }>; catalogId?: string; rotation?: 0 | 90 | 180 | 270;
  /** 바닥(기판 윗면)에서 띄운 높이 mm. 받침 위에 놓이거나 다른 부품의 헤더 위에 꽂히는 부품 */
  lift?: number };
export type AssemblyWire = { from: string; to: string; color: string; label?: string };
export type TroubleCard = { id: string; symptom: string; check: string; expected: string; ifNot: string };
// 3D 조립 책상에서 연출할 추가 동작 (명세서 2차 v0.1 §3). 없으면 place·wires만으로 연출한다.
// 핀 표기는 REF.PIN. 납땜 위치는 회로 net에 들어 있는 핀이어야 한다.
export type AssemblyOp =
  | { op: "solder"; joints: string[]; side: "top" | "bottom" }
  | { op: "trim"; refs: string[] }
  | { op: "check"; how: string; targets: string[]; expected: string }
  /** 그 밖의 동작 (예: 구부리기, 감기). 3D에서는 다루는 것을 짚고 글로 알려 준다 */
  | { op: "other"; name: string; targets: string[]; note: string };
export type AssemblyStep = { title: string; action: string; place: string[]; wires: AssemblyWire[]; check: string; cards: TroubleCard[]; ops?: AssemblyOp[];
  /** 미리 해 둔 단계 (예: 납땜을 끝내서 가져온 부품). 작업대에서 화면을 따라 하지 않고 바로 완료로 넘길 수 있다 */
  prepared?: boolean;
  /** 처음인 사람을 위한 아주 쉬운 순서. 한 줄에 동작 하나, 작업대에서 체크하며 따라 한다 */
  easy?: string[];
  /** 그대로 두기: 만들기 화면이 이 단계를 한 가닥씩 나누거나 서버의 글로 바꾸지 않는다 */
  keep?: boolean;
  /** 구조화된 동작: 무엇을·어디에·어떤 방법으로·어떤 도구로. 서버가 하우징 계획과 준비물에 대조한다 (assembly-plan.ts) */
  actions?: import("./assembly-plan").AssemblyAction[];
  /** 먼저 끝나 있어야 하는 단계 번호(1부터) */
  requires?: number[];
  /** 어느 장치를 다루는 단계인지: 장치 id, 또는 장치끼리 잇는 단계면 "link". 장치가 여럿일 때 쓴다 */
  unit?: string };
export type AssemblyGuide = {
  stage: string;
  /** 놓는 바닥. kind는 자유롭게 적는다(breadboard·perfboard는 구멍을 그린다). 기판이 없는 조립이면 서버가 "desk"(책상 위)로 채운다 */
  base: { name: string; kind: string; width: number; height: number };
  parts: AssemblyPart[];
  steps: AssemblyStep[];
  updatedAt: string;
};
export type AssemblyReport = { step: number; cardId: string | null; text: string; createdAt: string; judgement?: "normal" | "abnormal" | "unknown" };

// Finer steps for one assembly step, generated on request and checked so
// they never add parts, pins, connections or invented measurements.
export type AssemblySubstep = { id: string; order: number; action: string; materials: string[]; tools: string[]; quantity: number | null; repeatCount: number; targetRefs: string[]; targetPins: string[]; caution: string; doneWhen: string; checkMethod: string };
export type AssemblyDetail = { step: number; level: "normal" | "beginner" | "micro"; basis: string; substeps: AssemblySubstep[]; /** 저장은 했지만 사람에게 알려 줄 것 (계산과 다른 선 길이 등) */ notes?: string[]; createdAt: string };
export type AssemblyRequest = { step: number; level: "beginner" | "micro"; requestedAt: string; doneAt: string | null };

// What Claude is doing right now, shown live on the dashboard.
export type LiveStatus = { title: string; plan: Array<{ label: string; status: "done" | "doing" | "todo" }>; thinking: string; updatedAt: string };
export type ActivityEntry = { id: string; at: string; source: "tool" | "claude" | "person"; title: string; detail?: string };

// The chief's whole-project design: board, connection method, modules and the
// staged path (including practice) before any circuit is drawn.
export type BuildPlan = {
  track: "software" | "hardware" | "both";
  summary: string;
  board: { /** 아는 계열은 lib/workbench.ts의 BOARD. 그 밖의 보드도 적힌 그대로 */ choice: string; model: string; why: string; alternatives: string; catalogId?: string };
  connection: { method: string; why: string; /** 만들기에서 '바로 납땜'을 고르기 전의 값(되돌릴 때 쓴다) */ before?: { method: string; why: string } };
  // Board selection STEP 1 and STEP 3 (see the guide): inputs/outputs and the pre-purchase checks.
  io?: { inputs: string[]; outputs: string[]; wireless: string };
  preBuyChecks?: Array<{ item: string; status: "confirmed" | "unknown"; source: string }>;
  modules: Array<{ function: string; part: string; why: string; connection: string; whereToBuy: string; searchKeyword: string; estPriceKRW: number | null; difficulty: string; grade?: import("./scope").PriceBand;
    /** 같은 부품을 몇 개 쓰는지(기본 1). estPriceKRW는 한 개 값이고 합계는 서버가 곱한다 */
    qty?: number }>;
  /** 한 프로젝트가 여러 덩어리로 이루어질 때(같은 센서 노드 6개 + 받는 쪽, 리눅스 컴퓨터 + 모터 보드): 덩어리마다 몇 개인지, 무슨 일을 하는지, 서로 무엇으로 이어지는지(선·무선) */
  units?: Array<{ name: string; count: number; role: string; link: string }>;
  structure: Array<{ name: string; role: string; connectsTo: string }>;
  stages: Array<{ title: string; goal: string; learn: string; practice: string; doneWhen: string; parts: string[] }>;
  prerequisites: Array<{ skill: string; why: string; practice: string; timeEstimate: string }>;
  // totalKRW counts parts plus the one-time setup items.
  cost: { totalKRW: number; partsKRW?: number; setupKRW?: number; budgetKRW: number | null; verdict: "within" | "tight" | "over" | "unknown"; options: string[]; marginNote: string;
    /** 항목별 최소 비용 영수증: 무엇 · 얼마 · 왜 뺄 수 없는지(또는 무엇으로 바꾸면 얼마가 줄고 무엇을 잃는지) */
    receipt?: import("./scope").ReceiptLine[];
    /** 이 설계가 고른 부품 가격대 */
    priceBand?: import("./scope").PriceBand;
    /** 이미 가진 부품의 금액과 줄, 살 것의 금액(= totalKRW − ownedKRW). 예산 판정(verdict)은 toBuyKRW 기준. plan-cost.ts */
    ownedKRW?: number;
    toBuyKRW?: number;
    owned?: import("./plan-cost").OwnedLine[];
    /** 서버가 넣은 값끼리 대조한 결과 (scope.ts checkReceipt) */
    receiptCheck?: string[] };
  setupItems?: Array<{ item: string; why: string; estPriceKRW: number | null }>;
  timeline?: { stages: Array<{ title: string; weeks: number }>; reason: string; totalWeeks: number; targetWeeks: number | null; feasibility: "likely" | "stretch" | "unlikely" | "unknown" };
  fabrication: { needs3DPrint: boolean; plan: string };
  risks: string[];
  updatedAt: string;
};
export type PartSource = { url: string; title: string; price: string | null; checkedAt: string; note: string; /** 장바구니에 담을 때 고를 옵션 값(페이지의 옵션 칸 순서대로) */ options?: string[]; /** 이 상품 하나에 든 개수(10개입이면 10). 없으면 1 */ packQty?: number; /** 살 곳이 아니라 자료(데이터시트·설명서)다. 장바구니에 쓰지 않는다 */ doc?: boolean };
export type DevProfile = {
  codingExperience: "unanswered" | "none" | "guided" | "independent";
  tool: "undecided" | "claude_code" | "codex";
  /** 코드를 만들 때 쓰는 도구 전부(여러 개). 없으면 예전 기록이라 tool 하나로 읽는다. lib/dev-handoff의 devToolsOf */
  tools?: string[];
  os: "unanswered" | "mac" | "windows" | "linux";
  installed: string[];
  confirmed: boolean;
};
export type Workflow = {
  phase: "brainstorm" | "circuit" | "mockup" | "handoff" | "workshop";
  profile: MakerProfile;
  activeAgents: AgentId[];
  circuitApprovedAt: string | null;
  mockupApprovedAt: string | null;
  sharedUpdates: Array<{ id: string; agent: AgentId; text: string; createdAt: string }>;
  purchases: Record<string, "needed" | "ordered" | "received" | "problem">;
  evidence: Array<{ taskId: string; text: string; createdAt: string }>;
  // Where Claude found each part (web search or a link the person gave).
  partSources?: Record<string, PartSource[]>;
  // How the person will build the software part; shapes the SW guidance.
  devProfile?: DevProfile;
};

export type AgentPlan = {
  projectName: string;
  oneLiner: string;
  reply: string;
  slotUpdates: Array<{
    key: SlotKey;
    status: SlotStatus;
    valueText: string | null;
    assumption: string | null;
    acknowledged: boolean;
  }>;
  tasks: Array<{
    kind: ProjectTask["kind"];
    title: string;
    plain: string;
  }>;
};

// 하우징을 부위별로 무엇으로 어떻게 만드는지 (명세서 2차 v0.1 §6).
// shapeRefs는 ProductForm.shape의 인덱스. feasible·outputs 상태·합계는 서버가 다시 계산한다.
// print_flex·soft_cast·plastic_form은 말랑하거나 휘는 하우징(몸에 차는 것 등)을 위한 방식이다. 딱딱한 프린트의 규칙을 느슨하게 하지 않고 따로 둔다
export type KnownFab = "print_fdm" | "print_resin" | "print_flex" | "resin_cast" | "soft_cast" | "pp_sheet" | "plastic_form" | "laser_cut" | "foam_board" | "fabric_sew" | "off_the_shelf" | "none";
/** 아는 방식(만드는 기능과 검사가 있다)이거나, 적힌 그대로의 방식(CNC, 금속 판 …). 모르는 방식은 검사하지 않고 그렇게 알린다 */
export type FabMethod = KnownFab | (string & {});
export type KnownJoin = "screw" | "heat_insert" | "snap" | "magnet" | "tape" | "glue" | "slot" | "sew" | "velcro";
export type JoinMethod = KnownJoin | (string & {});
// upload = 사람이 올린 외형 파일(lib/uploads). 연결된 부위는 달그락이 만든 STL 대신 그 파일이 제작 파일이다
export type HousingOutputKind = "stl" | "scad" | "dxf_unfold" | "pdf_unfold" | "svg_cut" | "pattern_pdf" | "mold_plan" | "mold_stl" | "shell_stl" | "buy_link" | "upload";
export type HousingRegion = {
  id: string;
  name: string;
  role: string;
  shapeRefs: number[];
  /** 이 부위의 모양인 파일. 없으면 가리키는 도형의 mesh를 본다 */
  mesh?: MeshRef;
  method: FabMethod;
  why: string;
  material: { name: string; thicknessMm: number | null; color?: string; finish?: string };
  join: Array<{ to: string; method: JoinMethod; detail: string }>;
  toleranceMm: number | null;
  access?: { purpose: "battery" | "charging" | "button" | "debug" | "none" | (string & {}); how: string };
  outputs: Array<{ kind: HousingOutputKind; status: "ready" | "todo" | "unknown"; note: string; url?: string; /** kind가 upload일 때 올린 파일의 id */ uploadId?: string }>;
  process: string[];
  costKRW: number | null;
  timeHours: number | null;
  feasible: "yes" | "needs_service" | "no" | "unknown";
  /** 기성 케이스: 포트·버튼 구멍이 이미 뚫려 있어 가공할 것이 없다(그 보드 전용 케이스). 없으면 글과 조립 동작에서 읽는다(housing-fit.ts cutWork) */
  holesReady?: boolean;
  /** 이 부위를 씌울 때의 아주 쉬운 순서 (작업대에서 체크하며 따라 한다) */
  easy?: string[];
  /** 미리 끼워 둔 부위: 작업대의 씌우기 단계에서 뺀다 */
  prepared?: boolean;  /** 전개도(pp_sheet·plastic_form)를 어떤 모양으로 펼지. style: box 각진 상자 · rounded_box 모서리가 둥근 상자(cornerRadiusMm 필요) · wrap 둥글게 감는 통 · band 바닥·뚜껑 없는 띠. lid: 뚜껑이 붙어 있는지·따로인지·없는지. 없으면 도형에서 고른다 */
  unfold?: { style?: "box" | "rounded_box" | "wrap" | "band"; lid?: "attached" | "separate" | "none"; cornerRadiusMm?: number | null };
  /** 주형(resin_cast·soft_cast)의 틀을 만들 때 쓰는 값. draftDeg: 속심이 빠지게 주는 빼기 기울기(도). 달그락에는 기울기 규칙 값이 없어서, 없으면 사람에게 묻는다. marginMm: 틀 벽 여유(없으면 주형 계획과 같은 10mm) */
  mold?: { draftDeg?: number | null; marginMm?: number | null };
  /** 프린트 부위를 속이 빈 두 쪽 껍데기로 낼 때 가르는 면. axis: 그 축에 수직인 면으로 가른다. atMm: 그 축의 좌표(없으면 가운데) */
  split?: { axis: "x" | "y" | "z"; atMm?: number | null };
};
export type HousingPlan = {
  summary: string;
  regions: HousingRegion[];
  environment: { indoorOutdoor: "indoor" | "outdoor" | "both"; water: "none" | "splash" | "rain" | "submerge"; heatSources: string[]; skinContact: boolean; childUse: boolean };
  assemblyOrder: string[];
  /** 이 하우징을 뽑을 프린터 (사람에게 물어 채움). 메이커스페이스 값보다 먼저 쓴다. printToleranceMm는 프린터 오차(±), 부위의 toleranceMm는 설계 여유 */
  printer?: { name?: string; nozzleMm?: number | null; layerHeightMm?: number | null; bedMm?: [number, number, number] | null; printToleranceMm?: number | null };
  totals: { costKRW: number | null; timeHours: number | null; partial: boolean };
  risks: string[];
  /** 형태 확정 뒤에 부품이 바뀌어 이 계획을 다시 확인해야 하는 이유 */
  recheck?: Recheck;
  updatedAt: string;
};
// 하우징 정하기 (세 갈래 비교와 기성품 후보). access·missingTools·order는 서버가 사용자의 도구·프린터 접근성으로 다시 계산한다.
export type KnownHousingPath = "ready_made" | "hand_made" | "print_cast";
export type HousingPath = KnownHousingPath | (string & {});
export type HousingOption = { path: HousingPath; /** 화면에 보일 갈래 이름. 없으면 path에서 */ label?: string; what: string; costKRW: number | null; timeHours: number | null; tools: string[]; tradeoff: string; access: "ready" | "needs_tool" | "needs_service" | "unknown"; missingTools: string[] };
/** 기성품 후보. 상품명·가격·치수를 지어내지 않는다: measuredInnerMm은 사용자가 잰 값(measured)이나 사용자가 준 판매 페이지에 적힌 값(listing)만 */
export type ReadyMadeCandidate = { id: string; kind: string; where: string; url?: string; priceKRW: number | null; measuredInnerMm: [number, number, number] | null; basis: "measured" | "listing" | null; note: string; at: string };
export type HousingChoice = { options: HousingOption[]; order: HousingPath[]; recommended: HousingPath | null; why: string; chosen: HousingPath | null; candidates: ReadyMadeCandidate[]; updatedAt: string };

// 전원·배터리 수명 (명세서 2차 v0.1 §7). result는 서버가 다시 계산한다.
export type PowerLoad = { ref: string; currentMa: number; basis: "card_typical" | "card_max" | "datasheet" | "measured" | "assumed" };
export type PowerBudget = {
  source: { /** usb·battery·adapter. 다른 전원(태양광 등)은 적힌 이름 그대로 */ kind: string; part?: string; capacityMah?: number | null; voltage: number;
    /** 전원이 줄 수 있는 최대 전류 mA (충전기·어댑터 표기, 전지 방전 한계). 설계 검사의 전원 전류 합계에 쓴다 */ maxCurrentMa?: number | null;
    /** 전지를 몇 셀 직렬로 이었는지 (2셀 7.4V 팩이면 2). 2 이상이면 서버가 전용 충전기 안전 항목을 붙인다 */ cells?: number };
  /** 전원이 여러 갈래일 때(모터용 7.4V + 컴퓨터용 5V): 갈래마다 전압, 어디서 만드는지, 그 갈래에 물린 부품. 있으면 전지 쪽 전류를 갈래 전압으로 환산해 계산한다 */
  rails?: Array<{ name: string; voltage: number; from: string; refs: string[];
    /** 이 갈래의 전압을 만드는 레귤레이터·강압 모듈·보드의 회로 부품 ref. 있으면 그 부품 카드의 최대 전류와 이 갈래 전류 합을 견준다 */ fromRef?: string }>;
  modes: Array<{ name: string; dutyPct: number; loads: PowerLoad[] }>;
  regulatorEfficiency: number;
  derating: number;
  result: { avgCurrentMa: number; peakCurrentMa: number; hours: number | null; estimated: boolean; railWarnings: string[];
    /** 갈래마다: 가장 많이 쓸 때의 전류 합과 그 갈래를 만드는 부품의 한도. 한도를 카드에서 찾지 못하면 unchecked(확인하지 못함, 통과 아님). 예전 기록에는 없다 */
    rails?: PowerRailCheck[] };
  updatedAt: string;
};
export type PowerRailCheck = { name: string; voltage: number; peakMa: number; limitMa: number | null; limitFrom: string | null; verdict: "ok" | "over" | "unchecked"; text: string };

// 펌웨어 업로드·동작 테스트 계획 (§8). 결과를 보내도 자동으로 pass가 되지 않는다.
export type TestCase = {
  id: string; stage: number; title: string; setup: string; do: string;
  expect: { serial?: string[]; observe?: string; measure?: { what: string; min: number; max: number; unit: string } };
  result?: { status: "pass" | "fail" | "unknown"; evidence: string; at: string; by: "person" | "claude" };
  /** 어느 장치의 테스트인지: 장치 id, 또는 장치끼리 이은 뒤의 테스트면 "link" */
  unit?: string;
};
export type TestPlan = { board: string; cases: TestCase[]; updatedAt: string };

// 안전 검토 (§11). 조건에 맞는 필수 항목은 서버가 넣고 글도 서버의 것이 남는다(AI의 글은 note).
// 필수 항목과 risk 항목은 사람이 '확인했어요'를 눌러야 대장간에 들어간다. ackAt은 사람의 동작만 적는다.
export type SafetyItem = { id: string; topic: string; text: string; status: "ok" | "risk" | "unknown"; required: boolean; ackAt?: string; /** 필수 항목에 AI가 덧붙인 메모 */ note?: string };
export type SafetyReview = { items: SafetyItem[]; updatedAt: string };

// 설계 기록 (§10). set_* 도구가 덮어쓰기 전 값을 남긴다.
export type DesignSnapshot = { id: string; at: string; tool: string; summary: string; field: "scope" | "productForm" | "buildPlan" | "build" | "assembly" | "housing" | "power" | "testPlan" | "safety" | "dataContract"; snapshot: string };

// 펌웨어와 SW가 주고받는 데이터 약속 (2차 v0.2 추가). 한 줄 = 메시지 하나.
// kv: "state=1;temp=23.5"  csv: "S,1,23.5" (prefix 다음 값 순서대로)  json: {"t":"state","on":1}
// struct: 정해진 크기의 바이트 묶음(ESP-NOW 등). 그 밖의 통신 방식·형식·값 종류도 글로 적어 둔다. 아는 이름은 lib/contract-kinds.ts
export type ContractField = { name: string; type: string; unit?: string; min?: number; max?: number; values?: string[] };
export type ContractMessage = { id: string; direction: "device_to_app" | "app_to_device"; /** 줄이 시작하는 글자. 줄 형식이 아니면 빈 글 */ prefix: string; description: string; every?: string; /** 오가는 자리: 블루투스 특성 번호, MQTT 주제, 주소 */ channel?: string; fields: ContractField[]; /** 없으면 빈 글 */ example: string };
export type ContractRun = { id: string; at: string; source: "device_log" | "app_sample" | "claude"; total: number; ok: number; problems: string[]; by: "person" | "claude" };
export type DataContract = {
  transport: string;
  format: string;
  /** 표로 적히지 않는 약속(짝짓기, 다시 보내기, 순서, 프레임 모양)을 글로 */
  description?: string;
  baud: number | null;
  messages: ContractMessage[];
  runs: ContractRun[];
  updatedAt: string;
  /** 장치 쌍의 약속일 때: 두 장치의 id. device_to_app은 between[0] → between[1] 방향이다 */
  between?: [string, string];
};

// 그림으로 외형 만들기: 그림 한 장을 사용자 컴퓨터의 연결 앱이 TripoSG로 3D 외형으로 바꾼다.
// 달그락 서버는 그림을 저장하지 않고 연결 앱으로 지나가게만 한다. 약속은 docs/SHAPE3D.md.
// 이 파일은 화면(브라우저)도 읽으므로 node 모듈과 zod를 쓰지 않는다. 받는 모양 검사는 lib/shape3d-schema.ts.

/** 연결 앱이 인사(hello)에 실어 알리는 상태 */
export const SHAPE3D_STATES = ["ready", "not_installed", "low_vram", "no_gpu", "unknown"] as const;
export type Shape3dState = (typeof SHAPE3D_STATES)[number];
export type Shape3dGpu = { name: string; vramMb: number | null };
export type Shape3dStatus = { state: Shape3dState; gpu?: Shape3dGpu; reason?: string };

/** 연결 앱이 일을 하면서 올리는 사건의 단계 */
export const SHAPE3D_STEPS = ["started", "downloading_weights", "generating", "converting", "uploading", "done", "failed"] as const;
export type Shape3dStep = (typeof SHAPE3D_STEPS)[number];
export const SHAPE3D_FAIL_CODES = ["low_vram", "no_gpu", "not_installed", "out_of_memory", "timeout", "tool_error", "cancelled"] as const;
export type Shape3dFailCode = (typeof SHAPE3D_FAIL_CODES)[number];
export type Shape3dEvent = { type: "shape3d"; state: Shape3dStep; note?: string; uploadId?: string; code?: string };

export const SHAPE3D_STEP_LABEL: Record<Shape3dStep, string> = {
  started: "연결 앱이 일을 받았어요",
  downloading_weights: "모델 파일을 내려받고 있어요 (처음 한 번, 수 GB)",
  generating: "그림에서 3D 모양을 만들고 있어요",
  converting: "STL 파일로 바꾸고 있어요",
  uploading: "달그락에 올리고 있어요",
  done: "다 됐어요",
  failed: "만들지 못했어요"
};
/** 화면에 차례로 보여 주는 단계 (끝과 실패는 따로 그린다) */
export const SHAPE3D_PROGRESS: Shape3dStep[] = ["started", "downloading_weights", "generating", "converting", "uploading"];

export const SHAPE3D_FAIL_TEXT: Record<Shape3dFailCode, string> = {
  low_vram: "그래픽카드 메모리가 8GB보다 작아서 만들지 못했어요.",
  no_gpu: "NVIDIA 그래픽카드를 찾지 못해서 만들지 못했어요.",
  not_installed: "연결 앱에 TripoSG가 설치돼 있지 않아요. 연결 앱 창에서 설치한 뒤 다시 해 주세요.",
  out_of_memory: "만드는 도중에 그래픽카드 메모리가 모자라 멈췄어요.",
  timeout: "시간이 너무 오래 걸려 멈췄어요.",
  tool_error: "TripoSG가 오류를 내고 멈췄어요.",
  cancelled: "연결 앱 창에서 취소했어요."
};
/** 이 실패는 사양이 모자란 것이라 '개발자에게 건의하기'로 이어진다 */
export const SHAPE3D_SUGGEST_CODES: readonly string[] = ["low_vram", "no_gpu", "out_of_memory"];

/** 원문으로 확인한 요구 사양 (TripoSG README, 2026-12-07): CUDA GPU, VRAM 8GB 이상 */
export const SHAPE3D_NEED = { vramMb: 8000, text: "NVIDIA 그래픽카드(CUDA), 그래픽카드 메모리 8GB 이상" } as const;
export const SHAPE3D_TOOL = "TripoSG";
export const SHAPE3D_CODE_LICENSE = "MIT (코드)";
/** 확인하지 못한 라이선스. 지어내지 않고 그대로 알린다 */
export const SHAPE3D_UNCONFIRMED = "모델 가중치(Hugging Face의 VAST-AI/TripoSG)와 배경 지우기 모델(briaai/RMBG-1.4)의 라이선스는 달그락이 확인하지 못했어요. 비상업 조건이 있을 수 있으니, 공유하거나 팔기 전에 원문에서 직접 확인해 주세요.";
/** 건의의 주제 이름 (lib/suggestions). 같은 주제의 건의 수를 운영자가 센다 */
export const SHAPE3D_TOPIC = "shape3d_gpu";

export const SHAPE3D_IMAGE = {
  /** 그림 파일의 상한. 연결 앱과 약속한 값 */
  maxBytes: 4_000_000,
  mimes: ["image/png", "image/jpeg"] as const,
  /** 요청 본문(base64 JSON)의 상한: 4MB의 base64(약 5.34MB)에 나머지 항목의 여유 */
  maxBodyChars: 5_600_000
};
export type Shape3dMime = (typeof SHAPE3D_IMAGE.mimes)[number];

/** 연결 앱에 알리는 면 수. 연결 앱의 기본값과 같다(최대 15만 = 이진 STL 7.5MB, 올릴 수 있는 8MB 안) */
export const SHAPE3D_DEFAULT_FACES = 100_000;
/** 연결 앱에서 설치·확인하는 명령 (연결 앱 README). 설치의 허락은 그 터미널에서 한다 */
export const SHAPE3D_INSTALL_COMMAND = "npx github:1dyne/dalgrak-helper shape3d install";
export const SHAPE3D_STATUS_COMMAND = "npx github:1dyne/dalgrak-helper shape3d status";

/** 그림에서 만든 외형의 출처. 올린 파일(ShapeUpload.origin)에 남는다 */
export type GeneratedOrigin = { kind: "generated"; tool: string; license: string; image: string };

export const gpuText = (gpu: Shape3dGpu | undefined | null) => gpu ? `${gpu.name} · 메모리 ${gpu.vramMb == null ? "확인하지 못함" : `${(gpu.vramMb / 1024).toFixed(1)}GB (${gpu.vramMb.toLocaleString("ko-KR")}MB)`}` : "확인하지 못함";

/** 내려받는 문서와 '원작과 출처'에 들어가는 출처 표시 한 덩어리 */
export function generatedCredit(fileName: string, origin: GeneratedOrigin): string {
  return [
    `외형 파일 ${fileName}은 그림 '${origin.image}'에서 ${origin.tool}로 만들었어요.`,
    `- 만든 도구: ${origin.tool} · 라이선스: ${origin.license}`,
    "- 만든 곳: 사용자 컴퓨터의 달그락 연결 앱. 달그락 서버는 원본 그림을 저장하지 않았어요.",
    `- ${SHAPE3D_UNCONFIRMED}`,
    "- 원본 그림의 저작권과 그 그림으로 만든 모양을 써도 되는지는 달그락이 판단하지 않아요. 직접 그린 그림이 아니면 그림 주인의 조건을 확인해 주세요."
  ].join("\n");
}

export type Shape3dAdvice = {
  /** start 시작할 수 있음 · install 연결 앱에서 설치하면 됨 · suggest 내 컴퓨터로는 안 됨(건의로 이어짐) */
  kind: "start" | "install" | "suggest";
  title: string;
  /** 왜 그런지, 쉬운 말로 */
  why: string;
  /** 필요한 것 */
  need: string;
  /** 내 것 (그래픽카드 이름과 메모리) */
  mine: string;
  /** 지금 할 수 있는 다른 길 */
  alternatives: string[];
  /** 건의로 이어지는 상태지만 그래도 시작해 볼 수 있다 (연결 앱이 그래픽카드를 확인하지 못한 unknown) */
  tryAnyway?: boolean;
};

export const SHAPE3D_ALTERNATIVES = [
  "직접 만들었거나 받아 둔 STL·3MF를 아래 '파일 고르기'로 올려요.",
  "달그락의 기본 도형(상자·원기둥·공·원뿔) 몸통으로 만들어요. 속 빈 두 쪽 껍데기까지 달그락이 내줘요. 대화창에 \"기본 도형으로 몸통을 만들어 줘\"라고 말해 주세요."
];

/** 연결 앱의 상태를 사람에게 보일 말로 바꾼다. online이 false면 연결 앱이 꺼져 있다 */
export function shape3dAdvice(online: boolean, status: Shape3dStatus | null | undefined): Shape3dAdvice {
  const need = SHAPE3D_NEED.text;
  const base = { need, alternatives: SHAPE3D_ALTERNATIVES };
  if (!online) return { ...base, kind: "suggest", title: "연결 앱이 꺼져 있어요", mine: "확인하지 못함 (연결 앱이 꺼져 있어요)", why: "그림을 3D로 바꾸는 일은 내 컴퓨터의 달그락 연결 앱이 내 그래픽카드로 해요. 연결 앱을 켜면 내 컴퓨터로 할 수 있는지 알려 드려요. 그래픽카드가 없는 컴퓨터라면 개발자에게 건의할 수 있어요." };
  if (!status) return { ...base, kind: "suggest", title: "연결 앱이 그래픽카드를 알려 주지 않았어요", mine: "확인하지 못함", why: "지금 켜져 있는 연결 앱은 이 기능을 모르는 예전 버전일 수 있어요. 연결 앱을 새 버전으로 다시 켜 주세요. 그래도 안 되면 개발자에게 건의할 수 있어요." };
  const mine = gpuText(status.gpu);
  switch (status.state) {
    case "ready": return { ...base, kind: "start", title: "내 컴퓨터로 만들 수 있어요", mine, why: "연결 앱에 TripoSG가 설치돼 있고 그래픽카드 메모리가 충분해요." };
    case "not_installed": return { ...base, kind: "install", title: "내 컴퓨터에 TripoSG를 설치하면 돼요", mine, why: "그래픽카드는 충분한데 TripoSG가 아직 설치되지 않았어요. 설치는 내 컴퓨터의 터미널에서 해요." };
    case "low_vram": return { ...base, kind: "suggest", title: "그래픽카드 메모리가 모자라요", mine, why: "TripoSG는 그래픽카드 메모리가 8GB 이상이어야 돌아가요. 내 그래픽카드는 그보다 작아요." };
    case "no_gpu": return { ...base, kind: "suggest", title: "NVIDIA 그래픽카드가 없어요", mine, why: "TripoSG는 NVIDIA 그래픽카드(CUDA)에서만 돌아가요. 맥이나 내장 그래픽만 있는 컴퓨터에서는 돌릴 수 없어요." };
    default: return { ...base, kind: "suggest", tryAnyway: true, title: "내 컴퓨터로 되는지 확인하지 못했어요", mine, why: `연결 앱이 그래픽카드를 확인하지 못했어요.${status.reason ? ` (${status.reason})` : ""} TripoSG가 설치돼 있다면 그래도 해 볼 수 있어요. 안 되면 왜 안 됐는지 알려 드려요.` };
  }
}

/** AI가 읽는 요약 (get_project의 shape3d). AI는 시작하지 못하고 이것만 읽는다 */
export function shape3dBrief(online: boolean, status: Shape3dStatus | null | undefined) {
  const a = shape3dAdvice(online, status);
  return {
    helperOnline: online, state: online ? status?.state ?? null : null, gpu: status?.gpu ?? null,
    canStart: a.kind === "start",
    say: a.kind === "start" ? "사람이 작업대의 '외형 파일'에서 '그림으로 외형 만들기' 단추를 누르면 시작돼요. AI는 시작하지 못해요."
      : a.kind === "install" ? `사람이 자기 컴퓨터의 터미널에서 \`${SHAPE3D_INSTALL_COMMAND}\`로 TripoSG를 설치한 뒤 '그림으로 외형 만들기' 단추를 누르면 돼요. 무엇을 받는지는 그 터미널이 보여 주고 사람이 허락해요.`
      : `${a.title}. ${a.why} 사람에게 작업대의 '외형 파일'에 있는 '개발자에게 건의하기'를 안내하고, 지금은 직접 만든 STL을 올리거나 기본 도형 몸통으로 가는 길을 권하세요.`
  };
}

/** 파일의 첫 바이트로 PNG·JPEG인지 본다. 이름과 mime만 믿지 않는다 */
export function sniffImage(bytes: Uint8Array): Shape3dMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

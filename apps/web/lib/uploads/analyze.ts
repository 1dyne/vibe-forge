import { analyzeMesh, checkMesh, parseStl, weld, type IndexedMesh, type ProcessSpec } from "@dalgeurak/print-check";
import { parse3mf } from "./threemf";
import { UploadError, type ShapeUpload, type UploadFinding, type UploadFormat, type UploadMeasure } from "./types";

// 올린 외형 파일을 읽어 잰다(서버 전용). 메시 검사는 packages/print-check의 것을 그대로 쓴다(고치지 않는다).
// 형식마다 하는 일은 types.ts의 FORMAT_SUPPORT에 적혀 있고, 화면과 지침이 같은 글을 쓴다.

export const UPLOAD_LIMITS = {
  /** 파일 하나의 크기. 요청 본문 상한(10MB)보다 작게 둔다 */
  fileBytes: () => Number(process.env.LIMIT_UPLOAD_FILE_BYTES ?? 8_000_000),
  /** 달그락(AI)이 올리는 파일 하나의 크기. 이보다 작고 fileBytes보다 큰 메시는 보관만 하고 검사하지 않는다 */
  handFileBytes: () => Number(process.env.LIMIT_HAND_FILE_BYTES ?? 20_000_000),
  /** 프로젝트 하나에 올릴 수 있는 개수 (사람과 AI가 올린 것을 합쳐서) */
  perProject: () => Number(process.env.LIMIT_UPLOADS_PER_PROJECT ?? 24),
  /** 프로젝트 하나의 합계 크기 */
  projectBytes: () => Number(process.env.LIMIT_UPLOAD_PROJECT_BYTES ?? 60_000_000),
  /** 삼각형 수. 넘으면 읽지 않는다(서버가 오래 멈추지 않게) */
  triangles: () => Number(process.env.LIMIT_UPLOAD_TRIANGLES ?? 400_000)
};

/** 파일 이름에서 경로와 제어 문자를 뺀다 */
export function cleanName(raw: string): string {
  const base = raw.replace(/\\/g, "/").split("/").pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim().slice(0, 120);
}

export function formatOf(name: string): UploadFormat | null {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "stl" ? "stl" : ext === "3mf" ? "3mf" : ext === "step" || ext === "stp" ? "step" : null;
}

export type Analysis = Pick<ShapeUpload, "format" | "measure" | "findings" | "skipped" | "note"> & { mesh: IndexedMesh | null };

function measureOf(mesh: IndexedMesh, encoding?: "binary" | "ascii"): UploadMeasure {
  const s = analyzeMesh(mesh);
  const size = [0, 1, 2].map((k) => s.bbox.max[k] - s.bbox.min[k]) as [number, number, number];
  const watertight = s.openEdges === 0 && s.nonManifoldEdges === 0;
  return {
    triangles: s.triangles, sizeMm: size, bboxMin: s.bbox.min, bboxMax: s.bbox.max,
    // 닫힌 면이고 면의 방향이 한결같을 때만 부피를 믿는다
    volumeMm3: watertight && s.inconsistentEdges === 0 ? Math.abs(s.signedVolume) : null,
    watertight, openEdges: s.openEdges, nonManifoldEdges: s.nonManifoldEdges, shells: s.shells.length,
    ...(encoding ? { encoding } : {})
  };
}

/**
 * 파일을 형식에 맞게 읽고 잰다. 형식이 틀렸거나 깨졌으면 UploadError(사람에게 그대로 보일 말).
 * process: 이 프로젝트의 프린터 값(있으면 출력 크기·오버행 검사에 쓴다). 없으면 그 검사는 건너뛰고 건너뛴 이유를 남긴다.
 */
export function analyzeUpload(name: string, bytes: Uint8Array, process: Partial<ProcessSpec> = {}): Analysis {
  const format = formatOf(name);
  if (!format) throw new UploadError("STL, 3MF, STEP(.step·.stp) 파일만 올릴 수 있어요. 다른 형식은 CAD나 슬라이서에서 STL로 내보내 올려 주세요.", 415);
  if (!bytes.length) throw new UploadError("빈 파일이에요.");
  const limit = UPLOAD_LIMITS.triangles();
  const tooMany = `삼각형이 ${limit.toLocaleString("ko-KR")}개를 넘어요. 슬라이서나 CAD에서 줄여서(단순화) 다시 올려 주세요.`;

  if (format === "step") {
    const head = new TextDecoder().decode(bytes.subarray(0, 64));
    if (!/^\s*ISO-10303-21\s*;/.test(head)) throw new UploadError("STEP 파일로 읽히지 않아요. STEP 파일은 'ISO-10303-21;'로 시작해요. CAD에서 다시 내보내 주세요.");
    return { format, measure: null, findings: [], skipped: ["치수", "부피", "닫힌 면", "출력 크기"], mesh: null,
      note: "STEP은 보관만 해요. 곡면을 식으로 적은 파일이라 삼각형으로 바꾸는 CAD 엔진이 있어야 잴 수 있는데, 달그락 서버에는 그 엔진이 없어요. 치수와 닫힌 면은 확인하지 못했어요. 검사와 미리보기가 필요하면 STL로 내보내 함께 올려 주세요." };
  }

  let mesh: IndexedMesh;
  let encoding: "binary" | "ascii" | undefined;
  if (format === "stl") {
    if (bytes.length >= 84) {
      const count = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
      if (84 + count * 50 === bytes.length && count > limit) throw new UploadError(tooMany, 413);
    }
    const r = parseStl(bytes);
    if (!r.ok) throw new UploadError(`STL로 읽지 못했어요. 파일이 잘렸거나 STL이 아닐 수 있어요. (${r.error})`);
    if (!r.triangles) throw new UploadError("STL 안에 삼각형이 없어요.");
    if (r.triangles > limit) throw new UploadError(tooMany, 413);
    mesh = r.mesh; encoding = r.format;
  } else {
    const r = parse3mf(bytes, limit);
    if (!r.ok) throw new UploadError(r.error);
    mesh = weld(r.triangles);
  }
  if (mesh.positions.some((x) => !Number.isFinite(x))) throw new UploadError("꼭짓점 좌표에 숫자가 아닌 값이 있어요. 파일이 깨졌을 수 있어요.");
  const measure = measureOf(mesh, encoding);
  if (measure.sizeMm.some((v) => v > 5000)) throw new UploadError(`바깥 치수가 ${measure.sizeMm.map((v) => Math.round(v)).join("×")}mm로 읽혀요. 단위가 mm가 아닐 수 있어요. mm 단위로 내보내 다시 올려 주세요.`);
  const result = checkMesh({ process: { kind: "fdm", ...process }, parts: [{ id: "upload", name, mesh }] }, { locale: "ko" });
  const findings: UploadFinding[] = result.findings.map((f) => ({ ruleId: f.ruleId, severity: f.severity, message: f.message, evidence: f.evidence, ...(f.fix ? { fix: f.fix } : {}) }));
  const skipped = result.skipped.map((s) => s.why);
  return { format, measure, findings, skipped, mesh };
}

/** 미리보기용 이진 STL. 화면은 형식과 상관없이 이것 하나만 그리면 된다 */
export function meshToBinaryStl(mesh: IndexedMesh): Uint8Array {
  const count = mesh.indices.length / 3;
  const out = new Uint8Array(84 + count * 50);
  const view = new DataView(out.buffer);
  new TextEncoder().encodeInto("dalgrak forge upload preview", out);
  view.setUint32(80, count, true);
  for (let t = 0; t < count; t++) {
    const o = 84 + t * 50 + 12;
    for (let k = 0; k < 3; k++) { const i = mesh.indices[t * 3 + k] * 3; for (let c = 0; c < 3; c++) view.setFloat32(o + (k * 3 + c) * 4, mesh.positions[i + c], true); }
  }
  return out;
}

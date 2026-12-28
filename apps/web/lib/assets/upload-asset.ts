import type { ShapeUpload } from "../uploads/types";
import { needsScale } from "../uploads/types";
import type { PlacedAsset, Vec3 } from "./types";

// 사람이 작업대의 '외형 파일'에 올린 메시를 스케치에 세운다. 기본 제공 에셋과 같은 자리(assets)에 "upload/<id>"로 부른다.
// 파일은 바꾸지 않는다. 서버가 잰 바깥 상자로 바닥 가운데를 잡고, 화면이 미리보기 메시를 받아 그린다.

export const UPLOAD_PREFIX = "upload/";
type Use = { asset: string; name?: string; position?: Vec3; rotation?: Vec3; heightMm?: number; opacity?: number; color?: string; layers?: unknown; pose?: unknown; joints?: unknown; highlight?: unknown; params?: unknown };

export function placeUpload(uploads: ShapeUpload[], use: Use): { placed?: PlacedAsset; errors: string[] } {
  const key = use.asset.slice(UPLOAD_PREFIX.length).trim();
  const found = uploads.filter((u) => u.id === key || u.name === key || (key.length >= 6 && u.id.startsWith(key)));
  if (found.length !== 1) return { errors: [found.length ? `'${use.asset}': 같은 이름의 파일이 여러 개예요. list_shape_uploads의 id로 불러 주세요.` : `'${use.asset}': 작업대의 '외형 파일'에 그런 파일이 없어요. list_shape_uploads로 id를 확인해 주세요. 네가 만든 파일은 먼저 put_project_file로 올려요. 목록이 비어 있으면 사용자가 아직 올리지 않았거나 올리다 실패한 거예요(STL·3MF·GLB·OBJ를 받아요).`] };
  const u = found[0];
  const m = u.measure;
  if (!m) return { errors: [`'${u.name}': 이 파일은 삼각형으로 읽지 못해서 스케치에 세울 수 없어요. STL이나 GLB로 만들어 put_project_file로 올리거나, 사람에게 내보내 달라고 해 주세요.`] };
  const errors: string[] = [];
  if (use.layers || use.pose || use.joints || use.highlight || use.params) errors.push(`'${use.asset}': 올린 파일에는 layers·pose·joints·highlight·params가 없어요. position·rotation·heightMm·opacity·color만 쓸 수 있어요.`);
  if (needsScale(u) && !use.heightMm) errors.push(`'${u.name}': 그림에서 만든 외형이라 실제 치수가 없어요. heightMm로 세울 높이를 주거나, 사용자에게 작업대의 '외형 파일'에서 크기를 정해 달라고 해 주세요.`);
  if (!(m.sizeMm[2] > 0)) errors.push(`'${u.name}': 높이가 0으로 읽혀요.`);
  if (errors.length) return { errors };
  const scale = use.heightMm ? use.heightMm / m.sizeMm[2] : 1;
  const sizeMm = m.sizeMm.map((v) => Math.round(v * scale)) as Vec3;
  if (sizeMm.some((v) => v > 10000)) return { errors: [`'${u.name}': ${sizeMm.join("×")}mm로 그려져요. 너무 커요. 단위가 다르면 사용자에게 '크기 맞추기'를 부탁하거나 heightMm를 줘요.`] };
  return { errors, placed: {
    asset: `${UPLOAD_PREFIX}${u.id}`, name: use.name?.trim() || u.name.replace(/\.[^.]+$/, ""), position: use.position ?? [0, 0, 0], rotation: use.rotation ?? [0, 0, 0], sizeMm,
    upload: { id: u.id, origin: [(m.bboxMin[0] + m.bboxMax[0]) / 2, (m.bboxMin[1] + m.bboxMax[1]) / 2, m.bboxMin[2]], scale, opacity: Math.min(1, Math.max(0.05, use.opacity ?? 1)), color: use.color ?? "#C9D4CF" }
  } };
}

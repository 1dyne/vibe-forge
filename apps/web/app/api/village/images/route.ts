import { randomUUID } from "node:crypto";
import { hit, tooMany } from "../../../../lib/rate-limit";
import { VillageError } from "../../../../lib/village/errors";
import { villageRoute } from "../../../../lib/village/http";
import { writer } from "../../../../lib/village/service";
import { putImage } from "../../../../lib/village/store";
import { LIMITS } from "../../../../lib/village/types";

export const dynamic = "force-dynamic";

/** 파일 머리로 종류를 본다. 보낸 쪽이 적은 종류는 믿지 않는다 */
function sniff(b: Uint8Array): string | null {
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  return null;
}

// 글에 붙일 사진 한 장. 화면이 올리기 전에 줄여서(긴 변 1600px) 다시 그린 것을 보낸다: 사진 속 위치 정보는 그 과정에서 빠진다.
export const POST = villageRoute(async ({ user, request }) => {
  await writer(user.id);
  const limited = hit("villageImage", user.id);
  if (!limited.ok) return tooMany(limited.retryAfterSec, "사진을 너무 많이 올렸어요. 잠시 뒤에 다시 올려 주세요.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > LIMITS.imageBytes) throw new VillageError("사진이 너무 커요. 다시 골라 주세요.", 413);
  const mime = sniff(bytes);
  if (!mime) throw new VillageError("사진 파일만 올릴 수 있어요.");
  const id = randomUUID();
  await putImage(id, user.id, mime, bytes);
  return { id };
});

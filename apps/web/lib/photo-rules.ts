// 대화에 붙이는 사진의 규칙. 화면(붙일 때)과 서버(받을 때)가 같은 규칙과 같은 문구를 쓴다.
// 받지 못하는 사진을 말없이 버리지 않는다: 어느 사진을 왜 못 받는지 사람에게 알린다.

export type Photo = { name: string; dataUrl: string };

/**
 * 한 번에 보낼 수 있는 사진 수. 모델이 한 번에 받는 장수보다 낮게 자르지 않는다.
 * 20장은 Claude가 사진 크기를 더 줄이라고 요구하지 않는 범위다(그보다 많으면 장당 2000px 이하여야 한다).
 * 실제 상한은 장수가 아니라 한 번에 보내는 전체 크기다(lib/attach-rules.ts의 MAX_ATTACH_TOTAL_CHARS).
 */
export const MAX_PHOTOS = 20;
/** 사진 한 장의 data URL 길이 상한(글자). 약 1.5MB의 파일에 해당한다 */
export const MAX_PHOTO_CHARS = 2_000_000;
/** 모델이 받는 형식 */
export const PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

export type PhotoProblem = "format" | "size" | "count" | "unreadable";
export type RejectedPhoto = { name: string; problem: PhotoProblem };

const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

/** data URL을 형식과 내용으로 가른다. 받는 형식이 아니면 null */
export function parsePhoto(dataUrl: string): { mediaType: PhotoType; data: string } | null {
  const match = typeof dataUrl === "string" ? dataUrl.match(DATA_URL) : null;
  return match ? { mediaType: match[1] as PhotoType, data: match[2] } : null;
}

/** 받을 수 있는 사진과 못 받는 사진(이유와 함께)으로 가른다 */
export function checkPhotos(photos: Photo[]): { ok: Photo[]; rejected: RejectedPhoto[] } {
  const ok: Photo[] = [];
  const rejected: RejectedPhoto[] = [];
  for (const photo of photos) {
    const name = (photo.name || "사진").slice(0, 120);
    if (typeof photo.dataUrl !== "string" || photo.dataUrl.length > MAX_PHOTO_CHARS) rejected.push({ name, problem: "size" });
    else if (!parsePhoto(photo.dataUrl)) rejected.push({ name, problem: "format" });
    else if (ok.length >= MAX_PHOTOS) rejected.push({ name, problem: "count" });
    else ok.push({ name, dataUrl: photo.dataUrl });
  }
  return { ok, rejected };
}

/**
 * 고른 파일 가운데 어느 것을 사진으로 붙일지 정한다(화면에서, 줄이기 전에).
 * room: 더 붙일 수 있는 장수. types를 주면 그 형식만, 안 주면 사진 파일(image/*)이면 받는다. maxBytes를 주면 그보다 큰 파일은 받지 않는다.
 */
export function planPhotos(files: Array<{ name: string; type: string; size?: number }>, options: { room: number; types?: readonly string[]; maxBytes?: number }): { take: number[]; rejected: RejectedPhoto[] } {
  const take: number[] = [];
  const rejected: RejectedPhoto[] = [];
  files.forEach((file, index) => {
    const name = (file.name || "사진").slice(0, 120);
    const typeOk = options.types ? options.types.includes(file.type) : file.type.startsWith("image/");
    if (!typeOk) rejected.push({ name, problem: "format" });
    else if (options.maxBytes !== undefined && (file.size ?? 0) > options.maxBytes) rejected.push({ name, problem: "size" });
    else if (take.length >= options.room) rejected.push({ name, problem: "count" });
    else take.push(index);
  });
  return { take, rejected };
}

const REASON: Record<PhotoProblem, string> = {
  format: "받지 못하는 형식이에요. JPG, PNG, WEBP, GIF 사진으로 바꿔 보내 주세요.",
  size: "너무 커요. 사진을 줄이거나 화면을 캡처해서 다시 보내 주세요.",
  count: `한 번에 ${MAX_PHOTOS}장까지 보낼 수 있어요. 나머지는 다음 말에 붙여 주세요.`,
  unreadable: "이 브라우저에서 읽지 못했어요. JPG나 PNG로 바꿔 보내 주세요."
};

/** 못 받은 사진을 사람에게 알리는 글. 이유가 같은 사진은 한 줄로 묶는다 */
export function photoProblemText(rejected: RejectedPhoto[]): string {
  if (!rejected.length) return "";
  const order: PhotoProblem[] = ["format", "unreadable", "size", "count"];
  return order.flatMap((problem) => {
    const names = rejected.filter((item) => item.problem === problem).map((item) => `‘${item.name}’`);
    return names.length ? [`${names.slice(0, 3).join(", ")}${names.length > 3 ? ` 외 ${names.length - 3}장` : ""}: ${REASON[problem]}`] : [];
  }).join("\n");
}

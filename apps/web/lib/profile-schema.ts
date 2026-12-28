import { z } from "zod";
import { FILAMENTS_MAX } from "./filament/filament";

/** 예산 입력 상한: 100억 원. "1억이든 10억이든 방향은 제시하고, 감당할지는 사용자에게 맡긴다"(운영자) */
export const BUDGET_MAX_KRW = 10_000_000_000;

// 자주 가는 메이커스페이스. 예약 자체는 공간마다 제각각(메이크올·지자체 사이트·전화)이라
// 여기서 대신 걸어주지 않는다. 대신 어디에 무엇이 있고 어디서 예약하는지를 들고 있다가,
// 출력 크기를 적어두면 설계가 그 장비로 낼 수 있는 범위 안에 머물게 한다.
export const MakerSpaceSchema = z.object({
  id: z.string().max(40),
  name: z.string().trim().min(1).max(60),
  where: z.string().trim().max(80),
  printers: z.string().trim().max(200),
  maxPrintMm: z.tuple([z.number().min(1).max(2000), z.number().min(1).max(2000), z.number().min(1).max(2000)]).nullable(),
  url: z.string().trim().max(300),
  note: z.string().trim().max(300),
  nozzleMm: z.number().min(0.1).max(2).nullable().optional(),
  layerHeightMm: z.number().min(0.01).max(1).nullable().optional(),
  printToleranceMm: z.number().min(0).max(2).nullable().optional()
}).strict();

// 가진 부품 한 줄. 이름만 있으면 되고, 부품 카드와 연결되면 catalogId가 붙는다.
export const OwnedPartSchema = z.object({
  id: z.string().max(40),
  name: z.string().trim().min(1).max(80),
  // 수량이 없는 예전 기록은 한 개로 읽는다
  qty: z.number().int().min(1).max(999).default(1),
  catalogId: z.string().trim().max(60).nullable(),
  note: z.string().trim().max(120)
}).strict();

// 가진 필라멘트 한 줄. 재질과 색 이름은 적은 그대로 둔다(목록에서 고르게 하지 않는다). lib/filament
export const FilamentSchema = z.object({
  id: z.string().min(1).max(40),
  material: z.string().trim().max(40),
  colorName: z.string().trim().max(40),
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  diameterMm: z.number().min(0.5).max(10).nullable().optional(),
  gramsLeft: z.number().min(0).max(100_000).nullable().optional(),
  translucent: z.boolean().optional(),
  brand: z.string().trim().max(40).optional(),
  note: z.string().trim().max(120).optional(),
  bambu: z.string().trim().max(60).optional()
}).strict();

// 사람에게 붙는 값. 계정에 저장되고 모든 프로젝트가 함께 쓴다.
export const PersonProfileSchema = z.object({
  tools: z.array(z.string().max(80)).max(30),
  toolsConfirmed: z.boolean(),
  firmwareExperience: z.enum(["unanswered", "none", "guided", "independent"]),
  solderingSkill: z.enum(["unanswered", "none", "tried", "comfortable"]).optional(),
  printerAccess: z.enum(["unanswered", "own", "makerspace_have", "makerspace", "service", "none"]).optional(),
  region: z.string().max(60).optional(),
  travelRange: z.enum(["unanswered", "walk", "transit30", "transit60", "car"]).optional(),
  makerspaces: z.array(MakerSpaceSchema).max(10).optional(),
  ownedParts: z.array(OwnedPartSchema).max(120).optional(),
  ownedFilaments: z.array(FilamentSchema).max(FILAMENTS_MAX).optional(),
  learningMode: z.boolean().optional(),
  preferredShops: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  extras: z.record(z.string().max(40), z.union([z.string().max(200), z.array(z.string().max(80)).max(20)])).optional(),
  devProfile: z.object({
    codingExperience: z.enum(["unanswered", "none", "guided", "independent"]),
    tool: z.enum(["undecided", "claude_code", "codex"]),
    tools: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    os: z.enum(["unanswered", "mac", "windows", "linux"]),
    installed: z.array(z.string().max(40)).max(12),
    confirmed: z.boolean()
  }).strict().optional()
}).strict();

// 프로젝트마다 달라지는 값까지 포함한 전체 프로필.
export const ProfileSchema = PersonProfileSchema.extend({
  coreBehavior: z.string().max(1800),
  budgetKRW: z.number().int().min(0).max(BUDGET_MAX_KRW).nullable().optional(),
  budgetOff: z.boolean().optional(),
  purpose: z.enum(["unanswered", "personal", "gift", "sell", "lecture"]).optional(),
  targetPriceKRW: z.number().int().min(0).max(BUDGET_MAX_KRW).nullable().optional(),
  timelineWeeks: z.number().min(0.5).max(104).nullable().optional(),
  projectExtras: z.record(z.string().max(40), z.union([z.string().max(200), z.array(z.string().max(80)).max(20)])).optional()
}).strict();

import { z } from "zod";

export const ChipSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/),
  cat: z.enum(["형태", "반응", "감지", "누구"]),
  label: z.string().min(1).max(40),
  say: z.string().min(1).max(80),
  pre: z.boolean().optional(),
  tail: z.boolean().optional(),
  replaces: z.string().max(32).nullable().optional(),
  tags: z.array(z.string().max(20)).max(6),
  react: z.enum(["light", "sound", "move", "none"]).optional()
}).strict();

export const IdeaSchema = z.string().trim().min(2).max(300);

// HANDOFF §8 이벤트 이름
export const EVENT_NAMES = ["screen_view", "idea_submit", "dice", "chip_pick", "fire_locked", "share_open", "share_done", "waitlist_join", "invite_copy", "referral_join", "fire_out", "name_set", "forge_created", "forge_open", "forge_shared", "object_open", "mail_sent", "mail_done_seen", "notice_seen", "visibility_set", "visitor_onboard_start", "fuel_given", "want_given", "note_left", "neighbor_added", "dex_added", "visit", "street_open", "hall_open", "plan_vote", "report_sent", "decor_saved", "world_from_result", "world_enter", "world_house_enter", "gate_find", "village_open_enter", "world_sound", "lantern_hung", "lantern_done", "lantern_removed", "lantern_make", "lantern_unmake", "rope_open", "forge_sheet", "memo_added", "memo_exported", "memo_downloaded", "era_open", "dokkaebi_question", "giwa_carved", "world_quality", "world_map_open", "world_map_travel", "world_fps", "practice_open", "practice_done", "practice_from_result", "wish_open", "wish_card", "wish_cheer", "wish_uncheer", "wish_filter", "wish_hang", "wish_exit", "forge_exit",
  // 두 입구 비교(설명형 첫 화면 dalgrak.app / 온보딩 먼저 find.dalgrak.app). props.entry = "main" | "find"
  "entry_view", "landing_cta", "onboard_done", "signup_cta", "join_view", "join_google", "join_inapp", "join_inapp_copy", "join_inapp_open", "join_inapp_google", "signup_done", "first_project",
  // 화면이 보내고 있었지만 목록에 없어 버려지던 것
  "gate_about", "software_next", "words_add",
  // 첫 설계도: 글만으로 못 정한 것·부품을 바꿔 본 것·탭, 비슷한 작품의 원문을 연 것, 기다리기 화면의 응원하기·일해라
  "quick_miss", "quick_pick", "quick_tab", "project_open", "cheer_up", "cheer_nag",
  // 내 조립 설명서(가입 직후 받는 한 장)
  "instruction_view", "instruction_start", "instruction_build", "instruction_change"] as const;

import { classify, normalize, type MakerKind } from "./classify";
import { PROJECTS, canShowImage, type MakerProject } from "./projects";

// "비슷한 작품 찾아보기"(/find): 한 줄을 적으면 다른 사람들이 공개한 작품 중 비슷한 것을 바로 보여 준다.
// 모아 둔 작품이 40개 남짓이라 점수로 고르면 엉뚱한 것이 섞인다. 그래서 주제마다 맞는 작품을 사람이 읽고 짝지어 둔다.
// projects.json에 작품을 더하면 여기 주제에도 넣는다(빠지면 tests/find.test.ts가 알려 준다).
export type FoundProject = Pick<MakerProject, "id" | "title_ko" | "summary_ko" | "source" | "source_url" | "author" | "license" | "parts"> & { image: MakerProject["images"][number] | null };
export type FindResult = { kind: MakerKind; safety: { ok: boolean; note: string }; projects: FoundProject[] };

const TOPICS: Array<{ words: string[]; ids: string[] }> = [
  { words: ["화분", "식물", "흙", "물 줄", "물주", "텃밭", "베란다", "꽃", "정원"], ids: ["nano-soil-moisture-led", "smart-plant-soil-monitor", "diy-plant-moisture-rgb", "higrow"] },
  { words: ["고양이", "강아지", "반려", "사료", "밥그릇", "냥이", "댕댕"], ids: ["pet-food-level-light-bar", "aquaniner-pet-hydration"] },
  { words: ["택배", "우편", "배달", "편지"], ids: ["mailbox-notifier-ultrasonic", "smartphone-mailbox-notifier-v2", "iot-mailbox-guard"] },
  { words: ["물 마시", "물을 마시", "물마시", "수분", "텀블러", "물병", "컵"], ids: ["hydration-reminder-fsr-coaster", "arduino-water-bottle", "smart-glass-counter", "hydration-device-oled-ir"] },
  { words: ["현관", "문이", "문을", "문에", "잠갔", "잠궜", "잠금", "문 열", "창문", "도둑", "방범", "보안"], ids: ["lock-unlock-alarm-lcd", "door-alarm-reed", "mysensors"] },
  { words: ["불 끄", "불 켜", "불끄", "불켜", "전등", "스위치"], ids: ["wireless-light-switch-servo", "sound-activated-light-switch"] },
  { words: ["조명", "무드등", "led", "반짝", "빛나", "네온"], ids: ["wled", "co2-traffic-light-lamp"] },
  { words: ["공부", "집중", "뽀모도로", "타이머", "쉬는 시간"], ids: ["oled-pomodoro-study-timer", "tiny-pomodoro-goblin"] },
  { words: ["스트레칭", "자세", "앉아", "허리", "거북목", "목이 아"], ids: ["m5-stretch-reminder", "arduband-sitting-alarm", "slimevr"] },
  { words: ["건조", "습도", "습해", "온도", "더워", "추워", "가습"], ids: ["dht11-leds-piezo", "airgradient", "esphome"] },
  { words: ["공기", "미세먼지", "환기", "이산화탄소", "co2"], ids: ["co2-traffic-light-lamp", "airgradient", "sensor-community"] },
  { words: ["손목", "시계", "스마트워치", "웨어러블", "팔찌", "걸음", "심박", "만보"], ids: ["watchy", "infinitime", "open-smartwatch", "arduband-sitting-alarm"] },
  { words: ["몸에", "움직임을 재", "모션", "보행", "재활"], ids: ["slimevr", "arduband-sitting-alarm", "infinitime"] },
  { words: ["로봇", "춤추", "걸어 다니", "걷는"], ids: ["otto"] },
  { words: ["거울", "일정", "달력"], ids: ["magicmirror"] },
  { words: ["날씨", "비가 오", "비 오", "우산"], ids: ["weather-station", "magicmirror"] },
  { words: ["무전기", "통신", "등산", "캠핑", "인터폰"], ids: ["walkie-talkie", "meshtastic"] },
  { words: ["음성", "말로", "말하면", "목소리"], ids: ["esp-skainet"] },
  { words: ["키보드", "단축키", "매크로"], ids: ["zmk"] },
  { words: ["스마트홈", "스마트 홈", "집안", "자동으로 켜", "자동으로 꺼"], ids: ["esphome", "mysensors"] }
];
export const TOPIC_PROJECT_IDS = new Set(TOPICS.flatMap((t) => t.ids));

const byId = new Map(PROJECTS.map((p) => [p.id, p]));
const show = (p: MakerProject): FoundProject => ({ id: p.id, title_ko: p.title_ko, summary_ko: p.summary_ko, source: p.source, source_url: p.source_url, author: p.author, license: p.license, parts: p.parts.slice(0, 4), image: canShowImage(p.license) ? p.images[0] ?? null : null });

export function searchProjects(idea: string, limit = 6): FoundProject[] {
  const text = normalize(idea);
  const hits = TOPICS.map((t) => ({ t, n: t.words.filter((w) => text.includes(w)).length })).filter((x) => x.n > 0);
  // 주제가 여럿 걸리면 더 많이 걸린 주제와, 여러 주제에 함께 든 작품이 앞에 온다
  const score = new Map<string, number>();
  for (const { t, n } of hits) for (const id of t.ids) score.set(id, (score.get(id) ?? 0) + n);
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, limit).flatMap(([id]) => byId.has(id) ? [show(byId.get(id)!)] : []);
}

export function findSimilar(idea: string): FindResult {
  const { kind, safety } = classify(idea);
  return { kind, safety, projects: safety.ok ? searchProjects(idea) : [] };
}

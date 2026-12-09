// 연결 앱이 알려 준 모델 목록에서 "누구의 요금제로 답하는가"를 읽는다. 화면 글이 한 회사만 말하지 않게 한 곳에서 정한다.
// 모델 이름(slug)이 "claude:"로 시작하면 내 컴퓨터의 Claude Code(Claude 구독), 그 밖은 ChatGPT 요금제다.

export type AiProvider = "claude" | "chatgpt";
export type ListedModel = { slug: string; name: string };

export const PROVIDER_LABEL: Record<AiProvider, string> = { claude: "Claude 구독", chatgpt: "ChatGPT 요금제" };
export const providerOf = (slug: string): AiProvider => slug.startsWith("claude:") ? "claude" : "chatgpt";

/** 연결 앱이 지금 쓸 수 있다고 알려 준 요금제들. 목록이 비면 지금 모델 하나로 본다 */
export function providersIn(models: ListedModel[], current?: string | null): AiProvider[] {
  const slugs = models.length ? models.map((m) => m.slug) : current ? [current] : [];
  return (["claude", "chatgpt"] as const).filter((p) => slugs.some((s) => providerOf(s) === p));
}

/** 입력창 아래 한 줄: 지금 고른 모델이 누구의 요금제로 답하는지. 모르면 회사 이름을 지어내지 않는다 */
export function providerHint(chosen: string | null): { provider: AiProvider | null; text: string; title: string } {
  if (!chosen) return { provider: null, text: "내 컴퓨터의 연결 앱이 답해요", title: "연결 앱이 어떤 AI를 쓰는지 아직 알려 주지 않았어요" };
  return providerOf(chosen) === "claude"
    ? { provider: "claude", text: "Claude 구독 사용 중 · 내 컴퓨터의 Claude Code", title: "내 컴퓨터에 깔린 Claude Code가 내 Claude 구독으로 답해요" }
    : { provider: "chatgpt", text: "ChatGPT 요금제 사용 중", title: "연결 앱이 내 ChatGPT 요금제로 답해요" };
}

/** 연결 앱이 켜져 있는데 한쪽 요금제만 보일 때의 안내. 둘 다 보이거나 꺼져 있으면 null */
export function missingProviderNote(online: boolean, models: ListedModel[], current?: string | null): string | null {
  if (!online) return null;
  const have = providersIn(models, current);
  if (have.length !== 1) return null;
  const missing: AiProvider = have[0] === "claude" ? "chatgpt" : "claude";
  return `지금 연결 앱이 알려 준 AI는 ${PROVIDER_LABEL[have[0]]}뿐이에요. ${PROVIDER_LABEL[missing]}도 쓰려면 연결 앱을 켠 컴퓨터에서 ${missing === "claude" ? "Claude Code에 로그인" : "ChatGPT로 로그인"}돼 있어야 해요. 로그인한 뒤 연결 앱을 껐다 켜면 입력창의 모델 목록에 함께 나와요.`;
}

export type AiPathName = "helper" | "server" | "own";
/** "지금 누가 답하나요"의 한 줄과, 왜 그런지 */
export function whoAnswers(path: AiPathName, opts: { webAllowed: boolean; webChosen: boolean; model?: string | null }): { now: string; why: string } {
  if (path === "helper") return {
    now: `지금은 내 컴퓨터의 연결 앱이 답해요${opts.model ? ` (${PROVIDER_LABEL[providerOf(opts.model)]})` : ""}. 잔액은 줄지 않아요.`,
    why: opts.webAllowed ? `연결 앱이 켜져 있는 동안에는 아래에서 무엇을 골랐든 연결 앱이 답해요. 연결 앱을 끄면 아래에서 고른 “${opts.webChosen ? "웹에서 바로" : "내 AI만"}”${opts.webChosen ? "로" : "으로"} 돌아가요.` : "연결 앱이 켜져 있는 동안에는 연결 앱이 답해요."
  };
  if (path === "server") return { now: "지금은 달그락 AI(웹에서 바로)가 답해요. 쓴 만큼 잔액에서 빠져요.", why: "연결 앱이 꺼져 있고, 아래에서 “웹에서 바로”를 골랐기 때문이에요. 연결 앱을 켜면 따로 바꾸지 않아도 연결 앱이 답해요." };
  return {
    now: "지금은 이 화면의 입력창이 닫혀 있어요. 커넥터를 붙인 AI 앱에서 대화하면 결과가 이 화면에 나타나요.",
    why: opts.webAllowed ? "연결 앱이 꺼져 있고, 아래에서 “내 AI만”을 골랐기 때문이에요. 연결 앱을 켜면 따로 바꾸지 않아도 이 화면에서 답이 와요." : "연결 앱이 꺼져 있고, 이 계정은 운영자가 “웹에서 바로”를 꺼 두었기 때문이에요. 연결 앱을 켜면 이 화면에서 답이 와요."
  };
}

export const metadata = { title: "달그락 마을 · 준비 중", robots: { index: false } };

// 달그락 마을이 닫혀 있는 동안 마을 주소로 온 사람이 보는 화면(proxy.ts가 여기로 보낸다).
export default function VillageSoon() {
  return <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "#f6f1e7", color: "#232323", textAlign: "center" }}>
    <section style={{ maxWidth: 420, display: "grid", gap: 14, justifyItems: "center" }}>
      <img src="/characters/thinking_1.png" alt="" width={120} height={120} />
      <h1 style={{ fontSize: 26, margin: 0 }}>달그락 마을은 준비 중이에요</h1>
      <p style={{ margin: 0, lineHeight: 1.7, color: "#4d4840" }}>다른 사람의 대장간을 구경하고 소원을 거는 마을은 지금 단장하고 있어요. 문을 열면 알려 드릴게요. 그동안 대장간에서 만들고 싶은 것을 먼저 시작해 보세요.</p>
      <a href="/" style={{ display: "inline-block", padding: "12px 20px", border: "2px solid #232323", borderRadius: 12, background: "#EDB69A", color: "#232323", fontWeight: 700, textDecoration: "none" }}>대장간으로 가기</a>
    </section>
  </main>;
}

// 새 아이디어 화면 위의 큰 대장 달그락. 가만히 선 그림 한 장 대신, 이미 그려 둔 프레임을 돌려 살아 있는 것처럼 보이게 한다.
// 새로 그린 그림은 없다. 쓰는 것은 달그락 마을(public/find/sprites)의 것 그대로다:
//   idle.webp  25프레임: 제자리에서 손가락이 살짝 흔들리는 숨쉬기
//   tilt.webp  25프레임: 몸을 한쪽으로 기울였다 돌아오기
//   blink-closed.webp 1장: 눈 감은 얼굴(눈 깜빡임에 잠깐 겹친다)
// 10초를 한 바퀴로: 숨쉬기 세 번 → (세 번째 시작에 눈 깜빡) → 기울이기 한 번. 재생은 전부 CSS(app/css/chat-ui.css)다.
// 움직임을 줄이기로 한 사람(prefers-reduced-motion)에게는 첫 프레임 한 장만 서 있는다.
// 걷기·손 흔들기·말하기 프레임은 아직 없어서 쓰지 않는다.
export default function LiveCharacter({ label }: { label: string }) {
  return <span className="avatar large live-character" role="img" aria-label={label}>
    <span className="lc-bob" aria-hidden="true">
      <span className="lc-layer lc-idle" />
      <span className="lc-layer lc-tilt" />
      <span className="lc-layer lc-blink" />
    </span>
  </span>;
}

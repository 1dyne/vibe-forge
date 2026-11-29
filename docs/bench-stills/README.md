# 3D 작업대 캡처 시트 (O5)

단계마다 장면을 바로 그려 한 장으로 모은 검수용 시트예요. 칸 위 글은 `N단계 · 가운데/끝 · 겹침 n`이고, 겹침이 있으면 빨갛게 표시돼요.

| 폴더 | 내용 |
|---|---|
| `before/` | 개편 전 (휴대폰 390×844, 단계마다 가운데·끝) |
| `after/` | 개편 후, 같은 조건 |
| `after-desktop/` | 개편 후, 데스크톱 1280×800, 단계 끝 |
| `after-other/` | 같은 코드를 쓰는 다른 연습 키트 3개 (깨지지 않는지) |
| `after-compare/` | 납땜 5단계의 같은 자리 비교: 틀리게 → 맞게 → 지나치게 (×4) |

다시 뽑기: 개발 서버(`npm run dev -- -p 3100`)를 띄우고

```
node scripts/bench-stills.mjs --out=docs/bench-stills/after
node scripts/bench-stills.mjs --out=docs/bench-stills/after-desktop --w=1280 --h=800 --scale=0.4 --phases=end
node scripts/bench-stills.mjs --out=docs/bench-stills/after-compare --kits=solder-basics --steps=5 --compare=5 --phases=end --scale=1
```

브라우저에서 한 장면만 보려면 `/find/practice/<키트>?step=N&still=mid|end|start`.

겹침 숫자는 화면 라벨 층(`lib/bench/label-layout.ts`의 `layoutProblems`)이 센 것이에요: 라벨끼리 겹침, 라벨·단면창이 핀을 가림, 띠 밖, 자리를 못 찾은 라벨. 3D 물체끼리의 가림은 세지 않아서 눈으로 봐요.

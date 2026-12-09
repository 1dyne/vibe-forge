# 사람 몸 기본 에셋

달그락이 기본으로 주는 사람 몸 에셋이에요. AI는 `list_assets`·`get_asset` 도구로 읽고, `show_concept`의 `assets`에 이름으로 놓아요. 에셋은 재료일 뿐이고, 물건을 몸의 어디에 붙일지는 정해 두지 않았어요.

좌표: GLB는 glTF 표준(미터, y가 위, +z가 앞, +x가 그 사람의 왼쪽, 발바닥이 y=0). JSON은 달그락 좌표(mm, [x 왼쪽, y 앞, z 위]).

## 겉모습 (남·여)

- `male.glb`, `female.glb`: 겉면과 뼈대 163개(스키닝). 뼈 이름으로 돌리면 자세가 바뀌어요. 팔을 벌리고 선 자세가 기본이에요.
- `male.json`, `female.json`: 키, 관절 자리, 마디 길이, 마디마다 세 군데에서 잰 둘레와 가운데에서 겉면까지의 거리, 몸통 둘레, 뼈의 자리.
- 원본: [MakeHuman](https://github.com/makehumancommunity/makehuman)의 기본 메시·체형 타깃·기본 뼈대. MakeHuman Team이 **CC0 1.0**으로 공개했어요.
- 만드는 법: `python3 scripts/build-human-asset.py <makehuman/makehuman/data>`
- MakeHuman의 성별 타깃에 세 인종 타깃을 고르게 섞은 평균 체형이에요. 인체 치수 조사 통계가 아니에요.
- `body.glb`와 `apps/web/lib/human-landmarks.json`은 예전 스케치를 그리려고 남겨 둔 파일이에요.

## 몸속 해부 구조 (`anatomy/`)

- `skin.glb`, `skeleton.glb`, `muscles.glb`, `organs.glb`, `vessels.glb`, `nervous.glb`: 층마다 한 파일. 부품마다 영어 해부학 이름이 노드 이름이에요.
- `parts.json`: 부품의 이름, 층, 가운데 자리, 크기.
- 원본: **BodyParts3D** 3.0 (성인 남성 한 사람, 키 약 1656mm). 원본 메시를 화면용으로 줄였어요(삼각형 수를 줄임).
- 라이선스: **CC BY-SA 2.1 Japan**. "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan". 이 폴더의 `anatomy/` 파일은 고친 것까지 같은 조건(CC BY-SA)으로 나눠야 해요.
- 만드는 법: `python3 scripts/build-anatomy-asset.py <BodyParts3D_data>`
- 여성의 몸속 구조는 없어요. 사람마다 다르니 자리는 어림으로 쓰고, 몸에 영향을 주는 판단은 전문가가 확인해야 해요.

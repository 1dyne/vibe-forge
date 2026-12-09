# 사람 몸 기본 에셋

- `body.glb`: 사람 몸 겉면. 키 1.7m, 팔을 벌리고 선 자세, 발바닥이 y=0. glTF 표준 좌표(미터, y가 위, +z가 앞, +x가 모형의 왼쪽).
- 원본: [MakeHuman](https://github.com/makehumancommunity/makehuman)의 기본 메시(`data/3dobjs/base.obj`)와 기본 뼈대(`data/rigs/default.mhskel`). MakeHuman Team이 **CC0 1.0**으로 공개했어요.
- 만드는 법: `python3 scripts/build-human-asset.py <base.obj> <default.mhskel>`. 관절 중심과 부착 자리는 `apps/web/lib/human-landmarks.json`에 함께 나와요.
- 겉모습과 관절 위치의 에셋이에요. 뼈·근육·장기 같은 몸속 해부 구조는 들어 있지 않아요.

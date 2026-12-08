# 그림으로 외형 만들기와 건의하기

그림 한 장으로 3D 외형 파일을 만드는 길과, 그 길을 쓸 수 없는 사람이 개발자에게 건의하는 길을 적어요.

베타 기간에는 사용자가 자기 컴퓨터의 그래픽카드로 만들어요. 달그락 서버는 3D를 만들지 않아요. 그래픽카드가 모자라면 화면에서 개발자에게 건의할 수 있어요.

## 1. 한눈에 보기

1. 사람이 작업대 '외형 파일'에서 그림(png, jpeg, 4MB까지)을 고르고 '시작'을 눌러요. AI는 시작할 수 없어요.
2. 서버가 그림을 메모리의 일 상자에 잠깐 두고, 연결 앱이 가져가면 바로 지워요. 디스크와 데이터베이스에는 그림을 쓰지 않아요.
3. 연결 앱이 내 컴퓨터에서 TripoSG로 외형을 만들고 STL로 올려요.
4. 올라온 파일은 다른 외형 파일과 똑같이 검사해요(치수, 닫힌 면, 출력 검사).
5. 그림에서 만든 외형은 실제 치수가 없어요. 사람이 "가장 긴 변을 몇 mm로 할지" 정하기 전에는 부품이 들어가는지와 속 비우기를 재지 않아요.

## 2. 연결 앱의 상태

연결 앱이 인사(`POST /api/helper/poll`의 `hello.shape3d`)에 실어 보내요. 검사는 `lib/shape3d-schema.ts`의 `Shape3dHello`가 해요.

| 상태 | 뜻 | 화면이 하는 일 |
|---|---|---|
| `ready` | 설치돼 있고 그래픽카드가 충분함 | 그림 고르기와 시작 단추 |
| `not_installed` | 그래픽카드는 되지만 설치가 안 됨 | 설치 명령과 순서 안내 |
| `low_vram` | 그래픽카드 메모리가 모자람 | 이유, 필요한 것, 내 것, 건의하기, 다른 길 |
| `no_gpu` | NVIDIA 그래픽카드가 없음 | 같음 |
| `unknown` | 연결 앱이 확인하지 못함 | 같음. 다만 "그래도 해 보기"로 시작할 수 있음 |
| (연결 앱 없음) | 연결 앱이 꺼져 있거나 옛 버전 | 같음 |

필요한 것은 NVIDIA 그래픽카드와 메모리 8GB 이상이에요(`SHAPE3D_NEED`). 그래픽카드 이름과 메모리는 연결 앱이 알려 준 값만 보여 주고, 모르면 "확인하지 못함"이라고 적어요.

설치는 사용자가 터미널에서 직접 해요: `npx github:1dyne/dalgrak-helper shape3d install`. 받을 것과 양을 터미널이 보여 주고, 사람이 y를 눌러야 받아요. 달그락 화면과 AI는 설치를 시작하지 못해요.

## 3. 일과 사건

- 일 종류: `shape3d`. 서버가 알리는 기능 목록(`HELPER_FEATURES`)에 `shape3d`가 있어요. 옛 연결 앱은 이 일을 받지 않아요.
- 시작: `POST /api/projects/<id>/shape3d` (쿠키 로그인한 사람만, 출처 검사, 한 시간 12번). 본문 `{ image: { name, mime, base64 } }`. 상태가 `ready`나 `unknown`일 때만, 계정마다 한 번에 하나만 받아요.
- 상태 보기: `GET` 같은 주소. 취소: `DELETE` 같은 주소.
- 연결 앱이 받는 일: `{ kind: "shape3d", id, jobId, projectId, projectName, image, options: { faces }, features }`. 면 수 기본값은 100,000이에요.
- 사건: `POST /api/helper/jobs/<jobId>`에 `{ type: "shape3d", state, note?, code?, uploadId? }`.
  - 단계: `preparing`, `downloading`, `removing_background`, `generating`, `exporting`, `uploading`, `done`, `failed`
  - 실패 코드: `not_installed`, `out_of_memory`, `no_gpu`, `download_failed`, `bad_image`, `tool_error`, `cancelled`, `timeout`, `upload_failed`. 모르는 코드는 `tool_error`로 받아요.
  - `note`는 2,000자까지 받고 300자로 잘라 보여 줘요.
  - `done`과 `failed`만 일을 끝내요.
- 취소: 사람이 '그만두기'를 누르면 다음 사건의 응답에 `cancel: true`가 실려요. 연결 앱이 그것을 보고 멈춰요.
- 실패 코드가 `out_of_memory`, `no_gpu`이면 화면이 건의하기를 권해요.

## 4. 올리기

연결 앱이 만든 STL은 `POST /api/projects/<id>/uploads?name=...`으로 올려요. 쿠키가 없고 Bearer 토큰이 있을 때만 이 길로 들어와요.

- 그 계정, 그 프로젝트에 진행 중이고 취소되지 않은 `shape3d` 일이 있어야 해요. 없으면 거절해요.
- 일 하나에 파일 하나만 받아요.
- AI가 부르는 도구에는 올리기가 없어요. 이 길은 사람이 시작한 일에만 열려요.
- 출처 기록은 서버가 직접 만들어요. 연결 앱이 `generated`로 보낸 글은 쓰지 않아요(4절 아래 '연결 앱과 다른 점').
- 응답: `201 { uploadId, name, origin }`.

### 출처 기록 (`ShapeUpload.origin`)

```
{ kind: "generated", tool: "TripoSG", license: "MIT (코드)", unconfirmed: [...], imageName, at }
```

- `unconfirmed`에는 달그락이 확인하지 못한 라이선스(모델 가중치, 배경 지우기 모델)를 적어요. 확인하지 못한 것을 통과로 적지 않아요.
- 그림 파일의 이름만 남기고 그림은 남기지 않아요.
- '원작과 출처' 화면과 내려받는 문서의 출처 표시에 들어가요.
- 이 칸이 없는 옛 기록은 그대로 열려요.

### 연결 앱과 다른 점

- 연결 앱은 `generated` 쿼리로 출처를 보내지만, 서버는 그것을 믿지 않고 같은 내용을 직접 만들어요. 연결 앱을 고칠 필요는 없어요.
- 응답 코드가 201이에요. 연결 앱은 `uploadId`만 읽어요.

## 5. 크기 맞추기와 돌리기

`PATCH /api/projects/<id>/uploads/<uploadId>`에 `{ longestMm }`이나 `{ turn: "x" | "y" | "z" }`를 보내요.

- `longestMm`: 5mm에서 2,000mm(`SCALE_RANGE`). 메시 전체를 같은 비율로 맞추고 다시 재요.
- `turn`: 그 축으로 90도 돌려요. 그림에서 만든 외형이 누워 있을 때 세우는 데 써요.
- 사람이 올린 STL과 3MF에도 쓸 수 있어요. 3MF는 STL로 바뀌어 저장돼요. STEP은 안 돼요.
- 그림에서 만든 외형은 크기를 정하기 전까지 `needsScale`이 참이고, 들어가는지 검사 결과는 "재지 않음"이에요.
- 속 비우기(`docs/MAKE-FILES.md` 3장)와 이어져요. 크기를 정하기 전에는 서버가 속을 비우지 않고 "먼저 크기를 정해 주세요"라고 답해요. 크기나 방향을 바꾸면 전에 만든 속 빈 파일은 더 맞지 않으니 지워요. 다시 '속 비우기'를 눌러야 해요.

## 6. AI가 보는 것

- `get_project` 요약의 `shape3d`: 연결 앱 상태와 진행 중인 일의 단계.
- `list_shape_uploads`: 출처와 크기를 맞췄는지.
- AI는 시작, 설치, 올리기, 건의 보내기를 하지 못해요. 화면이 어디 있는지만 알려 줘요.

## 7. 건의하기

개발자에게 건의를 남기는 길이에요. 그래픽카드가 모자랄 때의 건의(`topic: "shape3d_gpu"`)와 설정에서 여는 일반 건의가 같은 양식을 써요.

- 저장: `lib/suggestions/`. 파일 저장소는 `.data/suggestions.json`, Postgres는 `forge_suggestions`.
- 기록: `{ id, ownerId, at, kind, topic, title, body, context, status, reply, audience }`
  - `kind`: `capability_request`, `feature`, `bug`, `other`
  - `status`: `open`, `seen`, `planned`, `done`, `declined`
  - `audience`: `developer`, `village`
- 한도: 제목 80자, 내용 2,000자, 함께 보내는 정보 10개(값마다 200자), 계정마다 30건, 한 시간 6번.
- 함께 보내는 정보(그래픽카드 이름, 메모리 등)는 보내기 전에 화면에 보이고, 하나씩 뺄 수 있어요.
- 같은 주제를 다시 누르면 새로 만들지 않고 "이미 건의했어요"와 지금 상태를 보여 줘요.
- 내 건의 목록(상태, 운영자 답)은 설정의 '건의하기'에 있어요. 내가 지울 수 있어요.
- 운영자는 `/admin`에서 주제별 건수를 보고, 상태를 바꾸고, 답을 적어요.
- 새 건의가 오면 운영자 기기에 `suggest` 알림이 가요. 제목은 서버가 정한 짧은 글이고 사용자가 쓴 글은 들어가지 않아요.

주소:

| 주소 | 누가 | 하는 일 |
|---|---|---|
| `GET/POST /api/me/suggestions` | 로그인한 사람 | 내 목록, 새 건의 |
| `DELETE /api/me/suggestions/<id>` | 로그인한 사람 | 내 건의 지우기 |
| `GET /api/admin/suggestions` | 운영자 | 전체 목록과 주제별 건수 |
| `PATCH /api/admin/suggestions/<id>` | 운영자 | 상태, 답 |

### 마을 안건

달그락 마을에 안건으로 올리는 길은 자리만 만들어 두고 꺼 놨어요. 환경 변수 `SUGGEST_VILLAGE=on`이면 양식에서 "마을 안건으로도 올리기"를 고를 수 있고 `audience: "village"`로 저장돼요. 꺼져 있으면 "마을이 열리면 안건으로도 올릴 수 있어요"라고만 보여 줘요.

미완: 마을 화면에 실제로 안건을 올리는 부분은 만들지 않았어요. 마을의 안건 구조가 아직 없어서예요. 지금은 켜도 저장만 돼요.

## 8. 확인하지 못한 것

- 실제 그래픽카드와 연결 앱으로 처음부터 끝까지 돌려 보지 못했어요. 테스트는 연결 앱 흉내로 했어요.
- TripoSG 모델 가중치와 배경 지우기 모델의 라이선스를 달그락이 확인하지 못했어요.
- 건의의 Postgres 저장 길은 테스트로 돌려 보지 못했어요.

## 코드가 있는 곳

| 파일 | 하는 일 |
|---|---|
| `apps/web/lib/shape3d.ts` | 상태, 단계, 실패 코드, 화면 문구, 안내 고르기 |
| `apps/web/lib/shape3d-schema.ts` | 인사와 사건 검사 |
| `apps/web/lib/helper-relay.ts` | 일 상자, 취소, 사건 받기 |
| `apps/web/app/api/projects/[id]/shape3d/route.ts` | 시작, 상태, 취소 |
| `apps/web/app/api/projects/[id]/uploads/route.ts` | 연결 앱의 올리기 |
| `apps/web/lib/uploads/service.ts` | 출처 저장, 크기 맞추기, 돌리기 |
| `apps/web/app/shape3d-maker.tsx`, `upload-scale.tsx` | 화면 |
| `apps/web/lib/suggestions/`, `apps/web/app/suggest-form.tsx`, `apps/web/app/admin/suggestions.tsx` | 건의하기 |
| `tests/shape3d.test.ts`, `tests/suggestions.test.ts` | 테스트 |

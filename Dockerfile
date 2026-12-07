FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/wiring-lint/package.json packages/wiring-lint/package.json
COPY packages/print-check/package.json packages/print-check/package.json
COPY packages/tolerance/package.json packages/tolerance/package.json
RUN npm ci
# 운영에서는 컴파일을 별도 서비스(services/compile-worker)에 맡긴다(CODE_COMPILE=remote). 그때는 여기에 툴체인을 넣지 않는다.
# 이 웹 서버에서 직접 컴파일하려면(개발·혼자 쓰는 서버) 툴체인을 이미지에 넣는다. 기본은 넣지 않는다(이미지가 수 GB 커진다).
#   docker build --build-arg CODE_TOOLCHAIN="avr esp32" .      (Railway에서는 서비스 변수 CODE_TOOLCHAIN)
# 넣지 않으면 서버 컴파일만 꺼지고 나머지는 그대로 돈다. 크기·시간·가두는 방법: docs/CODE-WORKSPACE.md
ARG CODE_TOOLCHAIN=""
COPY services/compile-worker/install-toolchain.sh services/compile-worker/libraries.txt services/compile-worker/boards.txt services/compile-worker/
RUN sh services/compile-worker/install-toolchain.sh "$CODE_TOOLCHAIN"
COPY . .
RUN npm run build
ENV NODE_ENV=production
# Railway mounts volumes as root, so this image keeps the default user. To
# run as "node", set RAILWAY_RUN_UID or chown the volume first.
# npm을 거치지 않고 바로 띄운다: npm은 종료 신호를 받으면 실패로 보고해서 배포 교체 때마다 "Deploy Crashed" 메일이 갔다
CMD ["node", "scripts/run-next.mjs", "start"]

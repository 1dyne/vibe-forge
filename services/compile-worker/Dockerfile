# 달그락 컴파일 워커: 펌웨어 컴파일만 하는 서비스. 이 폴더(services/compile-worker)만으로 만든다.
#   docker build -t dalgrak-compile-worker services/compile-worker
# Railway: 서비스의 Root Directory를 services/compile-worker로 두면 이 Dockerfile을 쓴다. 순서는 docs/OPERATIONS.md
FROM node:24-bookworm-slim
# 넣을 보드 종류(띄어 씀): avr esp32 rp2040 rp2040-mbed. esp32가 크기의 대부분(약 3.9GB)이다.
ARG CODE_TOOLCHAIN="avr esp32 rp2040"
ENV CODE_COMPILE_TOOLCHAIN_DIR=/opt/dalgrak-toolchain
WORKDIR /srv/compile-worker
COPY install-toolchain.sh libraries.txt boards.txt ./
RUN sh install-toolchain.sh "$CODE_TOOLCHAIN"
# 서버는 권한 없는 사용자(dalgrak)로 돈다. 컴파일은 그와도 다른 전용 계정(dalgrak-job1~4)으로 돌린다:
# 이름공간을 쓸 수 없는 곳에서도 컴파일하는 코드가 서버의 토큰(/proc)과 다른 사람의 일 폴더를 읽지 못하게 하려는 것이다.
# sudo 규칙은 dalgrak이 그 네 계정으로만 바꿀 수 있게 묶는다(root로는 못 바꾼다).
RUN apt-get update && apt-get install -y --no-install-recommends sudo && rm -rf /var/lib/apt/lists/* \
 && useradd --system --create-home --home-dir /home/dalgrak --shell /usr/sbin/nologin --uid 10001 dalgrak \
 && for n in 1 2 3 4; do useradd --system --no-create-home --shell /usr/sbin/nologin --uid $((10010 + n)) "dalgrak-job$n" && usermod -aG "dalgrak-job$n" dalgrak; done \
 && printf 'Defaults:dalgrak !use_pty, !syslog, !lecture\ndalgrak ALL=(dalgrak-job1,dalgrak-job2,dalgrak-job3,dalgrak-job4) NOPASSWD: ALL\n' > /etc/sudoers.d/dalgrak-compile \
 && chmod 0440 /etc/sudoers.d/dalgrak-compile && visudo -cf /etc/sudoers.d/dalgrak-compile \
 && mkdir -p /var/lib/dalgrak-build && chown dalgrak:dalgrak /var/lib/dalgrak-build && chmod 0711 /var/lib/dalgrak-build
COPY package.json ./
COPY src ./src
ENV NODE_ENV=production CODE_COMPILE_WORK_DIR=/var/lib/dalgrak-build PORT=8080
USER dalgrak
EXPOSE 8080
# npm을 거치지 않고 바로 띄운다(종료 신호를 그대로 받게). Node 24는 .ts를 그대로 실행한다.
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts"]

# 집 서버 배포 (Synology NAS)

벽헤는밤 API·웹을 Synology DS1520+에 Docker Compose로 올린다. 외부 요청은 Cloudflare Tunnel로만 들어온다.

```
[앱·브라우저] ─HTTPS─▶ Cloudflare ─Tunnel─▶ cloudflared ─▶ nginx ─┬─ /api/* ─▶ api (Spring Boot) ─▶ mysql
                                                                  └─ /*     ─▶ web (Next.js)
```

| 파일 | 역할 |
|---|---|
| `compose.yml` | 운영 구성. api·web 이미지는 GHCR에서 받는다 |
| `compose.build.yml` | 로컬 확인용. 소스로 빌드한다 (7장) |
| `nginx/default.conf` | `/api/*`·`/*` 분기, 접속 기록 형식 |
| `.env.example` | `deploy/.env` 키 목록 (5장) |
| `backup.sh` | DB 덤프, NAS 30개 보관 + R2 사본 (4장) |
| `scripts/import-roster.sh` | 명부 CSV 일괄 등록 (비상용. 평소엔 관리자 웹 `/admin/roster`) |

`master`에 푸시하면 `.github/workflows/deploy.yml`이 이미지를 만들어 GHCR에 올리고, SSH로 NAS에 `deploy/`를 복사한 뒤 `compose pull && up` 한다.

## 1. 처음 배포

### 1-1. NAS 준비 (k-drinker·lottery-picker와 같은 배포 계정이면 이미 되어 있다)

1. DSM → 제어판 → 터미널 및 SNMP → SSH 활성화 (포트 변경 권장).
2. 배포 계정 `~/.ssh/authorized_keys`에 배포용 공개키 등록.
3. Synology는 `docker.sock`이 root 전용이라 sudo가 필요하다.
   ```sh
   sudo sh -c 'echo "<배포계정> ALL=(root) NOPASSWD: /usr/local/bin/docker" > /etc/sudoers.d/<배포계정> && chmod 440 /etc/sudoers.d/<배포계정>'
   ssh <배포계정>@NAS 'sudo -n /usr/local/bin/docker ps'   # 확인
   ```
4. GHCR 로그인 (워크플로가 만든 패키지는 처음에 비공개다). 비밀번호 프롬프트에 `read:packages` 권한 PAT를 넣는다. `-p`로 넘기면 셸 기록에 남는다.
   ```sh
   sudo docker login ghcr.io -u withbbang
   ```

### 1-2. 배포 폴더와 `deploy/.env`

```sh
# NAS
sudo mkdir -p /volume1/docker/theclimbingnight/deploy
sudo chown <배포계정> /volume1/docker/theclimbingnight -R
```

Mac에서 `deploy/.env.example`을 NAS의 `/volume1/docker/theclimbingnight/deploy/.env`로 복사하고 값을 채운다 (5장 표). 권한은 `chmod 600`.

- `JWT_SECRET`: `openssl rand -base64 48`
- `MYSQL_ROOT_PASSWORD`, `DB_PASSWORD`: `openssl rand -base64 24` (서로 다르게)
- `CLOUDFLARE_TUNNEL_TOKEN`, `PUBLIC_HOST`: 2장

### 1-3. GitHub 설정

저장소 Settings → Secrets and variables → Actions.

| 종류 | 이름 | 값 |
|---|---|---|
| Repository secret | `NAS_HOST` | NAS 주소 |
| Repository secret | `NAS_SSH_PORT` | SSH 포트 |
| Repository secret | `NAS_SSH_USER` | 배포 계정 |
| Repository secret | `NAS_SSH_KEY` | 배포용 개인키 전체 |
| Repository variable (선택) | `NAS_DEPLOY_DIR` | 비우면 `/volume1/docker/theclimbingnight` |

Environment secret은 이 워크플로가 읽지 않는다. Repository secret에 넣는다.

### 1-4. 첫 실행

`master`에 푸시하거나 Actions → deploy → Run workflow. 첫 실행은 HDD에서 MySQL 초기화(최대 수 분) → api(Flyway 마이그레이션) → web 순서로 뜬다. 워크플로는 api가 healthy가 될 때까지 5분 기다린다.

### 1-5. 기동 확인

```sh
# NAS
cd /volume1/docker/theclimbingnight
sudo docker compose -f deploy/compose.yml --env-file deploy/.env ps
sudo docker compose -f deploy/compose.yml --env-file deploy/.env logs api | grep '격리 수준'   # "MySQL 격리 수준 확인: READ-COMMITTED"
curl -fsS https://<PUBLIC_HOST>/api/v1/health                                           # {"success":true,"data":{"status":"UP"}}
```

격리 수준이 다르면 api가 기동하지 않고 그 값을 로그에 남긴다 (`DatabaseSettingsCheck`).

DM 실시간 연결(WebSocket)도 확인한다.

- Cloudflare 대시보드 → 도메인 → Network → **WebSockets가 켜져 있는지** 본다. 꺼져 있으면 앱은 연결하지 못하고 느린 조회(방 10초, 목록·배지 30초)로만 받는다.
- `wss://<PUBLIC_HOST>/api/v1/dm/ws`까지 업그레이드가 통하는지 본다. 엉터리 티켓이면 API가 401을, 로그인한 앱에서 받은 티켓(`POST /api/v1/dm/ws-tickets`, 30초·일회용)이면 `101 Switching Protocols`를 돌려준다.

```sh
curl -sS -o /dev/null -w '%{http_code}\n' --http1.1 \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  'https://<PUBLIC_HOST>/api/v1/dm/ws?ticket=x'                                             # 401
```

티켓을 넣어 101이 나오면 `--max-time 3`으로 끊는다(연결이 열린 채로 기다리므로). 앱에서는 DM 화면을 연 채로 상대가 보낸 메시지가 바로 뜨는지로 확인한다.

### 1-6. 관리자 웹

- 주소는 `https://<PUBLIC_HOST>/admin`이다. 새 컨테이너·환경변수는 없다(web 컨테이너 `mem_limit: 256m` 그대로).
- **api는 반드시 `SPRING_PROFILES_ACTIVE=prod`(워커는 `prod,worker`)로 띄운다.** 기본 프로필은 `local`이라, 빠뜨리면 쿠키 `Secure`가 꺼진다. 개발용 로그인 코드 발급(`POST /api/v1/dev/web-login-codes`, `DevWebLoginCodeController`)은 local 프로필과 `app.admin-web.dev-login-enabled=true`가 둘 다 있어야 뜨는데, 이 값은 `application-local.yml`에만 있고(기본 `false`) 환경변수로 받지 않는다. 운영 이미지에서 켜지 않는다. `compose.yml`은 이미 `prod`로 두었으니 바꾸지 않는다.
- 첫 ADMIN은 DB에서 직접 지정한다: `UPDATE users SET role = 'ADMIN' WHERE id = <회원 번호>;` (명부에 연결된 동호회원이어야 한다). 그 뒤 운영진은 관리자 웹 `/admin/admins`·`/admin/members`에서 지정·해제한다. 마지막 운영진은 강등·탈퇴가 막힌다.
- 로그인: 운영 앱(운영진 계정) → 마이 → 운영진 메뉴 → 웹 로그인에서 코드를 받아 PC의 `/admin/login`에 넣는다. 코드는 60초짜리이고 운영 앱에 로그인할 수 있어야 받는다. 개발용 코드 발급은 운영에 없다.
- 배포 뒤 확인(계획 05~08 관리자 웹 전체. 운영 앱 로그인이 되어야 코드를 받으니 8장에서 소셜 로그인 키를 채운 뒤에 한다):
  1. 코드 교환 응답의 `Set-Cookie: tcn_admin`에 `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api`가 있다.
  2. 우리 화면에서의 쓰기는 통과한다: `Origin: https://<PUBLIC_HOST>`와 `X-Admin-Web: 1`을 붙여 보낸 쿠키 인증 쓰기 요청(예: 관리자 웹에서 명부 메모 저장, `PATCH /api/v1/roster-members/{id}`)이 200이다.
  3. 다른 출처에서의 쓰기가 막힌다: `X-Admin-Web: 1`을 붙이고 Origin만 `https://evil.example`로 바꿔 보낸 쿠키 인증 POST·PUT·DELETE는 403 `AUTH_CSRF_REJECTED`.
  4. 운영 DB에서 Flyway V17(`web_sessions`, `role_change_logs`)·V18(`users (role, status)` 색인)이 `validate`를 통과해 api가 기동했다.
  5. `sudo docker stats --no-stream`에서 web이 256MB 안이다.
  6. `POST /api/v1/dev/web-login-codes`가 404다(prod 프로필 확인. local 프로필이어도 `dev-login-enabled`가 꺼져 있으면 404).
  7. 관리자 화면 첫 로드: `curl -sI https://<PUBLIC_HOST>/admin`의 HTML 응답에 `X-Robots-Tag: noindex`와 `Cache-Control: no-store`가 있다. 로그인 뒤 처리할 일 카드 세 개(승인 대기·문의·신고)와 최근 끝난 벙 링크가 각 화면으로 열린다(404 없음).
  8. 운영 화면(계획 08) 한 바퀴: 벙 목록·상세가 쿠키로 200(`GET /api/v1/meetups`, `GET /api/v1/meetups/{id}`), 공지·문의·신고·앱 설정 화면이 열린다. 운영 데이터에 쓰는 확인(벙 개설·공지 작성 등)은 하지 않거나 바로 되돌린다(공지 작성은 회원에게 푸시가 간다).
  9. 잠금 충돌(교착·잠금 대기 초과)은 500이 아니라 409 `COMMON_CONFLICT_RETRY`로 온다. api 로그에서 본다: `sudo docker compose -f deploy/compose.yml --env-file deploy/.env logs api | grep '잠금 충돌'`이 WARN 줄이고(공통 처리기가 409를 보낼 때 남김), 같은 때에 `처리되지 않은 예외` ERROR 줄이 없다. 충돌은 드무니 줄이 없으면 정상이다.
- 계획 08에서 새 환경변수·컨테이너는 없다(`compose.yml`·`.env.example`·`application.yml` 변경 없음).

## 2. Cloudflare Tunnel

1. 도메인을 사서 Cloudflare에 추가한다 (네임서버를 Cloudflare로).
2. Cloudflare 대시보드 → Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared.
3. 설치 화면의 `--token` 뒤 값을 `CLOUDFLARE_TUNNEL_TOKEN`에 넣는다. 설치 명령은 실행하지 않는다 (compose의 `cloudflared`가 대신한다).
4. Public Hostname 추가: 서브도메인(예: `api`) + 도메인, Service `HTTP` · `nginx:80`. 이 호스트 이름을 `PUBLIC_HOST`에 넣는다.
5. SSL/TLS → Edge Certificates → Always Use HTTPS 켜기.

무료 플랜은 요청 본문이 100MB로 제한된다. API는 1MB 넘는 본문을 받지 않으므로 지금은 영향이 없다 (2단계 미디어는 R2로 직접 올린다).

## 3. 다시 배포와 되돌리기

`master` 푸시면 끝이다. 문서(`*.md`, `docs/`)만 바뀐 푸시는 배포하지 않는다.

되돌릴 때는 NAS에서 `deploy/.env`의 `IMAGE_TAG`를 이전 커밋 SHA로 바꾸고:

```sh
sudo docker compose -f deploy/compose.yml --env-file deploy/.env up -d api web
```

DB 마이그레이션(Flyway)은 되돌리지 않는다. 스키마를 바꾼 배포를 되돌릴 때는 4장 백업에서 복구할지 먼저 판단한다.

## 4. 백업

`backup.sh`는 DB를 `backups/theclimbingnight-<시각>.sql.gz`로 남기고 최근 30개만 둔다. R2 키가 모두 있으면 같은 파일을 `s3://<R2_BACKUP_BUCKET>/db/`에도 올린다.

### R2 준비

1. Cloudflare → R2 → 버킷 생성 (비공개, 예: `theclimbingnight-backup`).
2. 버킷 Settings → Object lifecycle rules → `db/` 접두어, 30일 뒤 삭제.
3. R2 → Manage API tokens → 이 버킷에만 Object Read & Write 권한 토큰 → `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. 계정 ID는 `R2_ACCOUNT_ID`.

### 매일 자동 실행 (DSM 작업 스케줄러)

제어판 → 작업 스케줄러 → 생성 → 예약된 작업 → 사용자 정의 스크립트. 사용자 `root`, 매일 04:00.

```sh
bash /volume1/docker/theclimbingnight/deploy/backup.sh
```

### 복구

```sh
cd /volume1/docker/theclimbingnight
gunzip -c backups/theclimbingnight-<시각>.sql.gz | sudo docker compose -f deploy/compose.yml --env-file deploy/.env \
  exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$MYSQL_DATABASE"'
```

복구 전에 api를 멈춘다 (`stop api`). 복구 연습은 빈 MySQL 컨테이너에 먼저 해 본다.

## 5. 환경변수 (`deploy/.env`)

| 키 | 필수 | 설명 |
|---|---|---|
| `IMAGE_TAG` | — | 배포 워크플로가 커밋 SHA로 써 넣는다. 비우면 `latest` |
| `MYSQL_ROOT_PASSWORD` | 예 | MySQL root 비밀번호. 백업도 이 값을 쓴다 |
| `DB_USERNAME` | 예 | API가 쓰는 DB 사용자 (기본 `theclimbingnight`) |
| `DB_PASSWORD` | 예 | 위 사용자 비밀번호 |
| `JWT_SECRET` | 예 | 액세스 토큰 서명 키. 32바이트 이상. 바꾸면 모두 다시 로그인 |
| `KAKAO_APP_ID` | 출시 전 | 카카오 앱 ID. 비면 카카오 로그인이 모두 거부된다 |
| `GOOGLE_CLIENT_IDS` | 출시 전 | 구글 OAuth 클라이언트 ID들(쉼표). 웹·iOS·Android |
| `APPLE_AUDIENCES` | 출시 전 | Apple ID 토큰 aud. `com.theclimbingnight.app` |
| `APPLE_CLIENT_ID` | — | Apple 토큰 폐기용 client_id. 기본 `com.theclimbingnight.app` |
| `APPLE_TEAM_ID` | 출시 전 | Apple Developer 팀 ID |
| `APPLE_KEY_ID` | 출시 전 | Sign in with Apple 키 ID |
| `APPLE_PRIVATE_KEY` | 출시 전 | 그 키의 `.p8` 내용. 한 줄로 넣고 줄바꿈은 `\n`. 셋 중 하나라도 비면 탈퇴 때 Apple 토큰을 폐기하지 않는다 (심사 거절 사유) |
| `EXPO_ACCESS_TOKEN` | 출시 전 | Expo 푸시 액세스 토큰 (8장 Enhanced push security) |
| `CLOUDFLARE_TUNNEL_TOKEN` | 예 | 2장 |
| `PUBLIC_HOST` | 예 | 터널 Public Hostname. 배포 확인과 문서에 쓴다 |
| `R2_ACCOUNT_ID` 외 3개 | — | 4장. 비우면 백업을 NAS에만 둔다. `R2_ACCOUNT_ID`는 사진 피드도 같이 쓴다 |
| `R2_MEDIA_ACCESS_KEY_ID`, `R2_MEDIA_SECRET_ACCESS_KEY` | 출시 전 | 사진 피드용 R2 API 토큰 (8장). 두 버킷 Object Read & Write만 |
| `R2_MEDIA_INCOMING_BUCKET`, `R2_MEDIA_PUBLIC_BUCKET` | 출시 전 | 비공개 업로드·격리 버킷, 공개 사진 버킷 이름. 다섯 개(계정 ID 포함)와 `MEDIA_PUBLIC_BASE_URL` 중 하나라도 비면 사진 올리기는 `MEDIA_UNAVAILABLE` |
| `MEDIA_PUBLIC_BASE_URL` | 출시 전 | 공개 버킷의 커스텀 도메인 (예: `https://media.<도메인>`). 응답의 사진 URL 앞부분 |
| `MEDIA_ORIGINALS_HOST_DIR` | 예 | 워커 전용, compose 전용 키. NAS의 원본 사진 폴더 (예: `/volume1/docker/theclimbingnight/media/originals`). 컨테이너 안 `/media/originals`로 마운트되고 앱은 `MEDIA_ORIGINALS_DIR`(기본 같은 값)로 읽는다 |
| `MEDIA_WORK_HOST_DIR` | 예 | 워커 전용, compose 전용 키(Spring이 읽지 않아 `application.yml`·`apps/api/.env.example`은 그대로). 영상 변환 임시 폴더 (예: `/volume1/docker/theclimbingnight/media/work`). 컨테이너 안 `/media/work`로 마운트되고 `java.io.tmpdir`도 여기다. 워커는 그 아래 전용 폴더 `theclimbingnight-media`를 (없으면) 만들어 쓰고, 뜰 때 그 안의 `media-*` 찌꺼기만 지운다. 10001:10001 소유 (8장) |
| `DRI_RENDER_GID` | 예 | 워커 전용, compose 전용 키. NAS `/dev/dri/renderD128`의 그룹 gid. `ls -ln /dev/dri/renderD128`의 네 번째 칸 (8장) |
| `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_CACHE_PURGE_TOKEN` | 출시 전 | 워커 전용. 숨긴 사진의 CDN 캐시 비우기. 하나라도 비면 비우지 않는다 |

API·워커 환경변수를 추가하면 `apps/api/src/main/resources/application.yml`, `apps/api/.env.example`, 이 표, `.env.example`, `compose.yml`의 api·worker `environment`를 함께 고친다.

## 6. 메모리

| 컨테이너 | mem_limit | 로컬 실측 (기동 직후) |
|---|---|---|
| nginx | 32m | 8MiB |
| api | 768m | 411MiB (`-Xmx512m`) |
| worker | 768m | — (`-Xmx256m`, ffmpeg·VAAPI 드라이버 포함. 작업 폴더는 디스크이며 tmpfs는 메모리 한도에 잡혀 쓰지 않는다) |
| web | 256m | 41MiB |
| mysql | 512m | 285MiB (`innodb-buffer-pool-size=128M`) |
| cloudflared | 64m | — |
| 합계 상한 | 약 2.35GB | |

영상 워커 실측(배포 뒤 3분 세로 영상 3개짜리 글을 올려 적는다):

| 항목 | 값 |
|---|---|
| 처리에 쓰인 인코더(VAAPI 드라이버 / 소프트웨어) | [실측 전] |
| 3분 세로 영상 3개 글의 처리 시간 | [실측 전] |
| worker `docker stats` 최대 메모리 | [실측 전] |
| 작업 폴더 최대 사용량 | [실측 전] |

NAS 여유는 약 4.4GB(2026-11-23 실측)다. 다른 프로젝트와 같이 쓰므로 한도를 올리기 전에 `free -m`을 확인한다.

## 7. 로컬에서 같은 구성 확인 (개발용)

저장소 밖(예: 임시 폴더)에 `deploy/.env.example`을 복사해 더미 값을 채운 파일을 만들고:

```sh
docker compose -p tcn-local -f deploy/compose.yml -f deploy/compose.build.yml --env-file <임시 파일> \
  up -d --build --wait mysql api worker web nginx
docker exec tcn-local-nginx-1 wget -qO- http://127.0.0.1/api/v1/health
docker compose -p tcn-local -f deploy/compose.yml -f deploy/compose.build.yml --env-file <임시 파일> down -v --rmi local
```

Apple Silicon Mac에서는 워커 이미지를 `linux/amd64`로 빌드해야 한다(Intel VA 드라이버 패키지가 amd64 전용). Docker Desktop에는 `/dev/dri/renderD128`도 없으니, 로컬 확인에서는 워커의 `devices`·`group_add`를 비우는 덮어쓰기 파일(저장소 밖, 예: 임시 폴더의 `compose.local-worker.yml`)을 마지막에 겹친다. `DRI_RENDER_GID`는 `:?` 검사만 통과하면 되니 임시 파일에 아무 숫자나 넣는다.

```yaml
services:
  worker:
    platform: linux/amd64
    devices: !reset []
    group_add: !reset []
```

```sh
docker compose -p tcn-local -f deploy/compose.yml -f deploy/compose.build.yml -f <덮어쓰기 파일> --env-file <임시 파일> \
  up -d --build --wait mysql api worker web nginx
```

`!reset`은 Docker Compose v2.24 이상에서 쓸 수 있다(v2.31로 `config` 확인). 이때 VAAPI는 없으니 워커는 소프트웨어 인코딩으로 동작한다.

cloudflared는 실제 터널 토큰이 있어야 하므로 로컬에서는 띄우지 않는다. nginx 안에서 `localhost`는 IPv6로 풀려 거부되니 `127.0.0.1`을 쓴다.

2026-11-26 로컬 MySQL 8.4(prod 프로필)에서 확인한 것:

- 기동 로그 `MySQL 격리 수준 확인: READ-COMMITTED`.
- `push_tokens`에 대소문자만 다른 토큰 두 개가 따로 저장된다 (ascii_bin).
- 운영진 문의 목록을 상태 필터 없이(`status` null) 조회하면 200.
- nginx가 `/api/*`와 `/app/*`를 나누고, 접속 기록에 쿼리스트링이 남지 않는다.
- `backup.sh`가 덤프를 만들고, R2 키가 없으면 업로드를 건너뛴다.
- api `stop`이 graceful 종료로 1초 안에 끝난다.

## 8. 출시 전 외부 설정 (직접 할 일)

코드로 할 수 없는 설정이다. 끝낸 항목은 `deploy/.env`나 EAS 환경변수에 값을 넣는다.

- [ ] **도메인·터널**: 도메인 구매 → Cloudflare 연결 → 터널 생성, `PUBLIC_HOST` 결정 (2장).
- [ ] **Apple Developer**
  - Identifiers에서 `com.theclimbingnight.app`에 Sign in with Apple 켜기.
  - Keys → 새 키에 Sign in with Apple 체크 → `.p8` 내려받기 (한 번만 받을 수 있다). `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`.
  - `APPLE_AUDIENCES=com.theclimbingnight.app`.
- EAS Android 업로드 키(2026-12-07 생성, 지문은 비밀값이 아님. Play 앱 서명 키 지문은 Play Console에서 따로 받아 함께 등록한다):
  - SHA-1 `FE:11:E3:2F:F7:96:35:50:1E:F1:D1:93:93:CB:43:3B:E0:CE:28:3E` (카카오 키 해시 `/hHjL/eWNVAe8dGTk8tDO+DOKD4=`)
  - SHA-256 `EC:85:53:F4:D3:1B:B0:F2:DE:CD:A7:05:1C:B1:73:FC:94:7F:D4:11:C7:28:FF:87:AE:AD:E5:84:F4:15:03:D2`
- [ ] **카카오**: 내 애플리케이션 → 플랫폼에 iOS 번들 ID, Android 패키지 `com.theclimbingnight.app`과 **스토어 서명 키 해시** 등록. 해시는 `pnpm dlx eas-cli credentials`에서 본 Android 키스토어 SHA-1을 base64로 바꾼 값. `KAKAO_APP_ID`.
  - 2026-12-07: 앱 `벽헤는밤`(ID `1683111` → `KAKAO_APP_ID`) 생성, 네이티브 앱 키에 패키지·번들 ID와 키 해시 두 개(EAS 업로드 키, 로컬 개발용 debug 키 `Xo8WBi6jzSxKDVR4drqm84yr9iU=`) 등록, 카카오 로그인 ON. 동의항목은 없음(회원번호만 씀). NAS 배포 환경 파일에 `KAKAO_APP_ID` 넣음(2026-12-08). 남은 것: Play Console이 생기면 앱 서명 키 해시 추가.
  - 연결 해제 웹훅은 설정하지 않았다(API에 받는 곳이 없음). 카카오 계정 쪽에서 연결을 끊은 회원 처리를 넣을지는 따로 정한다.
- [ ] **구글**: Google Cloud 콘솔에 Android OAuth 클라이언트(스토어 서명 SHA-1)와 iOS 클라이언트 추가. `GOOGLE_CLIENT_IDS`에 웹·iOS·Android ID를 쉼표로. Play가 앱을 다시 서명하므로 Play Console의 앱 서명 키 SHA-1도 등록한다.
  - 2026-12-08: Google Cloud 프로젝트 `theclimbingnight`(개발자 계정 소유) 생성, 동의 화면(외부, 앱 이름 `벽헤는밤`) 구성. 클라이언트 세 개를 만들었다.
    - 웹 `1070335364133-q6o0hvguie4birla855cvel7j9bdnkik.apps.googleusercontent.com` → EAS `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
    - iOS `1070335364133-4uhen6bpbmcnv44oumg2gmeqptil0mi9.apps.googleusercontent.com` → EAS `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`
    - Android `1070335364133-k4suiff391f0tpo8d5d7b4drro11aun7.apps.googleusercontent.com` (EAS 업로드 키 SHA-1). Play Console이 생기면 앱 서명 키 SHA-1로 Android 클라이언트를 하나 더 만든다.
  - NAS 배포 환경 파일의 `GOOGLE_CLIENT_IDS`에 위 세 ID를 넣음(2026-12-08). 동의 화면이 "테스트" 상태라 테스트 사용자로 등록한 계정만 로그인된다. 출시 전에 Google 인증 플랫폼 → 대상에서 **앱 게시**를 눌러 프로덕션으로 바꾼다.
- [ ] **네이버**: 개발자 센터 → 애플리케이션 → 서비스 환경에 iOS URL Scheme(`theclimbingnightnaver`)·번들 ID, Android 패키지 등록.
  - 2026-12-07: 애플리케이션 `벽헤는밤`(Client ID `dAXxWLU_XQFlOhqsSfgJ`) 등록. 제공 정보는 고르지 않음(회원 ID만 씀). Android 패키지·iOS URL Scheme 등록, 다운로드 URL은 임시로 운영 웹 주소 → 출시 뒤 스토어 주소로 바꾼다. EAS에 `EXPO_PUBLIC_NAVER_CLIENT_ID`·`EXPO_PUBLIC_NAVER_CLIENT_SECRET`(sensitive) 세 환경 모두 등록함.
  - 네이버 로그인은 **검수를 통과해야** 일반 회원이 쓸 수 있다. 그 전에는 멤버관리에 등록한 네이버 계정만 로그인된다. 검수는 앱 출시 준비가 되면 "네이버 로그인 검수상태" 탭에서 요청한다.
- [ ] **Expo·푸시**
  - [x] expo.dev 조직 `theclimbingnight`에 프로젝트 생성(2026-12-07). owner·projectId는 `apps/mobile/app.config.ts`에 고정한다(CLI가 프로젝트를 찾기 전에 EAS 환경변수를 못 읽으므로 환경변수로 두지 않는다).
  - 계정 설정(expo.dev → theclimbingnight → Settings → Access tokens)에서 Robot user를 만들어 토큰 발급 → NAS `EXPO_ACCESS_TOKEN` → `docker compose up -d api` 뒤 같은 페이지 Additional settings의 **Enhanced security for push notifications** 켜기. 켠 뒤에는 토큰 없는 발송이 거부된다.
    - 2026-12-08: Robot user `api-push`(Developer) 토큰 `nas-api-push`를 NAS `EXPO_ACCESS_TOKEN`에 넣고 api 재생성, Enhanced security 켬. 토큰을 바꿀 때는 새 토큰을 NAS에 넣고 `up -d api`한 뒤 옛 토큰을 지운다.
  - Credentials → Android → FCM V1 서비스 계정 키 업로드. `google-services.json`은 EAS 파일 환경변수 `GOOGLE_SERVICES_JSON`으로.
    - 2026-12-08: GCP 프로젝트 `theclimbingnight`에 Firebase 추가(애널리틱스 끔), Android 앱 `com.theclimbingnight.app` 등록, `google-services.json`을 EAS `GOOGLE_SERVICES_JSON`(파일, sensitive, 세 환경)으로 올림. FCM V1 서비스 계정 키(firebase-adminsdk-fbsvc)를 EAS Credentials에 올림.
  - iOS 푸시 키는 첫 `eas build` 때 함께 만든다.
- [ ] **EAS `production` 환경변수** (`pnpm dlx eas-cli env:create --environment production`)
  - `EXPO_PUBLIC_API_URL=https://<PUBLIC_HOST>` (`EXPO_PUBLIC_WEB_URL`은 비움 — 같은 주소). 2026-12-07 등록함. `EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY`도 production·preview·development에 등록함
  - `EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY`, `EXPO_PUBLIC_NAVER_CLIENT_ID`, `EXPO_PUBLIC_NAVER_CLIENT_SECRET`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `GOOGLE_SERVICES_JSON`
- [ ] **사진 피드 (R2·NAS)**
  - R2 버킷 두 개: `media-incoming`(비공개)과 `media-public`. `media-incoming`에는 수명 주기 규칙으로 `uploads/` 접두사 객체를 1일 뒤 삭제 (`quarantine/`에는 규칙을 걸지 않는다). `dm/` 접두사에는 수명 주기 규칙을 걸지 않는다(DM 사진 변환본). 이름을 바꿨다면 `R2_MEDIA_INCOMING_BUCKET`, `R2_MEDIA_PUBLIC_BUCKET`에 그대로 넣는다.
  - `media-public`에 커스텀 도메인 `media.<도메인>` 연결 (Settings → Custom Domains). `MEDIA_PUBLIC_BASE_URL=https://media.<도메인>`. `r2.dev` 공개 주소는 켜지 않는다.
  - R2 API 토큰: 위 두 버킷에만 Object Read & Write → `R2_MEDIA_ACCESS_KEY_ID`, `R2_MEDIA_SECRET_ACCESS_KEY`. 계정 ID는 기존 `R2_ACCOUNT_ID`.
  - Cloudflare API 토큰(My Profile → API Tokens): 해당 Zone의 Cache Purge 권한만 → `CLOUDFLARE_CACHE_PURGE_TOKEN`, Zone ID(도메인 Overview 오른쪽)는 `CLOUDFLARE_ZONE_ID`.
  - NAS 원본 폴더: `mkdir -p /volume1/docker/theclimbingnight/media/originals` 후 컨테이너 `app` 사용자(uid·gid `10001`, Dockerfile에 고정)가 쓸 수 있게 `chown -R 10001:10001 /volume1/docker/theclimbingnight/media/originals` 한다. 경로를 `MEDIA_ORIGINALS_HOST_DIR`에 넣는다. 이 폴더는 원본 보관소이니 DB 백업과 별도로 백업한다.
- [ ] **영상 (VAAPI·작업 폴더)**
  - **다음 `master` 배포 전에 먼저** NAS의 배포용 환경 파일에 `MEDIA_WORK_HOST_DIR`·`DRI_RENDER_GID`를 넣고 작업 폴더를 만들어 chown 해 둔다. 키가 비어 있으면 compose 사전 점검(`${...:?}`)에서 실패한다. 값은 있는데 작업 폴더 소유자가 `10001:10001`이 아니면(폴더가 없어 Docker가 root 소유로 만든 경우 포함) 사전 점검은 통과하고 워커가 작업 폴더 안에 전용 폴더(`theclimbingnight-media`)를 만들지 못해 기동에 실패한다(사진 처리도 멈춘다). 그러니 mkdir과 `chown 10001:10001`을 먼저 한다.
  - 작업 폴더: `mkdir -p /volume1/docker/theclimbingnight/media/work` 후 `chown -R 10001:10001 /volume1/docker/theclimbingnight/media/work`. 경로를 `MEDIA_WORK_HOST_DIR`에 넣는다. 워커가 그 아래 `theclimbingnight-media`를 만들어 쓰니 하위 폴더는 직접 만들지 않아도 된다. 임시 파일뿐이라 백업하지 않는다.
  - render 그룹 gid: NAS에서 `ls -ln /dev/dri/renderD128`의 네 번째 칸 숫자를 `DRI_RENDER_GID`에 넣는다. 장치가 없으면 `/dev/dri`가 보이는지 먼저 확인한다 (Synology는 모듈이 안 올라와 있으면 root로 `modprobe i915`).
  - 배포 뒤 `sudo docker exec <worker 컨테이너> vainfo`에 `VAProfileH264Main : VAEntrypointEncSlice`가 보이는지 확인한다. 안 보이면 워커가 소프트웨어 인코딩으로 동작한다.
  - 배포 뒤 DM에서 사진 한 장을 보내 `media-incoming`에 `dm/` 객체 두 개(`l.webp`·`s.webp`)가 생기고 NAS 원본 폴더에 `dm/yyyy/MM/{id}.jpg`가 생겼는지 확인한다.
  - Cloudflare R2 사용량 알림: Notifications → R2 저장 용량 50GB 도달 시 알림을 만든다.
- [ ] **스토어 등록 주소**
  - 개인정보처리방침: `https://<PUBLIC_HOST>/app/privacy`
  - 계정 삭제 안내(Google Play 데이터 보안): `https://<PUBLIC_HOST>/app/privacy#account-deletion`
- [ ] **심사용 계정**: 심사자가 쓸 MEMBER 계정을 만들어 두고 로그인 방법을 심사 메모에 적는다 (카카오만으로는 심사자가 못 들어올 수 있다).
- [ ] **문안**: `docs/content-todo.md`의 `[확인 필요]`를 모두 채운다. 남아 있으면 `/release`가 멈춘다.

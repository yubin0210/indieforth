# IndieForth · 인디포스

바이브코딩으로 1인 개발과 창업을 시작한 사람들이 고민과 경험을 나누고, 서로의 서비스를 응원하는 커뮤니티입니다. 누구나 글을 읽을 수 있고, 닉네임과 비밀번호로 가입하면 글과 댓글을 남길 수 있습니다.

- **메이커 라운지** — 1인 개발·출시기, 질문, 피드백, 운영·성장 이야기
- **서비스** — 웹·앱·오픈소스 소개, 대표 이미지, 체험·저장소 링크
- **AI 소식** — 모델·도구·읽을거리 공유, 원문 링크와 회원 답글

## 참여 방법

- **서비스 올리기** — 사용 환경과 공개 단계를 선택하고 체험 링크를 공유합니다. 회원은 응원과 유형별 피드백을 남길 수 있고, 제작자는 반영한 피드백을 표시할 수 있습니다.
- **리뷰·테스트 모집** — 서비스 상세에서 해볼 일과 정원을 정해 모집합니다. 참여자는 완료와 소감을 기록하고, 리뷰 모집에 참여할 때 내 서비스를 연결해 맞리뷰를 요청할 수 있습니다. 모집과 완료 인원은 공개되며, 소감은 작성한 회원과 제작자, 운영자가 볼 수 있습니다.
- **이번 주 해결할 일** — 라운지 글에 도움받고 싶은 질문을 적습니다. 동료가 남긴 제안 중 실행할 내용을 고르고, 같은 글에 결과를 공개합니다. 내 서비스에 글을 연결하면 해당 서비스의 개발 기록에서도 찾을 수 있습니다.
- **프로필과 알림** — 프로필을 공개하면 다른 메이커가 팔로우할 수 있습니다. 계정 메뉴에서 팔로우한 메이커의 새 글과 댓글·제안·모집 알림을 확인합니다.

## 로컬 실행

Node.js 24 LTS와 운영자 비밀번호 파일이 필요합니다. 운영자 닉네임의 기본값은 `운영자`입니다. 비밀번호는 10~128자로 정해 파일에 한 줄로 저장합니다.

```sh
ADMIN_PASSWORD_FILE=/absolute/path/to/admin-password npm run operator -- init
npm start
```

브라우저에서 [http://127.0.0.1:3000](http://127.0.0.1:3000)을 열면 빈 커뮤니티로 시작합니다. 상단의 **회원가입**에서 계정을 만들 수 있습니다. 통합 테스트는 `npm test`로 실행합니다.

## 정식 운영 배포

도메인을 연결한 Linux 서버에 Docker Compose로 배포합니다. 기본 구성은 Node.js 인스턴스 한 개, SQLite 영구 볼륨, HTTPS를 처리하는 Caddy입니다. DNS가 서버를 가리키고 공개 인증서 발급과 접속에 필요한 80·443 포트를 열어야 합니다. [Caddy 자동 HTTPS 문서](https://caddyserver.com/docs/automatic-https)

1. `.env.example`을 `.env`로 복사합니다. `PUBLIC_HOST`에 실제 도메인, `OPERATOR_NAME`에 운영 주체, `SUPPORT_EMAIL`에 실제 문의 주소를 입력합니다.
2. 기본 경로인 `./secrets/admin-password`에 운영자 비밀번호를 저장하거나, `ADMIN_PASSWORD_SECRET_PATH`에 서버 내 비밀 파일 경로를 지정합니다. 부모 디렉터리는 운영 계정으로 접근을 제한하고 파일은 컨테이너의 Node 계정인 UID 1000이 읽을 수 있게 설정합니다. [Docker Compose 비밀 관리 문서](https://docs.docker.com/compose/how-tos/use-secrets/)
3. 운영 볼륨을 초기화하고 앱을 실행합니다.

```sh
docker compose --profile ops config --quiet
docker compose run --rm --no-deps --build operator init
docker compose up -d --wait
curl --fail --show-error "https://${PUBLIC_HOST}/healthz"
```

마지막 명령의 `PUBLIC_HOST`는 실제 도메인으로 바꾸세요. 초기화 명령을 다시 실행해도 운영자 비밀번호와 게시 데이터는 유지됩니다. 앱은 초기화된 DB에서 실행되며 시작할 때 비밀번호 파일을 읽지 않습니다. 운영자 로그인 후 **내 글과 계정**에서 복구 코드를 발급합니다. 공개 가입은 `/signup`에서 가능합니다. 운영자가 직접 안내할 때는 **초대 및 운영**에서 일회용 링크를 만들 수 있습니다. 링크의 유효기간은 7일입니다.

기존 초대 운영 DB는 동일한 영구 볼륨에서 열면 현재 스키마로 전환됩니다. 기존 글·계정·링크는 보존됩니다. 업데이트 전에 백업하고, 새 코드에서 아래 명령으로 이미지를 다시 빌드한 뒤 상태를 확인합니다. DB 스키마까지 이전 시점으로 돌아가야 할 때는 해당 버전과 함께 업데이트 전 백업을 복원합니다.

```sh
./ops/backup.sh
docker compose up -d --build --wait
docker compose ps
```

| 환경 변수 | 용도 |
| --- | --- |
| `PUBLIC_HOST` | Compose에 지정하는 실제 도메인 |
| `OPERATOR_NAME`, `SUPPORT_EMAIL` | 사이트에 표시되는 운영 주체와 문의처 |
| `ADMIN_NAME`, `ADMIN_PASSWORD_SECRET_PATH` | 초기화와 재설정에 사용하는 운영자 닉네임과 호스트의 비밀 파일 경로 |
| `PUBLIC_INDEX` | 실제 콘텐츠를 게시한 뒤 검색엔진에 노출하려면 `1`로 설정하고 앱을 다시 띄움. 기본값은 `0` |

Compose 없이 실행하는 경우 `NODE_ENV=production`, `PUBLIC_ORIGIN=https://실제-도메인`, `OPERATOR_NAME`, `SUPPORT_EMAIL`, 영구 디스크의 `DATABASE_PATH`를 지정합니다. 초기화·재설정 명령에는 `ADMIN_NAME`과 `ADMIN_PASSWORD_FILE`을 지정합니다. 웹 서버의 기본 수신 주소는 `127.0.0.1:3000`이며 `HOST`와 `PORT`로 바꿀 수 있습니다. `PROXY_IP_HEADER`를 사용하는 경우 프록시가 해당 헤더를 덮어써야 하며 앱에 대한 직접 접속을 제한합니다.

## 운영

- **콘텐츠** — 첫 글은 실제 제작자와 운영자가 올립니다. 서비스 링크, AI 소식의 원문, 라운지의 개발 경험을 각 공간에 맞게 공유합니다.
- **신고** — 운영자는 신고 내용을 확인해 검토를 마치거나 콘텐츠를 숨길 수 있습니다. 게시글 숨김은 운영 화면에서 해제할 수 있습니다. 최근 30건의 운영 기록에서 초대 발급·취소, 신고 처리, 게시글·댓글 숨김, 게시글 복구를 확인합니다.
- **회원 계정** — 회원은 비밀번호 변경, 복구 코드 발급, 게시글 비공개 전환, 탈퇴를 할 수 있습니다. 복구 코드는 발급 직후 한 번 표시되며 재발급하거나 사용하면 기존 코드는 만료됩니다.
- **상태 점검** — 외부 HTTPS 모니터링에 `/healthz`를 사용합니다. 장애 시 `docker compose ps`와 `docker compose logs --tail=100 app proxy`를 확인합니다.
- **공개 전 확인** — 실제 문의 주소에서 메일을 수신할 수 있는지 확인하고, 운영 환경의 데이터 보존·삭제 기준을 개인정보 안내에 반영합니다.

### 운영자 비밀번호 재설정

서버의 비밀 파일에 새 비밀번호를 기록한 뒤 아래 명령을 실행합니다. 당시 사용 중인 운영자 계정의 세션과 복구 코드는 모두 만료됩니다.

```sh
docker compose run --rm --no-deps operator reset-password
```

Compose 없이 실행할 때는 운영 DB 경로와 `ADMIN_PASSWORD_FILE`을 지정해 `npm run operator -- reset-password`를 실행합니다.

### 백업과 복원

```sh
./ops/backup.sh
```

SQLite 온라인 백업과 무결성 확인을 마치면 `backups/`에 스냅샷 경로를 출력합니다. 첫 인수로 다른 저장 디렉터리를 지정할 수 있습니다. 스냅샷에는 회원과 게시 데이터가 들어 있으므로 접근을 제한한 서버 외부 보관소에 복사합니다. Compose 없이 실행할 때는 `node src/backup.js /path/to/community.sqlite`의 출력을 권한을 제한한 파일에 저장합니다.

복원할 때는 아래 예시처럼 새 Compose 프로젝트의 빈 볼륨에 먼저 넣고 확인합니다. `snapshot`의 값을 검증할 실제 백업 경로로, 프로젝트 이름은 사용 중이지 않은 이름으로 바꿉니다.

```sh
snapshot=/absolute/path/to/indieforth-backup.sqlite
export COMPOSE_PROJECT_NAME=indieforth-recovery
docker compose run --rm --no-deps -T --entrypoint node app src/operator.js restore < "$snapshot"
docker compose up -d --wait app
docker compose exec -T app node -e 'fetch("http://127.0.0.1:3000/healthz").then(r => { if (!r.ok) process.exitCode = 1 })'
```

복원 시 기존 로그인 세션, 복구 코드, 미사용 초대 링크는 만료됩니다. 계정과 게시 내용은 백업 시점으로 돌아갑니다. 백업 이후 운영자 비밀번호를 변경했다면 복원 프로젝트에서 재설정합니다.

운영 전환에서는 기존 프로젝트의 앱과 프록시를 중지하고 원래 볼륨을 보관합니다. 복원 프로젝트에서 `docker compose up -d --wait`를 실행한 뒤 HTTPS, 운영자 로그인, 최근 글과 댓글을 확인하고 이후 배포에도 복원 프로젝트 이름을 사용합니다. 새 프로젝트의 Caddy는 인증서를 다시 발급합니다. 설치 직후에 별도 환경에서 복원 연습을 하고, 운영 볼륨과 별도로 백업 보존 기간을 관리합니다.

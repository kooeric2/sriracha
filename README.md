# DRAGON GUILD - 무료 배포판 (Render + Neon PostgreSQL)

길드원은 닉네임과 개인 비밀번호로 로그인해 스펙을 입력/수정합니다. 관리자는 별도 비밀번호로 전체 조회, 검색, 수정, 삭제를 수행합니다. 비밀번호는 bcrypt 해시로 저장되며 세션과 스펙은 PostgreSQL에 저장됩니다.

## 1. Neon 데이터베이스 만들기

1. https://neon.tech 에 가입합니다.
2. New Project에서 프로젝트를 만들고 무료 플랜을 선택합니다.
3. 대시보드의 **Connect**에서 PostgreSQL 연결 문자열을 복사합니다. `postgresql://...` 형태입니다. `sslmode=require`가 포함된 URL을 사용합니다.
4. 이 문자열은 비밀입니다. GitHub에 올리거나 길드원에게 공유하지 마세요.

## 2. GitHub에 업로드

1. https://github.com 에서 새 **Private** 저장소 `dragon-guild`를 만듭니다.
2. ZIP 압축을 풀고 `dragon-guild` 폴더 **안의 파일들** (`server.js`, `package.json`, `public/`, `render.yaml` 등)을 저장소 최상위에 업로드합니다.
3. `.env`와 비밀번호, DB 연결 문자열은 업로드하지 마세요. `.env.example`은 예시이므로 업로드해도 됩니다.

## 3. Render 무료 웹 서비스 배포

1. https://dashboard.render.com 에서 **New > Web Service**를 선택합니다.
2. GitHub 저장소를 연결합니다.
3. **Free** 인스턴스, Runtime **Node**, Build Command `npm install`, Start Command `npm start`를 지정합니다.
4. Environment에 다음 값을 추가합니다.

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `1` |
| `DATABASE_URL` | Neon에서 복사한 PostgreSQL URL |
| `SESSION_SECRET` | 안전한 난수 32자 이상 (예: 터미널에서 `openssl rand -hex 32`) |
| `ADMIN_PASSWORD` | 12자 이상의 고유한 관리자 비밀번호 |

5. **Deploy Web Service**를 실행합니다. 성공하면 `https://...onrender.com` 주소가 생깁니다.
6. 관리자 비밀번호는 **Render Environment**에서만 설정하고, 길드원에게는 사이트 URL만 공유합니다.

`render.yaml`은 Render Blueprint 구성 참고용입니다. 수동 Web Service 배포를 권장합니다.

## 4. 배포 후 테스트

1. `/api/me`를 열면 `{"role":"guest"}`가 보이는지 확인합니다.
2. 길드원 등록 후 전투력과 드래곤을 저장하고 새로고침합니다.
3. 관리자 로그인으로 해당 길드원이 보이는지 확인합니다.
4. 다른 기기에서 같은 계정으로 로그인하여 데이터가 남아 있는지 확인합니다.

## 무료 운영 주의사항

- Render 무료 웹 서비스는 사용하지 않으면 잠들며 첫 접속 시 깨우는 데 시간이 걸릴 수 있습니다. 무료 사용량/정책은 변경될 수 있습니다.
- Neon 무료 DB는 용량/컴퓨팅/프로젝트 등 제한이 있습니다. 장기간 사용 시 무료 플랜 한도를 확인하세요.
- 두 서비스 모두 별도 가입이 필요합니다. 카드 등록 요구 여부와 무료 한도는 각 서비스의 최신 안내를 확인하세요.
- 서버가 재시작돼도 데이터와 로그인 세션은 Neon에 남지만, 정기 백업은 별도로 권장합니다.
- 과거 SQLite 버전에서 이미 입력한 데이터는 **자동 이전되지 않습니다**. 이 버전은 새 DB에서 시작합니다.
- 관리자 비밀번호를 바꿔도 기존 관리자 세션이 즉시 폐기되는 것은 아닙니다.
- IP 기반 로그인 시도 제한은 Render 인스턴스 재시작 시 초기화됩니다. 고위험 운영 환경에는 외부 제한 저장소가 필요합니다.

## 로컬 실행

Node.js 20 이상, `npm install`, `.env.example`을 `.env`로 복사한 뒤 실제 `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_PASSWORD`를 설정하고 `npm start`를 실행합니다. `http://localhost:3000` 접속. 로컬에서 `NODE_ENV=development`, `TRUST_PROXY=0`을 사용합니다.

## 보안 참고

- 서버에서 권한 검사, 세션 재발급, HttpOnly/Secure 쿠키, Origin 검사, bcrypt 해시, 매개변수화 SQL을 사용합니다.
- 관리자 계정의 별도 ID/2단계 인증, 비밀번호 재설정, 감사 로그는 아직 지원하지 않습니다.


## 3.0 스펙 입력 항목
- 닉네임은 가입한 계정 이름으로 관리합니다.
- 태양의 펜던트 +18 개수
- 체공방 젬 36, 38, 40, 42, 44 각각 개수
- 고점막, 단일막, 극막, 풀정 각각 개수
- 9.0 드래곤 속성별/유형별 분류 이름 및 보유 수 (분류 추가 가능)
- 잠식된 요르문간드 클리어 여부

기존 데이터베이스에는 `specs_json` 컬럼이 자동 추가됩니다. 기존 계정과 비밀번호는 유지되지만 이전 스펙 항목은 새 입력란으로 자동 변환되지 않습니다.

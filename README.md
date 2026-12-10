# White Christmas

크리스털 오너먼트에 메시지를 담아 하나의 트리를 함께 꾸미는 크리스마스 카드입니다.

## 로컬 실행

Node.js 22.13 이상과 해당 버전에 포함된 npm이 필요합니다.

```sh
npm ci
npm run dev
```

개발 서버의 기본 주소는 `http://localhost:3000`입니다. 별도 환경 변수 없이 실행하면 `.data/christmas.db`에 SQLite 데이터베이스가 생성됩니다. 동일한 서버로 접속하는 브라우저는 메시지를 공유하며, 파일을 유지하면 서버를 다시 실행해도 메시지가 남습니다.

```sh
npm run build
npm start
```

## 관리자 삭제 비밀번호

선택 사항인 `CHRISTMAS_ADMIN_PASSWORD_HASH`를 설정하면 관리자는 기존 삭제 창에서 관리자 비밀번호를 입력해 모든 오너먼트를 삭제할 수 있습니다. 작성자가 정한 삭제 비밀번호도 계속 사용할 수 있습니다.

Bash 터미널에서 아래 명령을 실행하면 입력이 화면에 표시되지 않으며, 결과로 해시만 출력됩니다. 기존 삭제 창에서 사용할 수 있도록 4~72자 범위로 입력합니다.

```bash
(
  set +x
  IFS= read -rs -p '관리자 비밀번호: ' christmas_password || exit 1
  printf '\n' >&2
  printf '%s' "$christmas_password" | node --input-type=module -e '
    import { randomBytes, scryptSync } from "node:crypto";
    import { readFileSync } from "node:fs";
    const password = readFileSync(0, "utf8");
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
    console.log(`scrypt-v1:${salt.toString("hex")}:${hash.toString("hex")}`);
  '
)
```

출력된 해시를 로컬의 `.env.local` 또는 Vercel 프로젝트 설정의 서버 환경변수 `CHRISTMAS_ADMIN_PASSWORD_HASH`에 넣습니다. 로컬에서는 서버를 재시작하고 Vercel에서는 다시 배포해 적용합니다.

## Neon PostgreSQL 및 Vercel

1. Neon에서 데이터베이스를 생성합니다. Vercel Production 빌드는 `DATABASE_URL`에 연결해 [db/schema.sql](db/schema.sql)을 자동 적용합니다. 로컬이나 Preview에서 Neon을 사용하려면 해당 데이터베이스에 Neon SQL Editor 또는 `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql`로 스키마를 먼저 적용합니다.
2. 로컬에서 Neon을 사용하려면 `.env.example`을 `.env.local`로 복사하고 `DATABASE_URL`에 Neon 연결 문자열을 입력한 뒤 서버를 다시 실행합니다.
3. Vercel에서 Next.js 프로젝트로 가져온 뒤 Node.js 22 이상을 설정합니다. 프로젝트 설정에서 사용할 환경에 `DATABASE_URL`을 등록합니다. 배포된 앱은 이 Neon 데이터베이스에서 메시지를 읽고 씁니다.
4. 공개 배포 전 같은 데이터베이스를 사용하는 브라우저 두 개에서 메시지 등록과 삭제를 확인합니다. 별도 Neon 브랜치를 쓰면 검토 중의 메시지가 운영 트리에 올라가지 않습니다.

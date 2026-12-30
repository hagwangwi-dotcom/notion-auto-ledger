# 노션 자동 가계부

아이폰 결제 알림을 단축어가 노션 표에 한 줄씩 쌓고, 웹앱이 그 표를 읽어 달력, 통계, 예산으로 보여준다. 사용자용 설명은 `README.md`에 있다.

## 꼭 지킬 것

1. **내가 "배포해"라고 하기 전에는 `main`에 올리지 않는다.** `main`에 올리면 웹앱(Cloudflare)과 안내 사이트(GitHub Pages)가 자동 배포될 수 있다. 직접 push뿐 아니라 PR 병합, `wrangler deploy`, 배포 워크플로 수동 실행도 마찬가지다. 작업은 다른 브랜치에서 한다.
2. **노션 토큰과 결제 내역은 서버에 저장하거나 로그로 남기지 않는다.** `app/worker.js`에 `console.log`, KV·D1 같은 저장소, 분석·오류 수집 도구를 넣지 않는다. `wrangler.jsonc`의 `observability`는 꺼 둔다.
   - **예외:** 노션 없이 쓰는 사람의 내역은 `app/box.js`에 **암호화해서만** 저장한다. 푸는 코드는 서버로 보내지 않고, 알림 원문은 저장하거나 로그로 남기지 않는다. 노션을 쓰는 사람의 토큰과 내역에는 이 예외를 쓰지 않는다.
   - **푸시 알림:** 노션 없이 쓰는 사람이 푸시를 켰을 때만 알림 받을 주소와 켜 둔 종류를 저장하고, 끄면 지운다. 푸시에는 금액, 가게 이름, 알림 원문을 넣지 않는다. 내용은 받은 기기가 내역을 풀어서 계산한다.
3. **공개 저장소다. 토큰과 실제 결제 알림 문구는 올리지 않는다.** 시험, 주석, 커밋 메시지, PR에도 지어낸 예시만 쓴다. 내가 대화에 실제 알림을 붙여넣어도 이름, 가게, 금액, 카드·계좌번호, 날짜를 모두 바꿔서 쓴다.
4. **단축어 서명은 Mac에서만 된다.** 단축어를 바꾸면 서명된 척하지 말고, 아래 '단축어를 바꿨을 때'의 명령을 나에게 알려준다.

## 폴더

| 위치 | 내용 |
| --- | --- |
| `app/public/` | 웹앱 화면. 여기 있는 파일은 모두 인터넷에 공개된다. |
| `app/public/parser.js` | 알림 문구에서 금액, 가맹점, 날짜, 돈의 방향, 잔액을 읽는 규칙 |
| `app/public/notion.js` | 노션 연결, 노션 값 변환, 설정 저장 |
| `app/public/calc.js` | 내역 읽기와 금액 계산. 화면과 푸시 알림이 함께 쓴다 |
| `app/public/seal.js` | 노션 없이 쓰는 내역을 잠그고 푸는 부분. 화면과 푸시 알림이 함께 쓴다 |
| `app/public/sw.js` | 푸시 알림을 받아 문구를 만드는 부분 |
| `app/public/app.js` | 화면 |
| `app/worker.js` | 웹앱의 노션 요청(`/api/*`)을 전달하는 서버 (Cloudflare Workers) |
| `app/box.js` | 노션 없이 쓰는 사람의 암호화된 내역을 보관하는 서버 (Durable Objects) |
| `app/push.js` | 푸시 알림을 암호화해서 보내는 부분 |
| `app/public/box.js` | 노션 없이 쓰기의 화면 쪽. 코드 만들기, 암호화, 서버 요청 |
| `wrangler.jsonc` | 웹앱 배포 설정 |
| `site/` | 설치 안내 사이트. `site/ledger.shortcut`은 서명된 공유용 단축어 |
| `tools/make_shortcut.py` | 서명 전 단축어 파일을 만드는 스크립트 |
| `tests/` | 시험. 배포되지 않는다. |

빌드 단계와 `package.json`이 없다. 파일이 그대로 배포된다.

## 시험과 실행

```bash
node --test tests/parser.test.mjs   # 알림 읽기 시험. parser.js를 바꾸면 꼭 실행
npx wrangler dev                    # 웹앱을 내 컴퓨터에서 열기
BOX_URL=http://localhost:8787 node --test tests/box.test.mjs   # 위를 켜 둔 채 실행. box.js를 바꾸면 꼭 실행
node --test tests/push.test.mjs     # 푸시 알림 시험. push.js, box.js, sw.js, calc.js를 바꾸면 꼭 실행
```

못 읽는 문구를 찾으면 지어낸 예시로 바꿔 `CASES`에 넣고 고친다. 당장 못 고치면 `todo`로 표시한다.

## 고칠 때 알아둘 것

- 알림은 아이폰에서 노션으로 바로 간다. `app/worker.js`는 웹앱에서 볼 때만 거친다.
- `parser.js`의 금액·가맹점 규칙은 노션 표의 수식(`읽은 금액`, `가맹점`)과 같다. 규칙을 바꾸면 노션 수식도 함께 맞춘다. 수식은 저장소에 없고, 공유용 템플릿과 내가 쓰는 가계부 두 곳에 있다. 이미 복제해 간 사람들의 표는 바뀌지 않는다.
- 노션 수식의 정규식은 `(a+)?`처럼 반복이 겹친 표현을 받지 않는다. 비공개 시험용 표에서 지어낸 예시로 먼저 확인한다.
- `분류` 수식에는 `parser.js`의 '교육', '주거·공과금' 자동 분류가 없고, 돈의 방향과 잔액은 웹앱에서만 읽는다.
- 노션 칸 이름(`알림 원문`, `금액 수정` 등)은 단축어, `notion.js`, `app.js`, 이미 복제해 간 사람들의 표가 함께 쓴다. 이름을 바꾸지 않는다.
- 칸을 추가할 때는 `notion.js`의 `TYPE`과 `NEED`에 넣고 `SCHEMA` 숫자를 올린다. 그래야 기존 사용자의 표에도 칸이 생긴다.
- `sw.js`에는 `fetch` 처리(화면 저장)를 넣지 않는다. 배포해도 옛 화면이 남을 수 있다.
- `worker.js`는 `ALLOW`에 적힌 노션 주소만 전달한다. 새 노션 요청이 필요할 때만 최소한으로 추가한다.
- `app/public/_headers`가 바깥 스크립트와 바깥 연결을 막는다. 외부 라이브러리나 CDN을 넣지 않는다.
- 노션에서 온 글자를 화면에 넣을 때는 `app.js`의 `esc()`를 거친다.
- 화면 문구는 쉬운 한국어 '~해요'체로 쓴다. 사용 설명은 앱 안(`app/public/index.html`의 `#tab-help`와 `#connect`)에 둔다. `site/index.html`에는 소개와 홈 화면 추가 방법만 둔다. 사용법이 바뀌면 앱 안 설명을, 소개나 설치가 바뀌면 `site/index.html`과 `README.md`를 고친다.

## 단축어를 바꿨을 때

`tools/make_shortcut.py`를 고친 뒤, 내가 Mac의 저장소 폴더에서 실행할 명령을 알려준다. 먼저 바뀐 브랜치를 받아야 한다는 것도 함께 알려준다.

```bash
python3 tools/make_shortcut.py
```

```bash
shortcuts sign -m anyone -i ledger-share.shortcut -o site/ledger.shortcut
```

노션 없이 쓰는 단축어는 알림 자동화까지 넣어 iCloud 링크로 공유한다. 바꾸면 아래로 서명해 Mac에서 연 뒤, 주소는 비워 둔 채 추가하라고 알려준다. 그다음 아이폰에서 알림 자동화와 `앱|제목|본문` 변수를 넣고 새 iCloud 링크를 받아 `app/public/box.js`의 `SHORTCUT`에 넣는다. 내 주소가 들어간 단축어의 링크는 쓰지 않는다.

```bash
shortcuts sign -m anyone -i ledger-box.shortcut -o ledger-box-signed.shortcut
```

`ledger-share.shortcut`은 서명 전 파일이라 올리지 않는다(`.gitignore`에 있음). 서명한 `site/ledger.shortcut`만 커밋한다. 아이폰에 설치한 단축어에는 토큰이 들어 있으니 내보내서 저장소에 넣지 않는다.

# 노션 자동 가계부

아이폰에 결제 알림이 오면 내 노션 가계부에 한 줄이 자동으로 쌓입니다. 쌓인 내역은 노션에서 바로 보거나, 웹앱에서 달력, 통계, 예산으로 볼 수 있습니다.

**설치 안내: https://hagwangwi-dotcom.github.io/notion-auto-ledger/**

웹앱: https://notion-auto-ledger.hagwangwi.workers.dev/

- iOS 27 이상 아이폰과 노션 계정이 필요합니다. 클로드 계정은 필요 없고, 모두 무료입니다.
- 결제 내역은 각자의 노션에만 저장됩니다.

## 어떻게 움직이나요

```
카드·은행 알림 → 아이폰 단축어 → 내 노션 표 ⇄ 웹앱
```

- **알림을 적을 때:** 아이폰이 노션으로 바로 보냅니다. 중간에 거치는 서버가 없습니다.
- **웹앱으로 볼 때:** 브라우저가 노션에 바로 연결할 수 없어서 `app/worker.js`가 요청을 전달합니다. 노션 토큰은 사용자의 기기에만 저장되고, 서버는 토큰과 내역을 저장하거나 기록하지 않습니다.
- **예산, 고정지출 같은 설정:** 가계부가 있는 노션 페이지 안의 '가계부 앱 설정' 페이지에 저장됩니다. 표가 페이지 안에 없으면 표에 같은 이름의 줄로 저장됩니다.

## 폴더

| 위치 | 내용 |
| --- | --- |
| `site/` | 설치 안내 사이트. `main`에 올리면 GitHub Pages로 자동 배포됩니다. |
| `app/public/` | 웹앱 화면 |
| `app/worker.js` | 웹앱과 노션 사이에서 요청을 전달하는 서버 (Cloudflare Workers) |
| `wrangler.jsonc` | 웹앱 배포 설정 |
| `tools/make_shortcut.py` | 공유용 단축어 파일을 만드는 스크립트 |

## 웹앱을 직접 배포하려면

1. Cloudflare 대시보드 → Workers & Pages → 만들기 → 이 저장소 연결
2. 설정은 바꾸지 않고 배포 (`wrangler.jsonc`를 그대로 씁니다)

그다음부터는 `main`에 올릴 때마다 자동으로 배포됩니다. 내 컴퓨터에서 시험할 때는 `npx wrangler dev`를 실행하세요.

## 단축어를 고쳤을 때

```bash
python3 tools/make_shortcut.py
shortcuts sign -m anyone -i ledger-share.shortcut -o site/ledger.shortcut   # Mac에서만 가능
```

## 주의

이미 설치한 단축어를 단축어 앱에서 공유하면 안 됩니다. 본인의 노션 토큰이 함께 넘어갑니다. 항상 안내 사이트 주소를 공유하세요.

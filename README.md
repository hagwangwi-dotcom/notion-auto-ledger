# 노션 자동 가계부

아이폰에 결제 알림이 오면 내 노션 가계부에 한 줄이 자동으로 쌓입니다.

**설치 안내: https://hagwangwi-dotcom.github.io/notion-auto-ledger/**

- iOS 27 이상 아이폰과 노션 계정이 필요합니다. 모두 무료입니다.
- 내역은 각자의 노션에만 저장됩니다. 중간에 거치는 서버가 없습니다.

## 폴더

| 위치 | 내용 |
| --- | --- |
| `site/` | 설치 안내 사이트. `main`에 올리면 GitHub Pages로 자동 배포됩니다. |
| `tools/make_shortcut.py` | 공유용 단축어 파일을 만드는 스크립트 |

## 단축어를 고쳤을 때

```bash
python3 tools/make_shortcut.py
shortcuts sign -m anyone -i ledger-share.shortcut -o site/ledger.shortcut   # Mac에서만 가능
```

## 주의

이미 설치한 단축어를 단축어 앱에서 공유하면 안 됩니다. 본인의 노션 토큰이 함께 넘어갑니다. 항상 이 저장소의 파일이나 안내 사이트를 공유하세요.

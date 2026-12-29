/* parser.js가 알림을 제대로 읽는지 확인한다. 실행: node --test tests/parser.test.mjs
   공개 저장소이므로 아래 알림은 모두 지어낸 것이다. 실제로 받은 알림 문구를 붙여넣지 않는다. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = fs.readFileSync(new URL("../app/public/parser.js", import.meta.url), "utf8");
const Parser = vm.runInNewContext(src + ";Parser", {});

const MADE = new Date(2026, 11, 28, 16, 41); // 노션에 기록된 시각: 2026-12-28 16:41
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();

/* [이름, 알림 원문, 기대값]. 기대값에 적은 항목만 비교한다. date를 안 적으면 기록 시각이어야 한다. */
const CASES = [
  // 카드 결제
  ["카드 문자 여러 줄", "[Web발신]\n신한카드(1234)승인 홍*동\n12,000원 일시불\n12/28 16:40\n스타벅스 강남점",
    { amount: 12000, merchant: "스타벅스 강남점", dir: "pay", ignored: false, cancel: false, date: at(2026, 12, 28, 16, 40) }],
  ["목록에 없는 카드 이름 뒤의 가게", "승인|예시카드 승인 4,500원 가상분식", { amount: 4500, merchant: "가상분식", dir: "pay" }],
  ["카드 이름만 있으면 그대로", "[예시카드] 4,500원 승인", { amount: 4500, merchant: "예시카드" }],
  ["한 줄 알림", "가상분식에서 5,600원 결제했어요", { amount: 5600, merchant: "가상분식", dir: "pay", ignored: false }],
  ["누적 금액은 결제 금액이 아님", "[Web발신]\n삼성1234승인 홍*동\n8,500원 일시불\n12/28 12:10 샘플커피\n누적345,600원",
    { amount: 8500, merchant: "샘플커피", dir: "pay", date: at(2026, 12, 28, 12, 10) }],
  ["누적 금액이 앞에 있어도 구분", "현대카드 승인 누적 345,600원 | 7,000원 | 샘플서점", { amount: 7000, merchant: "샘플서점" }],
  ["할부", "KB국민카드 1234 승인 홍*동 | 240,000원 3개월 | 12/27 19:05 | 모형가구",
    { amount: 240000, merchant: "모형가구", dir: "pay", date: at(2026, 12, 27, 19, 5) }],
  ["승인 취소", "[Web발신]\n롯데카드 승인취소\n홍*동\n15,000원\n12/28 11:00\n예시문구",
    { amount: 15000, merchant: "예시문구", cancel: true, ignored: false, date: at(2026, 12, 28, 11, 0) }],
  ["해외 결제는 원화 금액이 없음", "하나카드 해외승인 | USD 12.50 | 12/28 09:00 | SAMPLE STORE",
    { amount: null, foreign: "USD 12.50", merchant: "SAMPLE STORE", dir: "pay", ignored: false, date: at(2026, 12, 28, 9, 0) }],
  // 금액 적는 방법
  ["1만원", "샘플페이 결제 1만원 | 샘플커피", { amount: 10000 }],
  ["1만 5,000원", "샘플페이 결제 1만 5,000원 | 샘플커피", { amount: 15000 }],
  ["3만 5천 원", "3만 5천 원 승인 | 샘플커피", { amount: 35000, merchant: "샘플커피" }],
  ["1.5만원", "1.5만원 승인 | 샘플커피", { amount: 15000, merchant: "샘플커피" }],
  ["2천5백만원", "2천5백만원 승인 | 샘플자동차", { amount: 25000000, merchant: "샘플자동차" }],
  ["원화 기호", "샘플마트 결제 ₩4,500", { amount: 4500, merchant: "샘플마트" }],
  ["만 단위 누적 금액은 결제 금액이 아님", "승인 누적 34만 5,600원 | 7,000원 | 샘플서점", { amount: 7000, merchant: "샘플서점" }],
  ["가게 이름의 '천원'은 금액이 아님", "신한카드 1234 천원김밥 5,000원 승인", { amount: 5000 }],
  // 통장
  ["마이너스 통장 잔액", "출금 3,000원 | 샘플커피 | 잔액 -5,000원", { amount: 3000, bal: -5000, merchant: "샘플커피" }],
  ["만 단위 잔액", "출금 3,000원 | 샘플커피 | 잔액 12만 3,000원", { amount: 3000, bal: 123000, merchant: "샘플커피" }],
  ["출금과 잔액", "출금 30,000원 | 12/28 15:00 | 가짜마트 | 잔액 470,000원",
    { amount: 30000, bal: 470000, merchant: "가짜마트", dir: "out", ignored: false, date: at(2026, 12, 28, 15, 0) }],
  ["입금은 지출이 아님", "입금 50,000원 | 12/28 15:30 | 김예시 | 잔액 520,000원",
    { amount: 50000, bal: 520000, merchant: "김예시", dir: "in", ignored: true, date: at(2026, 12, 28, 15, 30) }],
  ["내가 보낸 송금", "김예시님에게 20,000원을 보냈어요", { amount: 20000, merchant: "김예시", dir: "out", ignored: false }],
  ["남이 보낸 송금", "김예시님이 20,000원을 보냈어요", { amount: 20000, merchant: "김예시", dir: "in", ignored: true }],
  ["'에게서' 받은 송금", "김예시님에게서 10,000원 송금 받았어요", { amount: 10000, dir: "in", ignored: true }],
  ["통장에서 나간 카드값", "출금 350,000원 | 삼성카드 | 잔액 100,000원",
    { amount: 350000, bal: 100000, merchant: "삼성카드", dir: "out", bill: "삼성", ignored: false }],
  // 결제가 아닌 알림
  ["광고", "(광고) 샘플몰 | 30,000원 이상 결제하면 할인", { ignored: true, dir: "" }],
  ["결제 예정", "가상카드 결제예정금액 350,000원", { ignored: true, dir: "" }],
  ["승인 거절", "신한카드 승인거절 12,000원", { ignored: true, dir: "" }],
  ["인증번호", "인증번호 123456 | 샘플페이 결제 9,900원", { ignored: true, dir: "" }],
  // 날짜
  ["월일 한글 표기", "우리카드 승인 | 3,300원 | 12월 27일 08:05 | 모의편의점",
    { amount: 3300, merchant: "모의편의점", date: at(2026, 12, 27, 8, 5) }],
  ["말이 안 되는 날짜는 기록 시각 사용", "승인 3,300원 | 13/15 08:05 | 모의편의점", { amount: 3300 }],
  ["1월에 기록된 12월 결제는 작년", "승인 9,000원 | 12/31 23:58 | 샘플식당",
    { amount: 9000, merchant: "샘플식당", date: at(2026, 12, 31, 23, 58) }, new Date(2027, 0, 1, 0, 1)],
];

const check = (raw, want, made) => {
  const r = Parser.text(raw, made), expected = { date: made.getTime(), ...want }, got = {};
  for (const k in expected) got[k] = k === "date" ? r.date.getTime() : r[k];
  assert.deepEqual(got, expected);
};
for (const [name, raw, want, made = MADE] of CASES) test(name, () => check(raw, want, made));

test("가맹점 이름으로 분류 고르기", () => {
  const want = { "스타벅스 강남점": "카페", "쿠팡이츠": "식비", "쿠팡": "쇼핑", "GS25 샘플점": "마트·편의점", "netflix": "구독·통신", "샘플약국": "의료", "처음보는가게": "기타" };
  const got = {};
  for (const n in want) got[n] = Parser.guess(n);
  assert.deepEqual(got, want);
});

test("CU는 편의점이지만 CU가 들어간 영어 이름은 아님", () => {
  for (const n of ["CU 샘플점", "CU샘플점", "씨유 샘플점", "(주)CU"]) assert.equal(Parser.guess(n), "마트·편의점", n);
  for (const n of ["CURSOR", "CUCKOO", "SECURITY"]) assert.equal(Parser.guess(n), "기타", n);
});

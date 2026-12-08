// 사업자 정보. 전자상거래 화면에 보여야 하는 값이라 한곳에 두고 랜딩·약관·개인정보 화면이 같이 쓴다.
// 통신판매업 신고번호는 신고를 마치면 여기에 더한다(지금은 없으므로 적지 않는다).
export const BIZ = { name: "1dyne", owner: "원다인", regNo: "486-08-03380", address: "서울시 영등포구 국회대로 66길 19, 610호" } as const;

export function BizInfo() {
  return (
    <p className="biz-info">
      상호 {BIZ.name} · 대표 {BIZ.owner} · 사업자등록번호 {BIZ.regNo}<br />
      {BIZ.address}
    </p>
  );
}

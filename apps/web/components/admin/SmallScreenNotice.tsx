/** 768px 미만에서만 보인다. 큰 표를 휴대폰에 억지로 넣지 않고 앱으로 안내한다. */
export function SmallScreenNotice() {
  return (
    <div
      data-small-screen
      className="on-rail bg-rail text-rail-text flex min-h-dvh flex-col items-center justify-center px-8 text-center md:hidden"
    >
      <span aria-hidden className="hold block size-10" />
      <h1 className="mt-6 text-xl font-bold">PC나 태블릿에서 열어 주세요.</h1>
      <p className="text-rail-muted mt-2 max-w-xs text-sm">휴대폰에서는 앱 운영진 메뉴를 쓰세요.</p>
    </div>
  );
}

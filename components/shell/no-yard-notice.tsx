export function NoYardNotice() {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed bg-card p-8 text-center">
      <h1 className="text-lg font-bold">未分配場地</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        你嘅帳號未有可以使用嘅場（K 或 T），請聯絡管理員。
      </p>
    </div>
  )
}

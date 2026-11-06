export function AuthFrame({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <main className="flex min-h-svh flex-col bg-background lg:flex-row">
      <section
        aria-label="系統簡介"
        className="flex flex-col justify-between gap-10 bg-sidebar px-6 py-8 text-sidebar-foreground lg:w-[44%] lg:px-12 lg:py-12"
      >
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-md bg-sidebar-primary font-mono text-sm font-semibold text-sidebar-primary-foreground">
            DC
          </div>
          <div className="flex flex-col leading-tight">
            <span className="text-sm font-medium">港龍貨櫃</span>
            <span className="text-xs text-sidebar-foreground/70">Dragon Container</span>
          </div>
        </div>

        <div className="hidden flex-col gap-6 lg:flex">
          <h2 className="text-balance text-3xl font-bold leading-snug">
            雪櫃溫度、過貨、油表
            <br />
            兩個場，一套紀錄。
          </h2>
          <div className="flex gap-3" aria-label="場地">
            <YardPlate code="K" name="葵涌港龍" />
            <YardPlate code="T" name="青衣港龍" />
          </div>
        </div>

        <p className="hidden text-xs text-sidebar-foreground/60 lg:block">
          內部系統。帳號由管理員建立。
        </p>
      </section>

      <section className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <header className="flex flex-col gap-1.5">
            <h1 className="text-2xl font-bold text-foreground">{title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
          </header>
          {children}
        </div>
      </section>
    </main>
  )
}

function YardPlate({ code, name }: { code: string; name: string }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-sidebar-border bg-sidebar-accent px-4 py-3">
      <span className="font-mono text-2xl font-semibold text-sidebar-primary">{code}</span>
      <span className="text-sm">{name}</span>
    </div>
  )
}

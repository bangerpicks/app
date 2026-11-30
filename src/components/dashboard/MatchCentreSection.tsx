export function MatchCentreBlock({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-center text-[10px] font-semibold uppercase tracking-wide text-ivory/45">{title}</p>
      {children}
    </div>
  )
}

import { cn } from "../../lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("block rounded-md bg-border/60 motion-safe:animate-pulse", className)}
      {...props}
    />
  )
}

function LoadingPlaceholder({ label = "Загрузка", compact = false, className }: {
  label?: string
  compact?: boolean
  className?: string
}) {
  return (
    <span role="status" aria-label={label} className={cn("grid w-full gap-2.5 py-2", className)}>
      <Skeleton className={compact ? "h-3 w-2/5" : "h-4 w-2/5"} />
      {!compact && <>
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-3/4" />
      </>}
    </span>
  )
}

export { LoadingPlaceholder, Skeleton }

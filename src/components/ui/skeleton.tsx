import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse max-md:motion-reduce:animate-none rounded-xl bg-accent", className)}
      {...props}
    />
  )
}

export { Skeleton }

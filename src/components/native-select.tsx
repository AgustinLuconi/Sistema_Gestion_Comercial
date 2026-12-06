import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

/** `<select>` nativo con el aspecto de `Input`: accesible por teclado y por lectores sin dependencias de puntero. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "flex h-10 w-full rounded-[10px] border border-input bg-card px-3 py-2 text-base ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className,
      )}
      {...props}
    />
  )
}

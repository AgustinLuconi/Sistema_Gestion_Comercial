import { useEffect } from "react"

/** Última página válida para `total` filas (1 si no hay ninguna). */
export function lastPage(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}

/**
 * Si `page` quedó fuera de rango (p. ej. se borró el único elemento de la última página), llama a
 * `setPage` con la última página válida. `total` es `undefined` mientras no hay datos: no hace nada.
 */
export function useClampedPage(
  page: number,
  total: number | undefined,
  pageSize: number,
  setPage: (page: number) => void,
): void {
  useEffect(() => {
    if (total === undefined) return
    const last = lastPage(total, pageSize)
    if (page > last) setPage(last)
  }, [page, total, pageSize, setPage])
}

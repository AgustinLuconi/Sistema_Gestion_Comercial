import { ChevronLeft, ChevronRight } from "lucide-react"

import { Button } from "@/components/ui/button"

type DataPaginationProps = {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
}

export function DataPagination({ page, pageSize, total, onPageChange }: DataPaginationProps) {
  if (total <= 0 || pageSize <= 0) return null
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <nav aria-label="Paginación" className="flex items-center justify-end gap-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Página anterior"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft aria-hidden className="h-4 w-4" />
        Anterior
      </Button>
      <span className="text-sm text-muted-foreground" aria-live="polite">
        Página {page} de {pages}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Página siguiente"
        disabled={page >= pages}
        onClick={() => onPageChange(page + 1)}
      >
        Siguiente
        <ChevronRight aria-hidden className="h-4 w-4" />
      </Button>
    </nav>
  )
}

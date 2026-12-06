import { useState } from "react"
import { keepPreviousData } from "@tanstack/react-query"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { DataPagination } from "@/components/data-pagination"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { lastPage, useClampedPage } from "@/hooks/use-clamped-page"
import { formatQuantityText } from "@/lib/decimal-format"
import { formatBusinessDateTime } from "@/lib/format"
import { MOVEMENT_LABELS, type Product } from "./product-options"

const PAGE_SIZE = 20

interface StockHistoryDialogProps {
  product: Product
  onClose: () => void
}

/** Movimientos de stock de un producto (el más nuevo primero), con saldo posterior y motivo. */
export function StockHistoryDialog({ product, onClose }: StockHistoryDialogProps) {
  const [page, setPage] = useState(1) // `setPage` de useState es estable
  const history = $api.useQuery(
    "get",
    "/api/v1/products/{product_id}/stock-movements",
    { params: { path: { product_id: product.id }, query: { page, page_size: PAGE_SIZE } } },
    { placeholderData: keepPreviousData },
  )
  useClampedPage(page, history.data?.total, PAGE_SIZE, setPage)
  const items = history.data?.items ?? []

  const loading = (
    <div role="status" aria-label="Cargando movimientos" className="space-y-3 p-4">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )

  const renderBody = () => {
    if (history.isPending) return loading
    if (history.isError) {
      return (
        <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">{apiErrorMessage(apiErrorCode(history.error))}</p>
          <Button variant="outline" onClick={() => void history.refetch()}>
            Reintentar
          </Button>
        </div>
      )
    }
    // Página fuera de rango (se está volviendo a una válida): nunca "vacío" falso.
    if (items.length === 0 && history.data.total > 0 && page > lastPage(history.data.total, PAGE_SIZE)) return loading
    if (items.length === 0) {
      return <p className="p-8 text-center text-foreground">Este producto todavía no tiene movimientos.</p>
    }
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Fecha</TableHead>
            <TableHead>Tipo</TableHead>
            <TableHead className="text-right">Cantidad</TableHead>
            <TableHead className="text-right">Saldo</TableHead>
            <TableHead>Motivo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((m) => (
            <TableRow key={m.id}>
              <TableCell className="tabular whitespace-nowrap">{formatBusinessDateTime(m.created_at)}</TableCell>
              <TableCell>{MOVEMENT_LABELS[m.kind]}</TableCell>
              <TableCell className="tabular text-right font-medium">{formatQuantityText(m.quantity, true)}</TableCell>
              <TableCell className="tabular text-right">{formatQuantityText(m.balance_after)}</TableCell>
              <TableCell className="text-muted-foreground">{m.reason ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Historial de stock</DialogTitle>
          <DialogDescription>
            {product.name} · movimientos del más nuevo al más viejo (hora de Buenos Aires).
          </DialogDescription>
        </DialogHeader>
        {renderBody()}
        {history.data && (
          <DataPagination page={page} pageSize={PAGE_SIZE} total={history.data.total} onPageChange={setPage} />
        )}
      </DialogContent>
    </Dialog>
  )
}

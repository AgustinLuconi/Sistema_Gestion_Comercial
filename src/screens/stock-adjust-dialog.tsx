import type React from "react"
import { useState } from "react"
import Decimal from "decimal.js"
import { useQueryClient } from "@tanstack/react-query"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { NativeSelect } from "@/components/native-select"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatQuantityText } from "@/lib/decimal-format"
import { invalidateProducts, MAX, QUANTITY_SHAPE, type Product } from "./product-options"

type AdjustKind = "adjustment_in" | "adjustment_out"

interface StockAdjustDialogProps {
  product: Product
  onClose: () => void
  /** El producto ya no está disponible: la pantalla refresca la lista. */
  onStale: () => void
}

/** Ajuste manual de stock: entrada o salida con cantidad mayor que cero y motivo obligatorio. */
export function StockAdjustDialog({ product, onClose, onStale }: StockAdjustDialogProps) {
  const queryClient = useQueryClient()
  const record = $api.useMutation("post", "/api/v1/products/{product_id}/stock-movements")
  const [kind, setKind] = useState<AdjustKind>("adjustment_in")
  const [quantity, setQuantity] = useState("")
  const [reason, setReason] = useState("")
  const [errors, setErrors] = useState<{ quantity?: string; reason?: string }>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const saving = record.isPending

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setServerError(null)
    const next: typeof errors = {}
    const qty = quantity.trim()
    if (!QUANTITY_SHAPE.test(qty) || new Decimal(qty).lte(0)) {
      next.quantity = "Ingresá una cantidad mayor que cero, con hasta 3 decimales."
    }
    if (!reason.trim()) next.reason = apiErrorMessage("reason_required")
    setErrors(next)
    if (next.quantity || next.reason) return

    record.mutate(
      {
        params: { path: { product_id: product.id } },
        body: { kind, quantity: new Decimal(qty).toFixed(3), reason: reason.trim() },
      },
      {
        onSuccess: () => {
          void invalidateProducts(queryClient)
          onClose()
        },
        onError: (error) => {
          const code = apiErrorCode(error)
          setServerError(apiErrorMessage(code))
          if (code === "product_not_found" || code === "product_not_available") onStale()
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ajustar stock</DialogTitle>
          <DialogDescription>
            {product.name} · {`Saldo actual: ${formatQuantityText(product.stock_quantity)}`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {serverError && (
            <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
              {serverError}
            </div>
          )}

          <div>
            <Label htmlFor="adjust-kind" className="text-foreground">
              Tipo de ajuste
            </Label>
            <NativeSelect id="adjust-kind" value={kind} onChange={(e) => setKind(e.target.value as AdjustKind)}>
              <option value="adjustment_in">Entrada (suma al saldo)</option>
              <option value="adjustment_out">Salida (resta del saldo)</option>
            </NativeSelect>
          </div>

          <div>
            <Label htmlFor="adjust-quantity" className="text-foreground">
              Cantidad *
            </Label>
            <Input
              id="adjust-quantity"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              aria-required="true"
              aria-invalid={errors.quantity ? true : undefined}
              aria-describedby={errors.quantity ? "adjust-quantity-error" : undefined}
            />
            {errors.quantity && (
              <p id="adjust-quantity-error" className="mt-1 text-sm text-destructive">
                {errors.quantity}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="adjust-reason" className="text-foreground">
              Motivo *
            </Label>
            <Textarea
              id="adjust-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={MAX.reason}
              rows={3}
              aria-required="true"
              aria-invalid={errors.reason ? true : undefined}
              aria-describedby={errors.reason ? "adjust-reason-error" : undefined}
            />
            {errors.reason && (
              <p id="adjust-reason-error" className="mt-1 text-sm text-destructive">
                {errors.reason}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary/90" disabled={saving}>
              Registrar ajuste
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

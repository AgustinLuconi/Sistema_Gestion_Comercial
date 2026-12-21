import type React from "react"
import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { useAuth } from "@/auth/use-auth"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"
import { formatBusinessDateTime } from "@/lib/format"
import {
  type CashSession,
  invalidateCash,
  MAX_NOTE,
  parseAmount,
  PAYMENT_LABELS,
  printTicket,
  type Sale,
} from "./cash-options"

function ServerError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
      {message}
    </div>
  )
}

/** Cierre de caja: la persona cuenta el efectivo y el sistema muestra la diferencia con lo esperado. */
export function CloseSessionDialog({ session, onClose }: { session: CashSession; onClose: () => void }) {
  const queryClient = useQueryClient()
  const close = $api.useMutation("post", "/api/v1/cash-sessions/{session_id}/close")
  const [counted, setCounted] = useState("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)
  const [result, setResult] = useState<CashSession | null>(null)
  const saving = close.isPending

  const finish = () => {
    void invalidateCash(queryClient)
    onClose()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setServerError(null)
    const amount = parseAmount(counted)
    if (amount === null) {
      setError("Ingresá el efectivo contado, con hasta 2 decimales.")
      return
    }
    setError(null)
    close.mutate(
      {
        params: { path: { session_id: session.id } },
        body: { counted_amount: amount, notes: notes.trim() || null },
      },
      {
        onSuccess: (data) => setResult(data),
        onError: (err) => setServerError(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && (result ? finish() : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{result ? "Caja cerrada" : "Cerrar caja"}</DialogTitle>
          <DialogDescription>
            Efectivo esperado: {formatMoneyText(result?.expected_amount ?? session.expected_cash)}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Contado</dt>
                <dd className="tabular">{formatMoneyText(result.counted_amount ?? "0")}</dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Diferencia</dt>
                <dd className="tabular">{formatMoneyText(result.difference ?? "0")}</dd>
              </div>
            </dl>
            <Button className="w-full" onClick={finish}>
              Listo
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <ServerError message={serverError} />
            <div>
              <Label htmlFor="close-counted">Efectivo contado *</Label>
              <Input
                id="close-counted"
                inputMode="decimal"
                value={counted}
                onChange={(e) => setCounted(e.target.value)}
                aria-required="true"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "close-counted-error" : undefined}
                className="tabular"
              />
              {error && (
                <p id="close-counted-error" className="mt-1 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="close-notes">Notas</Label>
              <Textarea
                id="close-notes"
                value={notes}
                maxLength={MAX_NOTE}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Cerrando…" : "Cerrar caja"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Detalle de una venta: ticket para imprimir y, con permiso, anulación con motivo. */
export function SaleDetailDialog({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { can, me } = useAuth()
  const detail = $api.useQuery("get", "/api/v1/sales/{sale_id}", { params: { path: { sale_id: saleId } } })
  const voidSale = $api.useMutation("post", "/api/v1/sales/{sale_id}/void")
  const [reason, setReason] = useState("")
  const [voiding, setVoiding] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const sale: Sale | undefined = detail.data
  const tenantName = me?.tenant.name ?? ""

  const handleVoid = (e: React.FormEvent) => {
    e.preventDefault()
    if (voidSale.isPending) return
    if (!reason.trim()) {
      setMessage("Indicá el motivo de la anulación.")
      return
    }
    setMessage(null)
    voidSale.mutate(
      { params: { path: { sale_id: saleId } }, body: { reason: reason.trim() } },
      {
        onSuccess: () => {
          setVoiding(false)
          void invalidateCash(queryClient)
        },
        onError: (err) => setMessage(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  const handlePrint = () => {
    if (sale && !printTicket(sale, tenantName)) {
      setMessage("El navegador bloqueó la ventana del ticket: permití las ventanas emergentes para este sitio.")
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !voidSale.isPending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{sale ? `Venta N.º ${sale.number}` : "Venta"}</DialogTitle>
          <DialogDescription>{sale ? formatBusinessDateTime(sale.created_at) : "Cargando…"}</DialogDescription>
        </DialogHeader>

        {detail.isError && <ServerError message={apiErrorMessage(apiErrorCode(detail.error))} />}
        {sale && (
          <div className="space-y-4">
            {sale.status === "voided" && (
              <Badge className="bg-destructive-soft text-destructive">Anulada: {sale.void_reason}</Badge>
            )}
            <ul className="divide-y text-sm">
              {sale.items.map((item) => (
                <li key={item.position} className="flex justify-between gap-4 py-2">
                  <span>
                    {formatQuantityText(item.quantity)} × {item.product_name}
                    <span className="block text-xs text-muted-foreground">
                      {item.product_sku} · {formatMoneyText(item.unit_price)} c/u
                    </span>
                  </span>
                  <span className="tabular">{formatMoneyText(item.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t pt-2 font-semibold">
              <span>Total</span>
              <span className="tabular">{formatMoneyText(sale.total)}</span>
            </div>
            <ul className="text-sm text-muted-foreground">
              {sale.payments.map((p) => (
                <li key={p.method} className="flex justify-between">
                  <span>{PAYMENT_LABELS[p.method]}</span>
                  <span className="tabular">{formatMoneyText(p.amount)}</span>
                </li>
              ))}
            </ul>

            <ServerError message={message} />

            {voiding ? (
              <form onSubmit={handleVoid} noValidate className="space-y-3">
                <div>
                  <Label htmlFor="void-reason">Motivo de la anulación *</Label>
                  <Textarea
                    id="void-reason"
                    value={reason}
                    maxLength={MAX_NOTE}
                    onChange={(e) => setReason(e.target.value)}
                    aria-required="true"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setVoiding(false)}>
                    Volver
                  </Button>
                  <Button type="submit" variant="destructive" disabled={voidSale.isPending}>
                    {voidSale.isPending ? "Anulando…" : "Anular venta"}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex justify-end gap-2">
                {sale.status === "completed" && can("sales.void") && (
                  <Button variant="outline" onClick={() => setVoiding(true)}>
                    Anular
                  </Button>
                )}
                <Button onClick={handlePrint}>Imprimir ticket</Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

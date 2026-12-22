import type React from "react"
import { useState } from "react"
import Decimal from "decimal.js"
import { useQueryClient } from "@tanstack/react-query"
import { Search, Trash2 } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { NativeSelect } from "@/components/native-select"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"
import {
  type Currency,
  costInPesos,
  invalidatePurchasing,
  MAX_NOTE,
  MAX_REASON,
  orderLineTotal,
  parseDecimal,
  type PurchaseOrder,
} from "./purchase-options"

const SEARCH_PAGE_SIZE = 8
const SUPPLIERS_PAGE_SIZE = 200

function ServerError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
      {message}
    </div>
  )
}

type FormLine = { productId: string; name: string; sku: string; quantity: string; unitCost: string }

function initialLines(order: PurchaseOrder | null): FormLine[] {
  if (!order) return []
  return order.items.map((i) => ({
    productId: i.product_id,
    name: i.product_name,
    sku: i.product_sku,
    quantity: new Decimal(i.quantity).toString(),
    unitCost: new Decimal(i.unit_cost).toString(),
  }))
}

/** Alta o edición de una orden en borrador: proveedor, moneda y productos con cantidad y costo. */
export function OrderFormDialog({
  order,
  onClose,
  onSaved,
}: {
  order: PurchaseOrder | null
  onClose: () => void
  onSaved: (order: PurchaseOrder) => void
}) {
  const queryClient = useQueryClient()
  const create = $api.useMutation("post", "/api/v1/purchase-orders")
  const update = $api.useMutation("patch", "/api/v1/purchase-orders/{order_id}")
  const suppliers = $api.useQuery("get", "/api/v1/suppliers", {
    params: { query: { page_size: SUPPLIERS_PAGE_SIZE } },
  })
  const [supplierId, setSupplierId] = useState(order?.supplier_id ?? "")
  const [currency, setCurrency] = useState<Currency>(order?.currency ?? "ARS")
  const [rate, setRate] = useState(order && order.currency === "USD" ? new Decimal(order.exchange_rate).toString() : "")
  const [expectedDate, setExpectedDate] = useState(order?.expected_date ?? "")
  const [notes, setNotes] = useState(order?.notes ?? "")
  const [lines, setLines] = useState<FormLine[]>(() => initialLines(order))
  const [search, setSearch] = useState("")
  const q = useDebouncedValue(search.trim())
  const [error, setError] = useState<string | null>(null)

  const results = $api.useQuery(
    "get",
    "/api/v1/products",
    { params: { query: { q, page_size: SEARCH_PAGE_SIZE } } },
    { enabled: q.length > 0 },
  )
  const found = q.length > 0 && results.data ? results.data.items : []

  const total = lines.reduce(
    (sum, l) => sum.plus(orderLineTotal(parseDecimal(l.quantity, 3), parseDecimal(l.unitCost, 4))),
    new Decimal(0),
  )
  const pending = create.isPending || update.isPending

  const addProduct = (p: (typeof found)[number]) => {
    setError(null)
    setSearch("")
    if (lines.some((l) => l.productId === p.id)) return
    const cost = "cost" in p && typeof p.cost === "string" && currency === "ARS" ? new Decimal(p.cost).toString() : ""
    setLines((prev) => [...prev, { productId: p.id, name: p.name, sku: p.sku, quantity: "1", unitCost: cost }])
  }
  const setLine = (id: string, patch: Partial<FormLine>) =>
    setLines((prev) => prev.map((l) => (l.productId === id ? { ...l, ...patch } : l)))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!supplierId) return setError("Elegí el proveedor.")
    if (lines.length === 0) return setError("Agregá al menos un producto.")
    const items = []
    for (const l of lines) {
      const quantity = parseDecimal(l.quantity, 3)
      const unitCost = parseDecimal(l.unitCost, 4)
      if (quantity === null || new Decimal(quantity).lte(0))
        return setError(`La cantidad de ${l.name} no es válida (mayor que cero, hasta 3 decimales).`)
      if (unitCost === null) return setError(`El costo de ${l.name} no es válido (hasta 4 decimales).`)
      items.push({ product_id: l.productId, quantity, unit_cost: unitCost })
    }
    let exchangeRate: string | null = null
    if (currency === "USD") {
      exchangeRate = parseDecimal(rate, 4)
      if (exchangeRate === null || new Decimal(exchangeRate).lte(0))
        return setError("Cargá el tipo de cambio (pesos por dólar).")
    }
    setError(null)
    const body = {
      supplier_id: supplierId,
      currency,
      exchange_rate: exchangeRate,
      expected_date: expectedDate || null,
      notes: notes.trim() || null,
      items,
    }
    const options = {
      onSuccess: (saved: PurchaseOrder) => {
        void invalidatePurchasing(queryClient)
        onSaved(saved)
      },
      onError: (err: unknown) => setError(apiErrorMessage(apiErrorCode(err))),
    }
    if (order) update.mutate({ params: { path: { order_id: order.id } }, body }, options)
    else create.mutate({ body }, options)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{order ? `Editar orden N.º ${order.number}` : "Nueva orden de compra"}</DialogTitle>
          <DialogDescription>Queda en borrador hasta que la envíes al proveedor.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="po-supplier">Proveedor *</Label>
              <NativeSelect id="po-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">Elegí un proveedor</option>
                {suppliers.data?.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor="po-expected">Fecha estimada de entrega</Label>
              <Input id="po-expected" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="po-currency">Moneda</Label>
              <NativeSelect
                id="po-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value === "USD" ? "USD" : "ARS")}
              >
                <option value="ARS">Pesos</option>
                <option value="USD">Dólares</option>
              </NativeSelect>
            </div>
            {currency === "USD" && (
              <div className="space-y-2">
                <Label htmlFor="po-rate">Tipo de cambio (pesos por dólar) *</Label>
                <Input id="po-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="po-search">Agregar producto</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="po-search"
                className="pl-9"
                placeholder="Nombre o SKU"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {found.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {found.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                      onClick={() => addProduct(p)}
                    >
                      <span>{p.name}</span>
                      <span className="text-muted-foreground">{p.sku}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {lines.length > 0 && (
            <div className="space-y-2">
              {lines.map((l) => (
                <div key={l.productId} className="grid grid-cols-[1fr_6rem_8rem_auto] items-end gap-2">
                  <div className="text-sm">
                    <div className="font-medium">{l.name}</div>
                    <div className="text-muted-foreground">{l.sku}</div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`qty-${l.productId}`} className="text-xs">
                      Cantidad
                    </Label>
                    <Input
                      id={`qty-${l.productId}`}
                      aria-label={`Cantidad de ${l.name}`}
                      inputMode="decimal"
                      value={l.quantity}
                      onChange={(e) => setLine(l.productId, { quantity: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`cost-${l.productId}`} className="text-xs">
                      Costo unitario {currency === "USD" ? "(US$)" : "($)"}
                    </Label>
                    <Input
                      id={`cost-${l.productId}`}
                      aria-label={`Costo de ${l.name}`}
                      inputMode="decimal"
                      value={l.unitCost}
                      onChange={(e) => setLine(l.productId, { unitCost: e.target.value })}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Quitar ${l.name}`}
                    onClick={() => setLines((prev) => prev.filter((x) => x.productId !== l.productId))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <p className="text-right text-sm font-medium">
                Total: {currency === "USD" ? "US" : ""}
                {formatMoneyText(total.toFixed(2))}
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="po-notes">Notas</Label>
            <Textarea id="po-notes" maxLength={MAX_NOTE} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <ServerError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Guardando…" : "Guardar borrador"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type ReceiveLine = { itemId: string; quantity: string; updateCost: boolean }

/**
 * Recepción: lo que llegó de cada producto (por defecto, todo lo que falta) y, producto por producto, si el
 * costo pasa a ser el de la compra. El precio de venta se recalcula solo en los que se marcan.
 */
export function ReceiveDialog({
  order,
  onClose,
  onReceived,
}: {
  order: PurchaseOrder
  onClose: () => void
  onReceived: (order: PurchaseOrder) => void
}) {
  const queryClient = useQueryClient()
  const receive = $api.useMutation("post", "/api/v1/purchase-orders/{order_id}/receipts")
  const open = order.items.filter((i) => new Decimal(i.pending_quantity).gt(0))
  const [lines, setLines] = useState<ReceiveLine[]>(() =>
    open.map((i) => ({ itemId: i.id, quantity: new Decimal(i.pending_quantity).toString(), updateCost: false })),
  )
  const [notes, setNotes] = useState("")
  const [error, setError] = useState<string | null>(null)

  const setLine = (id: string, patch: Partial<ReceiveLine>) =>
    setLines((prev) => prev.map((l) => (l.itemId === id ? { ...l, ...patch } : l)))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const body = []
    for (const l of lines) {
      const item = open.find((i) => i.id === l.itemId)
      if (!item || !l.quantity.trim()) continue
      const quantity = parseDecimal(l.quantity, 3)
      if (quantity === null) return setError(`La cantidad de ${item.product_name} no es válida.`)
      if (new Decimal(quantity).isZero()) continue
      if (new Decimal(quantity).gt(item.pending_quantity))
        return setError(`De ${item.product_name} faltan ${formatQuantityText(item.pending_quantity)}.`)
      body.push({ item_id: l.itemId, quantity, update_cost: l.updateCost })
    }
    if (body.length === 0) return setError("Indicá qué llegó de al menos un producto.")
    setError(null)
    receive.mutate(
      { params: { path: { order_id: order.id } }, body: { lines: body, notes: notes.trim() || null } },
      {
        onSuccess: (saved) => {
          void invalidatePurchasing(queryClient)
          onReceived(saved)
        },
        onError: (err) => setError(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Recibir orden N.º {order.number}</DialogTitle>
          <DialogDescription>
            Lo que cargues suma stock. Marcá en cada producto si querés que su costo pase a ser el de esta compra.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {open.map((item) => {
            const line = lines.find((l) => l.itemId === item.id)
            if (!line) return null
            const newCost = costInPesos(item.unit_cost, order.exchange_rate)
            return (
              <fieldset key={item.id} className="space-y-2 rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">
                  {item.product_name} <span className="text-muted-foreground">({item.product_sku})</span>
                </legend>
                <div className="flex flex-wrap items-end gap-4">
                  <div className="space-y-1">
                    <Label htmlFor={`rcv-${item.id}`} className="text-xs">
                      Llegaron (faltan {formatQuantityText(item.pending_quantity)})
                    </Label>
                    <Input
                      id={`rcv-${item.id}`}
                      aria-label={`Recibido de ${item.product_name}`}
                      className="w-28"
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) => setLine(item.id, { quantity: e.target.value })}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={line.updateCost}
                      onChange={(e) => setLine(item.id, { updateCost: e.target.checked })}
                    />
                    Actualizar el costo a {formatMoneyText(newCost)}
                  </label>
                </div>
              </fieldset>
            )
          })}
          <div className="space-y-2">
            <Label htmlFor="rcv-notes">Notas (por ejemplo, número de remito)</Label>
            <Textarea id="rcv-notes" maxLength={MAX_NOTE} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <ServerError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={receive.isPending}>
              {receive.isPending ? "Registrando…" : "Registrar recepción"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Cancelación con motivo. Lo que ya llegó queda en stock. */
export function CancelOrderDialog({
  order,
  onClose,
  onCancelled,
}: {
  order: PurchaseOrder
  onClose: () => void
  onCancelled: (order: PurchaseOrder) => void
}) {
  const queryClient = useQueryClient()
  const cancel = $api.useMutation("post", "/api/v1/purchase-orders/{order_id}/cancel")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason.trim()) return setError("Indicá el motivo.")
    setError(null)
    cancel.mutate(
      { params: { path: { order_id: order.id } }, body: { reason: reason.trim() } },
      {
        onSuccess: (saved) => {
          void invalidatePurchasing(queryClient)
          onCancelled(saved)
        },
        onError: (err) => setError(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar orden N.º {order.number}</DialogTitle>
          <DialogDescription>Lo que ya se recibió queda en stock.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">Motivo de la cancelación *</Label>
            <Textarea
              id="cancel-reason"
              maxLength={MAX_REASON}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <ServerError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Volver
            </Button>
            <Button type="submit" variant="destructive" disabled={cancel.isPending}>
              Cancelar orden
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

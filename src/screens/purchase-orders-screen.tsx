import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Ban, Package, Pencil, Plus, Send, Truck } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { NativeSelect } from "@/components/native-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"
import { formatBusinessDateTime, formatDate } from "@/lib/format"
import { CancelOrderDialog, OrderFormDialog, ReceiveDialog } from "./purchase-order-dialogs"
import {
  invalidatePurchasing,
  type OrderStatus,
  type PurchaseOrder,
  type PurchaseOrderSummary,
  STATUS_LABELS,
  STATUS_VARIANT,
  STATUSES,
} from "./purchase-options"

const PAGE_SIZE = 50

function Alert({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
      {message}
    </div>
  )
}

function money(amount: string, currency: string): string {
  return `${currency === "USD" ? "US" : ""}${formatMoneyText(amount)}`
}

type Modal =
  | { kind: "form"; order: PurchaseOrder | null }
  | { kind: "detail"; orderId: string }
  | { kind: "receive"; order: PurchaseOrder }
  | { kind: "cancel"; order: PurchaseOrder }
  | null

/** Órdenes de compra: armar el borrador, enviarlo, recibir lo que llega y cancelar. */
export function PurchaseOrdersScreen() {
  const [status, setStatus] = useState<OrderStatus | "">("")
  const [modal, setModal] = useState<Modal>(null)
  const orders = $api.useQuery("get", "/api/v1/purchase-orders", {
    params: { query: { page_size: PAGE_SIZE, ...(status ? { status } : {}) } },
  })
  const showDetail = (order: PurchaseOrder) => setModal({ kind: "detail", orderId: order.id })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Órdenes de compra</h1>
          <p className="text-muted-foreground">Pedidos a proveedores y lo que va llegando.</p>
        </div>
        <Button onClick={() => setModal({ kind: "form", order: null })}>
          <Plus className="mr-2 h-4 w-4" />
          Nueva orden
        </Button>
      </div>

      <div className="flex items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="po-status-filter">Estado</Label>
          <NativeSelect
            id="po-status-filter"
            value={status}
            onChange={(e) => setStatus(e.target.value as OrderStatus | "")}
          >
            <option value="">Todas</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {orders.isPending ? (
        <p role="status" className="text-muted-foreground">
          Cargando órdenes…
        </p>
      ) : orders.isError ? (
        <Alert message={apiErrorMessage(apiErrorCode(orders.error))} />
      ) : orders.data.items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
            <Package className="h-8 w-8" />
            <p>Todavía no hay órdenes{status ? " en este estado" : ""}.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y">
              {orders.data.items.map((o) => (
                <OrderRow key={o.id} order={o} onOpen={() => setModal({ kind: "detail", orderId: o.id })} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {modal?.kind === "form" && (
        <OrderFormDialog order={modal.order} onClose={() => setModal(null)} onSaved={showDetail} />
      )}
      {modal?.kind === "detail" && (
        <OrderDetailDialog
          orderId={modal.orderId}
          onClose={() => setModal(null)}
          onEdit={(order) => setModal({ kind: "form", order })}
          onReceive={(order) => setModal({ kind: "receive", order })}
          onCancel={(order) => setModal({ kind: "cancel", order })}
        />
      )}
      {modal?.kind === "receive" && (
        <ReceiveDialog order={modal.order} onClose={() => showDetail(modal.order)} onReceived={showDetail} />
      )}
      {modal?.kind === "cancel" && (
        <CancelOrderDialog order={modal.order} onClose={() => showDetail(modal.order)} onCancelled={showDetail} />
      )}
    </div>
  )
}

function OrderRow({ order, onOpen }: { order: PurchaseOrderSummary; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted"
        onClick={onOpen}
        aria-label={`Orden N.º ${order.number} de ${order.supplier_name}`}
      >
        <div>
          <div className="font-medium">
            N.º {order.number} · {order.supplier_name}
          </div>
          <div className="text-sm text-muted-foreground">
            {order.expected_date ? `Entrega estimada ${formatDate(order.expected_date)}` : "Sin fecha de entrega"}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-medium">{money(order.total, order.currency)}</span>
          <Badge variant={STATUS_VARIANT[order.status]}>{STATUS_LABELS[order.status]}</Badge>
        </div>
      </button>
    </li>
  )
}

function OrderDetailDialog({
  orderId,
  onClose,
  onEdit,
  onReceive,
  onCancel,
}: {
  orderId: string
  onClose: () => void
  onEdit: (order: PurchaseOrder) => void
  onReceive: (order: PurchaseOrder) => void
  onCancel: (order: PurchaseOrder) => void
}) {
  const queryClient = useQueryClient()
  const detail = $api.useQuery("get", "/api/v1/purchase-orders/{order_id}", {
    params: { path: { order_id: orderId } },
  })
  const send = $api.useMutation("post", "/api/v1/purchase-orders/{order_id}/send")
  const [error, setError] = useState<string | null>(null)
  const order = detail.data

  const handleSend = () => {
    if (!order) return
    setError(null)
    send.mutate(
      { params: { path: { order_id: order.id } } },
      {
        onSuccess: () => void invalidatePurchasing(queryClient),
        onError: (err) => setError(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {!order ? (
          <>
            <DialogHeader>
              <DialogTitle>Orden de compra</DialogTitle>
              <DialogDescription>{detail.isError ? "" : "Cargando…"}</DialogDescription>
            </DialogHeader>
            {detail.isError && <Alert message={apiErrorMessage(apiErrorCode(detail.error))} />}
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                Orden N.º {order.number} · {order.supplier_name}
              </DialogTitle>
              <DialogDescription>
                {STATUS_LABELS[order.status]}.
                {order.currency === "USD" && ` Dólar a ${formatMoneyText(order.exchange_rate)}.`}
                {order.expected_date && ` Entrega estimada ${formatDate(order.expected_date)}.`}
              </DialogDescription>
            </DialogHeader>

            {order.cancel_reason && <p className="text-sm">Cancelada: {order.cancel_reason}</p>}
            {order.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{order.notes}</p>}

            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 font-normal">Producto</th>
                  <th className="py-1 text-right font-normal">Pedido</th>
                  <th className="py-1 text-right font-normal">Recibido</th>
                  <th className="py-1 text-right font-normal">Costo</th>
                  <th className="py-1 text-right font-normal">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((i) => (
                  <tr key={i.id} className="border-t">
                    <td className="py-1">
                      {i.product_name} <span className="text-muted-foreground">({i.product_sku})</span>
                    </td>
                    <td className="py-1 text-right">{formatQuantityText(i.quantity)}</td>
                    <td className="py-1 text-right">{formatQuantityText(i.received_quantity)}</td>
                    <td className="py-1 text-right">{money(i.unit_cost, order.currency)}</td>
                    <td className="py-1 text-right">{money(i.line_total, order.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-right font-medium">
              Total: {money(order.total, order.currency)}
              {order.currency === "USD" && ` (${formatMoneyText(order.total_ars)})`}
            </p>

            {order.receipts.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Recepciones</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {order.receipts.map((r) => (
                    <div key={r.id}>
                      <div className="font-medium">{formatBusinessDateTime(r.received_at)}</div>
                      <ul className="text-muted-foreground">
                        {r.items.map((line) => {
                          const item = order.items.find((i) => i.id === line.order_item_id)
                          return (
                            <li key={line.order_item_id}>
                              {item?.product_name ?? "Producto"}: {formatQuantityText(line.quantity)}
                              {line.cost_updated && " (costo actualizado)"}
                            </li>
                          )
                        })}
                      </ul>
                      {r.notes && <p className="text-muted-foreground">{r.notes}</p>}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <Alert message={error} />
            <div className="flex flex-wrap justify-end gap-2">
              {order.status === "draft" && (
                <>
                  <Button variant="outline" onClick={() => onEdit(order)}>
                    <Pencil className="mr-2 h-4 w-4" />
                    Editar
                  </Button>
                  <Button onClick={handleSend} disabled={send.isPending}>
                    <Send className="mr-2 h-4 w-4" />
                    Marcar como enviada
                  </Button>
                </>
              )}
              {(order.status === "sent" || order.status === "partially_received") && (
                <Button onClick={() => onReceive(order)}>
                  <Truck className="mr-2 h-4 w-4" />
                  Recibir
                </Button>
              )}
              {order.status !== "received" && order.status !== "cancelled" && (
                <Button variant="outline" onClick={() => onCancel(order)}>
                  <Ban className="mr-2 h-4 w-4" />
                  Cancelar orden
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

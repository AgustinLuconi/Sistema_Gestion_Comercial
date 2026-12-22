import type React from "react"
import { useState } from "react"
import Decimal from "decimal.js"
import { useQueryClient } from "@tanstack/react-query"
import { DollarSign, Lock, Minus, Plus, Receipt, Search, ShoppingCart, Trash2, TrendingUp, Unlock } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { useAuth } from "@/auth/use-auth"
import { NativeSelect } from "@/components/native-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"
import { formatBusinessDateTime, formatLongDate } from "@/lib/format"
import { CloseSessionDialog, SaleDetailDialog } from "./cash-dialogs"
import {
  type CartLine,
  type CashSession,
  cartTotal,
  invalidateCash,
  lineTotal,
  MAX_NOTE,
  parseAmount,
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  type PaymentMethod,
  printTicket,
  type Sale,
  type SellableProduct,
} from "./cash-options"
import { QUANTITY_SHAPE } from "./product-options"

const SEARCH_PAGE_SIZE = 8
const SALES_PAGE_SIZE = 20

function Alert({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
      {message}
    </div>
  )
}

/** Caja del día: abrir, vender, registrar efectivo, ver ventas y cerrar. */
export function CashRegisterScreen() {
  const current = $api.useQuery("get", "/api/v1/cash-sessions/current", {}, { retry: false })

  let body: React.ReactNode
  if (current.isPending) {
    body = (
      <p role="status" aria-label="Cargando caja" className="text-muted-foreground">
        Cargando caja…
      </p>
    )
  } else if (current.isError) {
    body =
      apiErrorCode(current.error) === "cash_session_not_found" ? (
        <OpenSessionPanel />
      ) : (
        <div className="space-y-3">
          <Alert message={apiErrorMessage(apiErrorCode(current.error))} />
          <Button variant="outline" onClick={() => void current.refetch()}>
            Reintentar
          </Button>
        </div>
      )
  } else {
    body = <OpenRegister session={current.data} />
  }

  return (
    <div className="h-full space-y-6 overflow-auto px-4 py-6 md:px-8 md:py-7">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Caja</h1>
        <p className="text-muted-foreground">{formatLongDate()}</p>
      </div>
      {body}
    </div>
  )
}

function OpenSessionPanel() {
  const queryClient = useQueryClient()
  const open = $api.useMutation("post", "/api/v1/cash-sessions")
  const [amount, setAmount] = useState("")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (open.isPending) return
    const opening = parseAmount(amount)
    if (opening === null) {
      setError("Ingresá el efectivo con que abrís la caja (puede ser 0), con hasta 2 decimales.")
      return
    }
    setError(null)
    open.mutate(
      { body: { opening_amount: opening } },
      {
        onSuccess: () => void invalidateCash(queryClient),
        onError: (err) => setError(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Lock className="h-4 w-4" /> Tu caja está cerrada
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <p className="text-sm text-muted-foreground">Para vender, abrí la caja con el efectivo que tenés al empezar.</p>
          <div>
            <Label htmlFor="opening-amount">Efectivo inicial *</Label>
            <Input
              id="opening-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-required="true"
              aria-invalid={error ? true : undefined}
              className="tabular"
            />
          </div>
          <Alert message={error} />
          <Button type="submit" className="w-full" disabled={open.isPending}>
            <Unlock className="mr-2 h-4 w-4" />
            {open.isPending ? "Abriendo…" : "Abrir caja"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function Stat({ title, value, hint, icon }: { title: string; value: string; hint: string; icon: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent>
        <div className="tabular text-2xl font-bold tracking-tight text-foreground">{value}</div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  )
}

function OpenRegister({ session }: { session: CashSession }) {
  const [closing, setClosing] = useState(false)
  const byMethod = session.payments
    .map((p) => `${PAYMENT_LABELS[p.method]} ${formatMoneyText(p.amount)}`)
    .join(" · ")

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge className="bg-success-soft text-success">
          <Unlock className="mr-1 h-3 w-3" />
          Caja abierta desde {formatBusinessDateTime(session.opened_at)}
        </Badge>
        <Button variant="outline" onClick={() => setClosing(true)}>
          <Lock className="mr-2 h-4 w-4" />
          Cerrar caja
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Stat
          title="Ventas"
          value={formatMoneyText(session.sales_total)}
          hint={`${session.sales_count} ventas${session.voided_count ? ` · ${session.voided_count} anuladas` : ""}`}
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <Stat
          title="Efectivo esperado"
          value={formatMoneyText(session.expected_cash)}
          hint={`Apertura ${formatMoneyText(session.opening_amount)}`}
          icon={<DollarSign className="h-4 w-4" />}
        />
        <Stat
          title="Cobros por medio"
          value={formatMoneyText(session.sales_total)}
          hint={byMethod || "Todavía sin cobros"}
          icon={<Receipt className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SaleComposer />
        </div>
        <div className="space-y-6">
          <CashMovementForm session={session} />
          <SessionSales sessionId={session.id} />
        </div>
      </div>

      {closing && <CloseSessionDialog session={session} onClose={() => setClosing(false)} />}
    </div>
  )
}

type Payments = Record<PaymentMethod, string>
const NO_PAYMENTS: Payments = { cash: "", transfer: "", card: "" }

function SaleComposer() {
  const queryClient = useQueryClient()
  const { me } = useAuth()
  const create = $api.useMutation("post", "/api/v1/sales")
  const [search, setSearch] = useState("")
  const q = useDebouncedValue(search.trim())
  const [lines, setLines] = useState<CartLine[]>([])
  const [payments, setPayments] = useState<Payments>(NO_PAYMENTS)
  const [received, setReceived] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [lastSale, setLastSale] = useState<Sale | null>(null)

  const results = $api.useQuery(
    "get",
    "/api/v1/products",
    { params: { query: { q, page_size: SEARCH_PAGE_SIZE } } },
    { enabled: q.length > 0 },
  )
  const found: SellableProduct[] = q.length > 0 && results.data ? results.data.items : []

  const total = cartTotal(lines)
  const paid = PAYMENT_METHODS.reduce((sum, m) => {
    const amount = parseAmount(payments[m])
    return amount === null ? sum : sum.plus(amount)
  }, new Decimal(0))
  const cashPart = parseAmount(payments.cash)
  const receivedAmount = parseAmount(received)
  const change =
    cashPart !== null && receivedAmount !== null && new Decimal(receivedAmount).gte(cashPart)
      ? new Decimal(receivedAmount).minus(cashPart)
      : null

  const addProduct = (product: SellableProduct) => {
    setLastSale(null)
    setError(null)
    setLines((prev) => {
      const existing = prev.find((l) => l.product.id === product.id)
      if (!existing) return [...prev, { product, quantity: "1" }]
      return prev.map((l) =>
        l.product.id === product.id && QUANTITY_SHAPE.test(l.quantity)
          ? { ...l, quantity: new Decimal(l.quantity).plus(1).toString() }
          : l,
      )
    })
    setSearch("")
  }

  // Un error del cobro anterior (por ejemplo, sin stock) deja de valer cuando cambia el carrito.
  const setQuantity = (id: string, quantity: string) => {
    setError(null)
    setLines((prev) => prev.map((l) => (l.product.id === id ? { ...l, quantity } : l)))
  }
  const removeLine = (id: string) => {
    setError(null)
    setLines((prev) => prev.filter((l) => l.product.id !== id))
  }
  const payAllWith = (method: PaymentMethod) => setPayments({ ...NO_PAYMENTS, [method]: total.toFixed(2) })

  const reset = () => {
    setLines([])
    setPayments(NO_PAYMENTS)
    setReceived("")
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (create.isPending) return
    if (lines.length === 0) return setError("Agregá al menos un producto.")
    for (const line of lines) {
      if (!QUANTITY_SHAPE.test(line.quantity.trim()) || new Decimal(line.quantity.trim()).lte(0)) {
        return setError(`La cantidad de ${line.product.name} no es válida (mayor que cero, hasta 3 decimales).`)
      }
      if (new Decimal(line.quantity.trim()).gt(line.product.stock_quantity)) {
        return setError(
          `No hay stock suficiente de ${line.product.name}: quedan ${formatQuantityText(line.product.stock_quantity)}.`,
        )
      }
    }
    const body = PAYMENT_METHODS.flatMap((method) => {
      const amount = parseAmount(payments[method])
      return amount !== null && new Decimal(amount).gt(0) ? [{ method, amount }] : []
    })
    if (body.length === 0 || !paid.eq(total)) {
      return setError(`Los pagos tienen que sumar ${formatMoneyText(total.toFixed(2))}.`)
    }
    setError(null)
    create.mutate(
      {
        body: {
          items: lines.map((l) => ({ product_id: l.product.id, quantity: new Decimal(l.quantity.trim()).toFixed(3) })),
          payments: body,
        },
      },
      {
        onSuccess: (sale) => {
          setLastSale(sale)
          reset()
          void invalidateCash(queryClient)
        },
        onError: (err) => {
          setError(apiErrorMessage(apiErrorCode(err)))
          void queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/products"] })
        },
      },
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <ShoppingCart className="h-4 w-4" /> Nueva venta
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {lastSale && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success-soft p-3 text-sm">
            <span className="text-success">
              Venta N.º {lastSale.number} registrada por {formatMoneyText(lastSale.total)}.
            </span>
            <Button size="sm" variant="outline" onClick={() => printTicket(lastSale, me?.tenant.name ?? "")}>
              Imprimir ticket
            </Button>
          </div>
        )}

        <div className="relative">
          <Label htmlFor="pos-search" className="sr-only">
            Buscar producto
          </Label>
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            id="pos-search"
            placeholder="Buscar producto por nombre o SKU"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            autoComplete="off"
          />
          {found.length > 0 && search.trim() && (
            <ul aria-label="Resultados" className="absolute z-10 mt-1 w-full divide-y rounded-lg border bg-card shadow-md">
              {found.map((product) => {
                const empty = new Decimal(product.stock_quantity).lte(0)
                return (
                  <li key={product.id}>
                    <button
                      type="button"
                      disabled={empty}
                      onClick={() => addProduct(product)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>
                        {product.name}
                        <span className="block text-xs text-muted-foreground">
                          {product.sku} · {empty ? "Sin stock" : `Stock ${formatQuantityText(product.stock_quantity)}`}
                        </span>
                      </span>
                      <span className="tabular">{formatMoneyText(product.sale_price)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Buscá un producto para agregarlo a la venta.</p>
          ) : (
            <ul aria-label="Productos de la venta" className="divide-y">
              {lines.map((line) => (
                <li key={line.product.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="flex-1">
                    {line.product.name}
                    <span className="block text-xs text-muted-foreground">
                      {formatMoneyText(line.product.sale_price)} c/u
                    </span>
                  </span>
                  <Input
                    aria-label={`Cantidad de ${line.product.name}`}
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) => setQuantity(line.product.id, e.target.value)}
                    className="tabular w-24"
                  />
                  <span className="tabular w-28 text-right">
                    {formatMoneyText(lineTotal(line.quantity.trim(), line.product.sale_price).toFixed(2))}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Quitar ${line.product.name}`}
                    onClick={() => removeLine(line.product.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-between border-t pt-3 text-lg font-semibold">
            <span>Total</span>
            <span className="tabular" data-testid="sale-total">
              {formatMoneyText(total.toFixed(2))}
            </span>
          </div>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Cobro</legend>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((method) => (
                <Button
                  key={method}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={lines.length === 0}
                  onClick={() => payAllWith(method)}
                >
                  Todo en {PAYMENT_LABELS[method].toLowerCase()}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {PAYMENT_METHODS.map((method) => (
                <div key={method}>
                  <Label htmlFor={`pay-${method}`}>{PAYMENT_LABELS[method]}</Label>
                  <Input
                    id={`pay-${method}`}
                    inputMode="decimal"
                    value={payments[method]}
                    onChange={(e) => setPayments((prev) => ({ ...prev, [method]: e.target.value }))}
                    className="tabular"
                  />
                </div>
              ))}
            </div>
            {cashPart !== null && (
              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="cash-received">Recibido en efectivo</Label>
                  <Input
                    id="cash-received"
                    inputMode="decimal"
                    value={received}
                    onChange={(e) => setReceived(e.target.value)}
                    className="tabular"
                  />
                </div>
                {change !== null && (
                  <p className="text-sm sm:col-span-2">
                    Vuelto: <strong className="tabular">{formatMoneyText(change.toFixed(2))}</strong>
                  </p>
                )}
              </div>
            )}
          </fieldset>

          <Alert message={error} />
          <Button type="submit" className="w-full" disabled={create.isPending || lines.length === 0}>
            {create.isPending ? "Registrando…" : `Cobrar ${formatMoneyText(total.toFixed(2))}`}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function CashMovementForm({ session }: { session: CashSession }) {
  const queryClient = useQueryClient()
  const add = $api.useMutation("post", "/api/v1/cash-sessions/{session_id}/movements")
  const [kind, setKind] = useState<"cash_in" | "cash_out">("cash_out")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (add.isPending) return
    const value = parseAmount(amount)
    if (value === null || new Decimal(value).lte(0)) return setError("Ingresá un monto mayor que cero.")
    if (!reason.trim()) return setError("Indicá el motivo.")
    setError(null)
    add.mutate(
      { params: { path: { session_id: session.id } }, body: { kind, amount: value, reason: reason.trim() } },
      {
        onSuccess: () => {
          setAmount("")
          setReason("")
          void invalidateCash(queryClient)
        },
        onError: (err) => setError(apiErrorMessage(apiErrorCode(err))),
      },
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          {kind === "cash_in" ? <Plus className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
          Ingreso o retiro de efectivo
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <div>
            <Label htmlFor="movement-kind">Tipo</Label>
            <NativeSelect
              id="movement-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value === "cash_in" ? "cash_in" : "cash_out")}
            >
              <option value="cash_out">Retiro</option>
              <option value="cash_in">Ingreso</option>
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="movement-amount">Monto *</Label>
            <Input
              id="movement-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="tabular"
            />
          </div>
          <div>
            <Label htmlFor="movement-reason">Motivo *</Label>
            <Input
              id="movement-reason"
              value={reason}
              maxLength={MAX_NOTE}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <Alert message={error} />
          <Button type="submit" variant="outline" className="w-full" disabled={add.isPending}>
            {add.isPending ? "Guardando…" : "Registrar"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function SessionSales({ sessionId }: { sessionId: string }) {
  const [selected, setSelected] = useState<string | null>(null)
  const sales = $api.useQuery("get", "/api/v1/sales", {
    params: { query: { cash_session_id: sessionId, page_size: SALES_PAGE_SIZE } },
  })
  const items = sales.data?.items ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-semibold">Ventas de esta caja</CardTitle>
      </CardHeader>
      <CardContent>
        {sales.isError ? (
          <Alert message={apiErrorMessage(apiErrorCode(sales.error))} />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{sales.isPending ? "Cargando…" : "Todavía no hay ventas."}</p>
        ) : (
          <ul className="divide-y text-sm">
            {items.map((sale) => (
              <li key={sale.id}>
                <button
                  type="button"
                  onClick={() => setSelected(sale.id)}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left hover:bg-muted"
                >
                  <span>
                    N.º {sale.number}
                    <span className="block text-xs text-muted-foreground">
                      {formatBusinessDateTime(sale.created_at)}
                      {sale.status === "voided" ? " · Anulada" : ""}
                    </span>
                  </span>
                  <span className={`tabular ${sale.status === "voided" ? "text-muted-foreground line-through" : ""}`}>
                    {formatMoneyText(sale.total)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {selected && <SaleDetailDialog saleId={selected} onClose={() => setSelected(null)} />}
    </Card>
  )
}

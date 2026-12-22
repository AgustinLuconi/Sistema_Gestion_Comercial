import { useState } from "react"
import { AlertTriangle, DollarSign, Package, ShoppingCart, Truck } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { NativeSelect } from "@/components/native-select"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"
import { formatCompactCurrency, formatDate } from "@/lib/format"
import { PAYMENT_LABELS } from "./cash-options"

const PRESETS = [
  { days: 7, label: "Últimos 7 días" },
  { days: 30, label: "Últimos 30 días" },
  { days: 90, label: "Últimos 90 días" },
] as const

/** "2026-12-22" de hoy en hora argentina, como corta los días el servidor. */
function todayInArgentina(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date())
}

function minusDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d - days))
  return date.toISOString().slice(0, 10)
}

function Alert({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
      {message}
    </div>
  )
}

function Stat({ label, value, icon: Icon }: { label: string; value: string; icon: typeof DollarSign }) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-4">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-2xl font-semibold">{value}</p>
        </div>
        <Icon className="h-6 w-6 text-muted-foreground" />
      </CardContent>
    </Card>
  )
}

/** Reportes del comercio: ventas del período, lo más vendido, el stock de hoy y lo comprado. */
export function ReportsScreen() {
  const today = todayInArgentina()
  const [dateTo, setDateTo] = useState(today)
  const [dateFrom, setDateFrom] = useState(minusDays(today, 29))
  const [orderBy, setOrderBy] = useState<"total" | "quantity">("total")
  const query = { date_from: dateFrom, date_to: dateTo }

  const sales = $api.useQuery("get", "/api/v1/reports/sales", { params: { query } })
  const top = $api.useQuery("get", "/api/v1/reports/top-products", {
    params: { query: { ...query, order_by: orderBy, limit: 10 } },
  })
  const inventory = $api.useQuery("get", "/api/v1/reports/inventory")
  const purchases = $api.useQuery("get", "/api/v1/reports/purchases", { params: { query } })

  const applyPreset = (days: number) => {
    setDateTo(today)
    setDateFrom(minusDays(today, days - 1))
  }
  const periodError = sales.isError ? apiErrorMessage(apiErrorCode(sales.error)) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Reportes</h1>
        <p className="text-muted-foreground">Cómo vienen las ventas, el stock y las compras.</p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="rep-from">Desde</Label>
          <Input id="rep-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="rep-to">Hasta</Label>
          <Input id="rep-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
        <div className="flex gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.days}
              type="button"
              className="rounded-md border px-3 py-2 text-sm hover:bg-muted"
              onClick={() => applyPreset(p.days)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <Alert message={periodError} />

      {sales.data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Vendido" value={formatMoneyText(sales.data.total)} icon={DollarSign} />
            <Stat label="Ventas" value={String(sales.data.sales_count)} icon={ShoppingCart} />
            <Stat label="Ticket promedio" value={formatMoneyText(sales.data.average_ticket)} icon={DollarSign} />
            <Stat
              label="Anuladas"
              value={`${sales.data.voided_count} (${formatMoneyText(sales.data.voided_total)})`}
              icon={AlertTriangle}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Ventas por día</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sales.data.by_day.map((d) => ({ day: d.day, total: Number(d.total) }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="day" tickFormatter={(v: string) => formatDate(v).split(" ").slice(0, 2).join(" ")} />
                    <YAxis tickFormatter={(v: number) => formatCompactCurrency(v)} width={60} />
                    <Tooltip
                      labelFormatter={(v) => formatDate(String(v))}
                      formatter={(v) => [formatMoneyText(String(v)), "Vendido"]}
                    />
                    <Bar dataKey="total" fill="var(--color-primary, #2563eb)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cobros por medio de pago</CardTitle>
              </CardHeader>
              <CardContent>
                {sales.data.payments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin cobros en el período.</p>
                ) : (
                  <ul className="space-y-2 text-sm" aria-label="Cobros por medio de pago">
                    {sales.data.payments.map((p) => (
                      <li key={p.method} className="flex justify-between">
                        <span>{PAYMENT_LABELS[p.method]}</span>
                        <span className="font-medium">{formatMoneyText(p.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Más vendidos</CardTitle>
            <NativeSelect
              aria-label="Ordenar más vendidos"
              className="w-auto"
              value={orderBy}
              onChange={(e) => setOrderBy(e.target.value === "quantity" ? "quantity" : "total")}
            >
              <option value="total">Por plata</option>
              <option value="quantity">Por cantidad</option>
            </NativeSelect>
          </CardHeader>
          <CardContent>
            {top.data && top.data.items.length === 0 && (
              <p className="text-sm text-muted-foreground">Sin ventas en el período.</p>
            )}
            {top.data && top.data.items.length > 0 && (
              <ol className="space-y-2 text-sm" aria-label="Productos más vendidos">
                {top.data.items.map((p) => (
                  <li key={p.product_id} className="flex justify-between gap-2">
                    <span>
                      {p.product_name} <span className="text-muted-foreground">({p.product_sku})</span>
                    </span>
                    <span className="whitespace-nowrap font-medium">
                      {formatQuantityText(p.quantity)} · {formatMoneyText(p.total)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Package className="h-4 w-4" /> Stock hoy
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {inventory.isError && <Alert message={apiErrorMessage(apiErrorCode(inventory.error))} />}
            {inventory.data && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <p>
                    Valor al costo: <span className="font-medium">{formatMoneyText(inventory.data.value_at_cost)}</span>
                  </p>
                  <p>
                    Valor a precio de venta:{" "}
                    <span className="font-medium">{formatMoneyText(inventory.data.value_at_sale_price)}</span>
                  </p>
                  <p>Productos activos: {inventory.data.active_products}</p>
                  <p>
                    Sin stock: {inventory.data.out_of_stock_count} · Bajo mínimo: {inventory.data.low_stock_count}
                  </p>
                </div>
                {inventory.data.alerts.length > 0 && (
                  <ul className="divide-y rounded-lg border" aria-label="Productos para reponer">
                    {inventory.data.alerts.map((a) => (
                      <li key={a.product_id} className="flex items-center justify-between px-3 py-2">
                        <span>
                          {a.name} <span className="text-muted-foreground">({a.sku})</span>
                        </span>
                        {Number(a.stock_quantity) === 0 ? (
                          <Badge variant="destructive">Sin stock</Badge>
                        ) : (
                          <Badge variant="secondary">
                            {formatQuantityText(a.stock_quantity)} de {formatQuantityText(a.min_stock ?? "0")}
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Truck className="h-4 w-4" /> Compras recibidas
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {purchases.data && purchases.data.suppliers.length === 0 && (
            <p className="text-muted-foreground">No se recibieron compras en el período.</p>
          )}
          {purchases.data && purchases.data.suppliers.length > 0 && (
            <>
              <ul className="space-y-2" aria-label="Compras por proveedor">
                {purchases.data.suppliers.map((s) => (
                  <li key={s.supplier_id} className="flex justify-between">
                    <span>
                      {s.supplier_name}{" "}
                      <span className="text-muted-foreground">
                        ({s.receipts_count} {s.receipts_count === 1 ? "recepción" : "recepciones"})
                      </span>
                    </span>
                    <span className="font-medium">{formatMoneyText(s.total_ars)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-right font-medium">Total: {formatMoneyText(purchases.data.total_ars)}</p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

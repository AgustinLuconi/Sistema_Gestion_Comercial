import { useState } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts"
import {
  AlertTriangle,
  ArrowRight,
  CreditCard,
  DollarSign,
  Package,
  Plus,
  Target,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// Datos simulados para el dashboard argentino
const todayMetrics = {
  sales: { amount: 125000, transactions: 47, growth: 12.5 },
  profitMargin: 22,
  profitTarget: 30,
  inventory: { totalValue: 2847350, lowStock: 8, outOfStock: 3 },
  customers: { total: 1247, new: 5, returning: 42, vip: 23 },
}

type Period = "today" | "week" | "month"

interface SalesPoint {
  day: string
  sales: number
  profit: number
  products: string[]
  growth: number
}

const periods: { value: Period; label: string; chartTitle: string }[] = [
  { value: "today", label: "Hoy", chartTitle: "Ventas de la semana" },
  { value: "week", label: "Semana", chartTitle: "Ventas por semana" },
  { value: "month", label: "Mes", chartTitle: "Ventas por mes" },
]

const salesDataByPeriod: Record<Period, SalesPoint[]> = {
  today: [
    { day: "Lun", sales: 85000, profit: 18700, products: ["Laptop Dell XPS 13", "Mouse Logitech"], growth: -5.2 },
    { day: "Mar", sales: 92000, profit: 20240, products: ["Monitor Samsung", "Teclado Corsair"], growth: 8.1 },
    { day: "Mié", sales: 78000, profit: 17160, products: ["Impresora Canon", "Mouse Logitech"], growth: -12.3 },
    { day: "Jue", sales: 105000, profit: 23100, products: ["Laptop Dell XPS 13", "Monitor Samsung"], growth: 15.7 },
    { day: "Vie", sales: 125000, profit: 27500, products: ["Laptop Dell XPS 13", "Teclado Corsair", "Mouse Logitech"], growth: 19.0 },
    { day: "Sáb", sales: 145000, profit: 31900, products: ["Monitor Samsung", "Impresora Canon"], growth: 22.5 },
    { day: "Dom", sales: 67000, profit: 14740, products: ["Mouse Logitech"], growth: -18.2 },
  ],
  week: [
    { day: "Sem 1", sales: 650000, profit: 143000, products: ["Laptops", "Monitores"], growth: 8.5 },
    { day: "Sem 2", sales: 720000, profit: 158400, products: ["Periféricos", "Impresoras"], growth: 10.8 },
    { day: "Sem 3", sales: 680000, profit: 149600, products: ["Laptops", "Accesorios"], growth: 4.6 },
    { day: "Sem 4", sales: 780000, profit: 171600, products: ["Monitores", "Teclados"], growth: 14.7 },
  ],
  month: [
    { day: "Ene", sales: 2400000, profit: 528000, products: ["Computadoras", "Periféricos"], growth: 12.3 },
    { day: "Feb", sales: 2600000, profit: 572000, products: ["Monitores", "Impresoras"], growth: 8.3 },
    { day: "Mar", sales: 2800000, profit: 616000, products: ["Laptops", "Accesorios"], growth: 7.7 },
    { day: "Abr", sales: 2750000, profit: 605000, products: ["Periféricos", "Software"], growth: -1.8 },
  ],
}

const paymentMethods = [
  { name: "Tarjeta", share: 52, amount: 65000, swatch: "bg-info" },
  { name: "Efectivo", share: 36, amount: 45000, swatch: "bg-primary" },
  { name: "Transferencia", share: 12, amount: 15000, swatch: "bg-warning" },
]

const topProducts = [
  { name: "Laptop Dell XPS 13", sold: 12, revenue: 504000, profit: 110880 },
  { name: 'Monitor Samsung 24"', sold: 18, revenue: 405000, profit: 89100 },
  { name: "Teclado Corsair K95", sold: 8, revenue: 176000, profit: 38720 },
  { name: "Mouse Logitech MX Master", sold: 35, revenue: 140000, profit: 30800 },
]

const attentionItems: {
  title: string
  icon: LucideIcon
  tone: "danger" | "warning" | "neutral"
  to: "/productos" | "/proveedores" | "/ordenes-de-compra"
  linkLabel: string
}[] = [
  {
    title: `${todayMetrics.inventory.lowStock} productos con stock bajo`,
    icon: AlertTriangle,
    tone: "danger",
    to: "/productos",
    linkLabel: "Revisar inventario",
  },
  {
    title: "2 pagos a proveedores vencidos",
    icon: CreditCard,
    tone: "warning",
    to: "/proveedores",
    linkLabel: "Ver proveedores",
  },
  {
    title: "6 órdenes de compra pendientes",
    icon: Truck,
    tone: "neutral",
    to: "/ordenes-de-compra",
    linkLabel: "Ver órdenes",
  },
]

const toneStyles = {
  danger: "bg-destructive-soft text-destructive",
  warning: "bg-warning-soft text-warning",
  neutral: "bg-muted text-foreground",
}

const money = (n: number) => `$${n.toLocaleString("es-AR")}`
const shortMoney = (n: number) => (n === 0 ? "$0" : n >= 1_000_000 ? `$${n / 1_000_000}M` : `$${n / 1000}k`)
const cardClass = "rounded-xl border bg-card text-card-foreground shadow-[0_1px_2px_rgb(16_24_40/0.04)]"

function KpiCard({
  label,
  icon: Icon,
  iconClass,
  value,
  children,
}: {
  label: string
  icon: LucideIcon
  iconClass: string
  value: string
  children: React.ReactNode
}) {
  return (
    <article className={cn(cardClass, "flex flex-col gap-3.5 p-5")}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", iconClass)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="tabular text-[28px] font-bold leading-none tracking-tight">{value}</p>
      <div className="text-sm">{children}</div>
    </article>
  )
}

function SalesTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: { payload: SalesPoint }[]
  label?: string
}) {
  if (!active || !payload?.length) return null
  const data = payload[0].payload
  const up = data.growth > 0
  return (
    <div className="min-w-48 rounded-[10px] border bg-popover p-3 text-sm text-popover-foreground shadow-lg">
      <p className="font-semibold">{label}</p>
      <div className="mt-1.5 space-y-0.5">
        <p className="flex justify-between gap-4">
          <span className="text-muted-foreground">Ventas</span>
          <span className="tabular font-semibold">{money(data.sales)}</span>
        </p>
        <p className="flex justify-between gap-4">
          <span className="text-muted-foreground">Ganancia</span>
          <span className="tabular font-semibold">{money(data.profit)}</span>
        </p>
      </div>
      <p className={cn("mt-1.5 flex items-center gap-1 text-xs", up ? "text-success" : "text-destructive")}>
        {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
        {up ? "+" : ""}
        {data.growth}% vs período anterior
      </p>
      <p className="mt-2 text-xs text-muted-foreground">{data.products.join(" · ")}</p>
    </div>
  )
}

export function EnhancedDashboard() {
  const navigate = useNavigate()
  const [period, setPeriod] = useState<Period>("today")

  const salesData = salesDataByPeriod[period]
  const periodInfo = periods.find((p) => p.value === period) ?? periods[0]
  const totalSales = salesData.reduce((sum, d) => sum + d.sales, 0)
  const totalProfit = salesData.reduce((sum, d) => sum + d.profit, 0)
  const totalCollected = paymentMethods.reduce((sum, m) => sum + m.amount, 0)
  const today = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })

  return (
    <div className="h-full overflow-auto bg-background text-foreground">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-6 px-4 py-6 md:px-8 md:py-7">
        {/* Encabezado */}
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-1 text-sm text-muted-foreground first-letter:uppercase">{today}</p>
            <h1 className="text-[28px] font-bold leading-tight tracking-tight">Dashboard comercial</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label="Período" className="flex gap-0.5 rounded-[10px] bg-secondary p-1">
              {periods.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={period === p.value}
                  onClick={() => setPeriod(p.value)}
                  className={cn(
                    "h-8 rounded-[7px] px-3.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    period === p.value
                      ? "bg-card font-semibold text-foreground shadow-sm"
                      : "font-medium text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <Button onClick={() => navigate({ to: "/caja" })}>
              <Plus className="h-4 w-4" />
              Nueva venta
            </Button>
          </div>
        </section>

        {/* Indicadores */}
        <section aria-label="Indicadores" className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <KpiCard
            label="Ventas de hoy"
            icon={DollarSign}
            iconClass="bg-primary/10 text-primary"
            value={money(todayMetrics.sales.amount)}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success">
                ▲ {todayMetrics.sales.growth.toLocaleString("es-AR")}%
              </span>
              <span className="text-muted-foreground">{todayMetrics.sales.transactions} transacciones</span>
            </div>
          </KpiCard>

          <KpiCard
            label="Margen de ganancia"
            icon={Target}
            iconClass="bg-info-soft text-info"
            value={`${todayMetrics.profitMargin.toLocaleString("es-AR", { minimumFractionDigits: 1 })}%`}
          >
            <div className="flex flex-col gap-1.5">
              <div className="h-1.5 rounded-full bg-secondary">
                <div
                  className="h-1.5 rounded-full bg-info"
                  style={{ width: `${(todayMetrics.profitMargin / todayMetrics.profitTarget) * 100}%` }}
                />
              </div>
              <span className="text-xs text-muted-foreground">Objetivo mensual: {todayMetrics.profitTarget}%</span>
            </div>
          </KpiCard>

          <KpiCard
            label="Valor de inventario"
            icon={Package}
            iconClass="bg-warning-soft text-warning"
            value={money(todayMetrics.inventory.totalValue)}
          >
            <Link to="/productos" className="flex flex-wrap items-center gap-2" aria-label="Ver productos con poco stock">
              <span className="rounded-full bg-warning-soft px-2 py-0.5 font-semibold text-warning">
                {todayMetrics.inventory.lowStock} stock bajo
              </span>
              <span className="rounded-full bg-destructive-soft px-2 py-0.5 font-semibold text-destructive">
                {todayMetrics.inventory.outOfStock} sin stock
              </span>
            </Link>
          </KpiCard>

          <KpiCard
            label="Clientes"
            icon={Users}
            iconClass="bg-violet-soft text-violet"
            value={todayMetrics.customers.total.toLocaleString("es-AR")}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success">
                +{todayMetrics.customers.new} nuevos
              </span>
              <span className="text-muted-foreground">
                {todayMetrics.customers.returning} recurrentes · {todayMetrics.customers.vip} VIP
              </span>
            </div>
          </KpiCard>
        </section>

        {/* Ventas y métodos de pago */}
        <section className="flex flex-wrap gap-4">
          <article className={cn(cardClass, "flex min-w-0 flex-[2_1_520px] flex-col gap-5 px-6 py-5")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">{periodInfo.chartTitle}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Total <span className="tabular font-semibold text-foreground">{money(totalSales)}</span> · ganancia{" "}
                  <span className="tabular font-semibold text-foreground">{money(totalProfit)}</span>
                </p>
              </div>
              <div className="flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-primary" />
                  Ventas
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-primary/35" />
                  Ganancia
                </span>
              </div>
            </div>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesData} barGap={4} margin={{ top: 4, right: 0, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={shortMoney} tickLine={false} axisLine={false} width={56} />
                  <Tooltip content={<SalesTooltip />} />
                  <Bar dataKey="sales" className="chart-primary" fill="#0F766E" radius={[6, 6, 2, 2]} maxBarSize={26} />
                  <Bar
                    dataKey="profit"
                    className="chart-primary-soft"
                    fill="#9CCFC6"
                    radius={[6, 6, 2, 2]}
                    maxBarSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </article>

          <article className={cn(cardClass, "flex min-w-0 flex-[1_1_300px] flex-col gap-5 px-6 py-5")}>
            <div>
              <h2 className="text-base font-semibold">Métodos de pago</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Cobrado hoy <span className="tabular font-semibold text-foreground">{money(totalCollected)}</span>
              </p>
            </div>
            <div className="flex h-3 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
              {paymentMethods.map((m) => (
                <div key={m.name} className={m.swatch} style={{ width: `${m.share}%` }} />
              ))}
            </div>
            <ul className="flex flex-col">
              {paymentMethods.map((m) => (
                <li key={m.name} className="flex items-center gap-3 border-b py-3 last:border-b-0">
                  <span className={cn("h-2.5 w-2.5 rounded-[3px]", m.swatch)} />
                  <span className="flex-1 font-medium">{m.name}</span>
                  <span className="tabular font-semibold">{money(m.amount)}</span>
                  <span className="tabular w-10 text-right text-muted-foreground">{m.share}%</span>
                </li>
              ))}
            </ul>
            <Link
              to="/caja"
              className="mt-auto flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
            >
              Ver control de caja <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </article>
        </section>

        {/* Productos más vendidos y alertas */}
        <section className="flex flex-wrap gap-4">
          <article className={cn(cardClass, "flex min-w-0 flex-[2_1_520px] flex-col gap-3 pb-2 pt-5")}>
            <div className="flex items-center justify-between px-6">
              <h2 className="text-base font-semibold">Productos más vendidos</h2>
              <Link to="/productos" className="text-sm font-semibold text-primary hover:underline">
                Ver todos
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-sm">
                <thead>
                  <tr className="bg-muted/60 text-left text-xs text-muted-foreground">
                    <th className="border-y px-6 py-2.5 font-medium">Producto</th>
                    <th className="border-y px-3 py-2.5 text-right font-medium">Unidades</th>
                    <th className="border-y px-3 py-2.5 text-right font-medium">Ingresos</th>
                    <th className="border-y px-6 py-2.5 text-right font-medium">Ganancia</th>
                  </tr>
                </thead>
                <tbody>
                  {topProducts.map((p, i) => (
                    <tr key={p.name} className="border-b border-border/60 last:border-b-0 hover:bg-muted/40">
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-3">
                          <span className="tabular flex h-7 w-7 items-center justify-center rounded-lg bg-secondary text-xs font-semibold text-muted-foreground">
                            {i + 1}
                          </span>
                          <span className="font-medium">{p.name}</span>
                        </div>
                      </td>
                      <td className="tabular px-3 py-3 text-right text-muted-foreground">{p.sold}</td>
                      <td className="tabular px-3 py-3 text-right font-semibold">{money(p.revenue)}</td>
                      <td className="tabular px-6 py-3 text-right font-semibold text-success">{money(p.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article className={cn(cardClass, "flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 px-6 py-5")}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Requiere atención</h2>
              <span className="tabular rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-semibold text-destructive">
                {attentionItems.length}
              </span>
            </div>
            {attentionItems.map((a) => {
              const Icon = a.icon
              return (
                <div key={a.title} className={cn("flex gap-3 rounded-[10px] p-3", toneStyles[a.tone])}>
                  <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold">{a.title}</p>
                    <Link to={a.to} className="text-sm underline underline-offset-2 opacity-90 hover:opacity-100">
                      {a.linkLabel}
                    </Link>
                  </div>
                </div>
              )
            })}
            <p className="mt-auto flex items-center gap-2 text-sm text-success">
              <span className="h-2 w-2 rounded-full bg-success" />
              Sincronización e-commerce al día
            </p>
          </article>
        </section>
      </div>
    </div>
  )
}

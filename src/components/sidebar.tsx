import { Link } from "@tanstack/react-router"
import { Package, Users, FileText, Settings, Home, ShoppingCart, UserCheck, Calculator, CreditCard } from "lucide-react"
import { cn } from "@/lib/utils"

// `as const` mantiene cada `to` como literal para que el router verifique las rutas al compilar.
const menuItems = [
  { to: "/dashboard", label: "Dashboard", icon: Home },
  { to: "/productos", label: "Productos", icon: Package },
  { to: "/ordenes-de-compra", label: "Órdenes de Compra", icon: ShoppingCart },
  { to: "/proveedores", label: "Proveedores", icon: Users },
  { to: "/clientes", label: "Clientes", icon: UserCheck },
  { to: "/caja", label: "Caja", icon: CreditCard },
  { to: "/calculadora", label: "Calculadora", icon: Calculator },
  { to: "/reportes", label: "Reportes", icon: FileText },
  { to: "/configuracion", label: "Configuración", icon: Settings },
] as const

const linkBase = "w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left transition-colors"

export function Sidebar() {
  return (
    <div className="w-64 bg-slate-600 text-white flex flex-col">
      <div className="p-6 border-b border-slate-500">
        <h1 className="text-xl font-semibold">Sistema Comercial</h1>
        <p className="text-sm text-slate-300">Gestión Inteligente</p>
      </div>

      <nav className="flex-1 p-4">
        <ul className="space-y-2">
          {menuItems.map((item) => {
            const Icon = item.icon
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className={cn(linkBase)}
                  activeProps={{ className: "bg-green-500 text-white" }}
                  inactiveProps={{ className: "text-slate-200 hover:bg-slate-500 hover:text-white" }}
                >
                  <Icon className="w-5 h-5" />
                  <span className="font-medium">{item.label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="p-4 border-t border-slate-500">
        <div className="text-xs text-slate-400">
          <p>Sistema v2.0</p>
          <p>Mercado Argentino</p>
        </div>
      </div>
    </div>
  )
}

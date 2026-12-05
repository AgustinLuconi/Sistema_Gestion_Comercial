import {
  BarChart3,
  Calculator,
  CreditCard,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react"

export interface NavItem {
  to:
    | "/dashboard"
    | "/productos"
    | "/ordenes-de-compra"
    | "/proveedores"
    | "/clientes"
    | "/caja"
    | "/calculadora"
    | "/reportes"
    | "/configuracion"
  label: string
  icon: LucideIcon
}

export interface NavSection {
  /** Sin título: la sección se muestra sin encabezado (p. ej. el Dashboard). */
  title?: string
  items: NavItem[]
}

export const navSections: NavSection[] = [
  { items: [{ to: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    title: "Inventario",
    items: [
      { to: "/productos", label: "Productos", icon: Package },
      { to: "/ordenes-de-compra", label: "Órdenes de compra", icon: ShoppingCart },
      { to: "/proveedores", label: "Proveedores", icon: Truck },
    ],
  },
  {
    title: "Ventas",
    items: [
      { to: "/caja", label: "Caja", icon: CreditCard },
      { to: "/clientes", label: "Clientes", icon: Users },
      { to: "/calculadora", label: "Calculadora de precios", icon: Calculator },
    ],
  },
  {
    title: "Análisis",
    items: [{ to: "/reportes", label: "Reportes", icon: BarChart3 }],
  },
]

export const settingsItem: NavItem = { to: "/configuracion", label: "Configuración", icon: Settings }

/** Sección y nombre de la pantalla para la ruta de navegación de la barra superior. */
export function findNavItem(pathname: string): { section?: string; item?: NavItem } {
  if (pathname.startsWith(settingsItem.to)) return { item: settingsItem }
  for (const section of navSections) {
    const item = section.items.find((i) => pathname.startsWith(i.to))
    if (item) return { section: section.title, item }
  }
  return {}
}

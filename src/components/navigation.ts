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

import type { components } from "@/api/schema"

export type Permission = components["schemas"]["Permission"]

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
  /** Permiso que exige la pantalla; de aquí se derivan menú, buscador, enlaces y guardas. */
  permission: Permission
}

export interface NavSection {
  /** Sin título: la sección se muestra sin encabezado (p. ej. el Dashboard). */
  title?: string
  items: NavItem[]
}

export const navSections: NavSection[] = [
  { items: [{ to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "reports.view" }] },
  {
    title: "Inventario",
    items: [
      { to: "/productos", label: "Productos", icon: Package, permission: "catalog.manage" },
      { to: "/ordenes-de-compra", label: "Órdenes de compra", icon: ShoppingCart, permission: "purchasing.manage" },
      { to: "/proveedores", label: "Proveedores", icon: Truck, permission: "catalog.manage" },
    ],
  },
  {
    title: "Ventas",
    items: [
      { to: "/caja", label: "Caja", icon: CreditCard, permission: "sales.create" },
      { to: "/clientes", label: "Clientes", icon: Users, permission: "catalog.manage" },
      { to: "/calculadora", label: "Calculadora de precios", icon: Calculator, permission: "catalog.manage" },
    ],
  },
  {
    title: "Análisis",
    items: [{ to: "/reportes", label: "Reportes", icon: BarChart3, permission: "reports.view" }],
  },
]

export const settingsItem: NavItem = { to: "/configuracion", label: "Configuración", icon: Settings, permission: "settings.manage" }

/** Coincide con `path` igual a `to` o hijo suyo por segmento (`/caja/1`, no `/cajas`). */
export function matchesNavItem(item: NavItem, path: string): boolean {
  return path === item.to || path.startsWith(item.to + "/")
}

/** Sección y nombre de la pantalla para la ruta de navegación de la barra superior. */
export function findNavItem(pathname: string): { section?: string; item?: NavItem } {
  if (matchesNavItem(settingsItem, pathname)) return { item: settingsItem }
  for (const section of navSections) {
    const item = section.items.find((i) => matchesNavItem(i, pathname))
    if (item) return { section: section.title, item }
  }
  return {}
}

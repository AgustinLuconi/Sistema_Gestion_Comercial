import {
  matchesNavItem,
  navSections,
  settingsItem,
  type NavItem,
  type NavSection,
  type Permission,
} from "@/components/navigation"

const allItems: NavItem[] = [...navSections.flatMap((s) => s.items), settingsItem]

function has(permissions: readonly Permission[], item: NavItem): boolean {
  return permissions.includes(item.permission)
}

/** Sin query ni hash ni barras finales; la raíz queda como "/". */
function normalizePath(path: string): string {
  const clean = path.split(/[?#]/, 1)[0].replace(/\/+$/, "")
  return clean === "" ? "/" : clean
}

/** La coincidencia es por segmento (`/caja/1` sí, `/cajas` no); ver `matchesNavItem`. */
export function canAccess(permissions: readonly Permission[], path: string): boolean {
  const item = allItems.find((i) => matchesNavItem(i, normalizePath(path)))
  return item !== undefined && has(permissions, item)
}

export function firstAllowedPath(permissions: readonly Permission[]): NavItem["to"] | null {
  return allItems.find((i) => has(permissions, i))?.to ?? null
}

export function visibleSections(permissions: readonly Permission[]): NavSection[] {
  return navSections
    .map((s) => ({ ...s, items: s.items.filter((i) => has(permissions, i)) }))
    .filter((s) => s.items.length > 0)
}

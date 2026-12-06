import {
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

/** Coincide con `path` igual a `to` o hijo suyo por segmento (`/caja/1`, no `/cajas`). */
export function canAccess(permissions: readonly Permission[], path: string): boolean {
  const item = allItems.find((i) => path === i.to || path.startsWith(i.to + "/"))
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

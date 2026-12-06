import { describe, expect, it } from "vitest"

import { navSections, settingsItem, type Permission } from "@/components/navigation"

import { canAccess, firstAllowedPath, visibleSections } from "./access"

// Permisos por rol, copiados a mano de la tabla de la sección 6 del spec.
const cashier: Permission[] = ["catalog.read", "sales.create", "cash.own"]
const admin: Permission[] = [
  ...cashier,
  "cash.all",
  "sales.void",
  "catalog.manage",
  "purchasing.manage",
  "reports.view",
]
const owner: Permission[] = [...admin, "settings.manage", "users.manage"]

const allPaths = [...navSections.flatMap((s) => s.items), settingsItem].map((i) => i.to)

const validPermissions = [
  "catalog.read",
  "sales.create",
  "cash.own",
  "cash.all",
  "sales.void",
  "catalog.manage",
  "purchasing.manage",
  "reports.view",
  "settings.manage",
  "users.manage",
]

describe("access", () => {
  it("cashier can only access /caja", () => {
    const allowed = allPaths.filter((p) => canAccess(cashier, p))
    expect(allowed).toEqual(["/caja"])
  })

  it("cashier first allowed path is /caja", () => {
    expect(firstAllowedPath(cashier)).toBe("/caja")
  })

  it("cashier sees one section with one item", () => {
    const sections = visibleSections(cashier)
    expect(sections).toHaveLength(1)
    expect(sections[0].title).toBe("Ventas")
    expect(sections[0].items.map((i) => i.label)).toEqual(["Caja"])
  })

  it("admin can access everything except /configuracion", () => {
    const denied = allPaths.filter((p) => !canAccess(admin, p))
    expect(denied).toEqual(["/configuracion"])
  })

  it("owner can access every route and sees all four sections", () => {
    expect(allPaths.every((p) => canAccess(owner, p))).toBe(true)
    expect(visibleSections(owner)).toHaveLength(4)
  })

  it("unknown path is denied", () => {
    expect(canAccess(owner, "/desconocida")).toBe(false)
  })

  it("/cajas is not matched by /caja", () => {
    expect(canAccess(cashier, "/cajas")).toBe(false)
    expect(canAccess(owner, "/cajas")).toBe(false)
  })

  it("/caja/123 is allowed for a cashier", () => {
    expect(canAccess(cashier, "/caja/123")).toBe(true)
  })

  it("normaliza barra final, query y hash", () => {
    for (const p of ["/caja/", "/caja?x=1", "/caja#h", "/caja/?x=1#h", "/caja//"]) {
      expect(canAccess(cashier, p)).toBe(true)
    }
    expect(canAccess(cashier, "/cajas/")).toBe(false)
  })

  it("la raíz no queda vacía", () => {
    expect(canAccess(owner, "/")).toBe(false)
    expect(canAccess(owner, "/?x=1")).toBe(false)
    expect(canAccess(owner, "")).toBe(false)
  })

  it("no permissions: first allowed path is null and no sections", () => {
    expect(firstAllowedPath([])).toBeNull()
    expect(visibleSections([])).toEqual([])
  })

  it("every nav item requires a permission the backend defines", () => {
    for (const item of [...navSections.flatMap((s) => s.items), settingsItem]) {
      expect(validPermissions).toContain(item.permission)
    }
  })
})

import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { Store } from "lucide-react"
import { canAccess, visibleSections } from "@/auth/access"
import { ROLE_LABELS } from "@/auth/roles"
import { useAuth } from "@/auth/use-auth"
import { settingsItem, type NavItem } from "@/components/navigation"

const linkBase =
  "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className={linkBase}
      activeProps={{ className: "bg-primary/10 text-primary font-semibold" }}
      inactiveProps={{
        className: "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      }}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
      <span className="truncate">{item.label}</span>
    </Link>
  )
}

/** Contenido de la barra lateral: se usa fijo en escritorio y dentro de un panel en móvil. */
export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { me, logout } = useAuth()
  const permissions = me?.permissions ?? []
  const [loggingOut, setLoggingOut] = useState(false)
  const tenantName = me?.tenant.name ?? ""
  return (
    <div className="flex h-full flex-col gap-6 px-4 py-5">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-3 px-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground shadow-sm">
          <Store className="h-5 w-5" strokeWidth={2} />
        </span>
        <span className="leading-tight">
          <span className="block text-[15px] font-bold tracking-tight text-foreground">Sistema Comercial</span>
          <span className="block text-xs text-muted-foreground">Gestión inteligente</span>
        </span>
      </Link>

      <nav aria-label="Principal" className="flex flex-1 flex-col gap-5 overflow-y-auto">
        {visibleSections(permissions).map((section, i) => (
          <div key={section.title ?? i} className="flex flex-col gap-0.5">
            {section.title && (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {section.title}
              </p>
            )}
            {section.items.map((item) => (
              <NavLink key={item.to} item={item} onNavigate={onNavigate} />
            ))}
          </div>
        ))}
      </nav>

      <div className="flex flex-col gap-3 border-t border-sidebar-border pt-4">
        {canAccess(permissions, settingsItem.to) && <NavLink item={settingsItem} onNavigate={onNavigate} />}
        <div className="flex flex-col gap-2 rounded-[10px] bg-muted px-3 py-2.5">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-info-soft text-xs font-semibold text-info">
              {tenantName.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1 text-xs leading-tight">
              <p className="truncate font-semibold text-foreground">{tenantName}</p>
              <p className="text-muted-foreground">{me ? ROLE_LABELS[me.role] : ""}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => {
              setLoggingOut(true)
              // El estado vuelve solo si el logout falla; si sale bien la sesión se desmonta.
              void logout().finally(() => setLoggingOut(false))
            }}
            className="rounded-md px-2 py-1 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            {loggingOut ? "Cerrando…" : "Cerrar sesión"}
          </button>
        </div>
      </div>
    </div>
  )
}

export function Sidebar() {
  return (
    <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar md:block">
      <SidebarContent />
    </aside>
  )
}

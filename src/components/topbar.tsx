import { useEffect, useState } from "react"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { ChevronRight, Menu, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { ThemeToggle } from "@/components/theme-toggle"
import { SidebarContent } from "@/components/sidebar"
import { canAccess, visibleSections } from "@/auth/access"
import { useAuth } from "@/auth/use-auth"
import { findNavItem, settingsItem } from "@/components/navigation"

export function Topbar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const permissions = useAuth().me?.permissions ?? []
  const { section, item } = findNavItem(pathname)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  // Ctrl+K / ⌘K abre el buscador de secciones.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setSearchOpen((open) => !open)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return (
    <header className="z-20 flex h-16 shrink-0 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-md md:px-8">
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir menú">
            <Menu className="h-5 w-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-72 bg-sidebar p-0">
          <SheetTitle className="sr-only">Menú principal</SheetTitle>
          <SidebarContent onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      <nav aria-label="Ruta" className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-muted-foreground">
        <Link to="/" className="hidden transition-colors hover:text-foreground sm:inline">
          Inicio
        </Link>
        {section && (
          <>
            <ChevronRight className="hidden h-3.5 w-3.5 sm:inline" aria-hidden="true" />
            <span className="hidden sm:inline">{section}</span>
          </>
        )}
        {item && (
          <>
            <ChevronRight className="hidden h-3.5 w-3.5 sm:inline" aria-hidden="true" />
            <span className="truncate font-medium text-foreground">{item.label}</span>
          </>
        )}
      </nav>

      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        className="flex h-10 items-center gap-2 rounded-[10px] border bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-input hover:text-foreground sm:w-72"
      >
        <Search className="h-4 w-4" />
        <span className="hidden flex-1 text-left sm:inline">Ir a una sección…</span>
        <kbd className="hidden rounded-md border bg-muted px-1.5 font-sans text-[11px] text-muted-foreground sm:inline">
          Ctrl K
        </kbd>
      </button>

      <ThemeToggle />

      <CommandDialog open={searchOpen} onOpenChange={setSearchOpen}>
        <CommandInput placeholder="Buscar una sección…" />
        <CommandList>
          <CommandEmpty>Sin resultados.</CommandEmpty>
          {[
            ...visibleSections(permissions),
            ...(canAccess(permissions, settingsItem.to) ? [{ title: "Sistema", items: [settingsItem] }] : []),
          ].map((s) => (
            <CommandGroup key={s.title ?? "General"} heading={s.title ?? "General"}>
              {s.items.map((i) => {
                const Icon = i.icon
                return (
                  <CommandItem
                    key={i.to}
                    value={i.label}
                    onSelect={() => {
                      setSearchOpen(false)
                      void navigate({ to: i.to })
                    }}
                  >
                    <Icon className="mr-2 h-4 w-4" />
                    {i.label}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </header>
  )
}

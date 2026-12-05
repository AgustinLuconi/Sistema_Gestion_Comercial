import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { ThemeContext, type ResolvedTheme, type Theme } from "@/hooks/use-theme"

// Misma clave que usa el script de index.html, que aplica el tema antes del primer pintado.
const STORAGE_KEY = "theme"
const DARK_QUERY = "(prefers-color-scheme: dark)"

function readStoredTheme(fallback: Theme): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === "light" || stored === "dark" || stored === "system") return stored
  } catch {
    // localStorage puede no estar disponible (modo privado, políticas del navegador).
  }
  return fallback
}

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light"
}

function applyTheme(resolved: ResolvedTheme, disableTransition: boolean) {
  const root = document.documentElement
  let style: HTMLStyleElement | undefined
  if (disableTransition) {
    // Evita que todo el UI anime al cambiar de tema.
    style = document.createElement("style")
    style.textContent = "*,*::before,*::after{transition:none!important}"
    document.head.appendChild(style)
  }
  root.classList.remove("light", "dark")
  root.classList.add(resolved)
  root.style.colorScheme = resolved
  if (style) {
    void window.getComputedStyle(document.body) // fuerza el reflow antes de quitar el estilo
    setTimeout(() => style.remove(), 1)
  }
}

interface ThemeProviderProps {
  children: ReactNode
  defaultTheme?: Theme
  disableTransitionOnChange?: boolean
}

export function ThemeProvider({ children, defaultTheme = "system", disableTransitionOnChange = false }: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() => readStoredTheme(defaultTheme))
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme)
  const resolvedTheme = theme === "system" ? systemTheme : theme

  // Sigue los cambios de preferencia del sistema operativo.
  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY)
    const onChange = () => setSystemTheme(media.matches ? "dark" : "light")
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

  // Mantiene sincronizadas varias pestañas abiertas.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setThemeState(readStoredTheme(defaultTheme))
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [defaultTheme])

  useEffect(() => {
    applyTheme(resolvedTheme, disableTransitionOnChange)
  }, [resolvedTheme, disableTransitionOnChange])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Sin persistencia: el tema sigue aplicándose durante la sesión.
    }
  }, [])

  const value = useMemo(() => ({ theme, resolvedTheme, setTheme }), [theme, resolvedTheme, setTheme])

  return <ThemeContext value={value}>{children}</ThemeContext>
}

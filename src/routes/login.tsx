import { useState, type FormEvent } from "react"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { Store } from "lucide-react"
import { firstAllowedPath } from "@/auth/access"
import { ROLE_LABELS } from "@/auth/roles"
import type { LoginErrorCode, Membership } from "@/auth/session"
import { useAuth } from "@/auth/use-auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const Route = createFileRoute("/login")({
  beforeLoad: ({ context }) => {
    const path = context.auth.me ? firstAllowedPath(context.auth.me.permissions) : null
    if (path) throw redirect({ to: path, replace: true })
  },
  component: LoginPage,
})

const ERROR_MESSAGES: Record<LoginErrorCode, string> = {
  invalid_credentials: "Correo o contraseña incorrectos.",
  throttled: "Demasiados intentos, esperá unos minutos.",
  tenant_suspended: "Este comercio está suspendido. Contactá al soporte.",
  membership_disabled: "Tu acceso a este comercio está deshabilitado.",
  unknown: "No pudimos iniciar sesión. Probá de nuevo en un momento.",
}

function LoginPage() {
  const auth = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [memberships, setMemberships] = useState<Membership[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function submit(tenantId?: string) {
    setSubmitting(true)
    setError(null)
    try {
      const result = await auth.login({ email, password, tenant_id: tenantId })
      if (result.kind === "ok") {
        setPassword("")
        await navigate({ to: firstAllowedPath(result.me.permissions) ?? "/login", replace: true })
      } else if (result.kind === "choose_tenant") {
        setMemberships(result.memberships)
      } else {
        setError(ERROR_MESSAGES[result.code])
      }
    } finally {
      setSubmitting(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void submit()
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground shadow-sm">
            <Store className="h-5 w-5" strokeWidth={2} />
          </span>
          <div className="leading-tight">
            <h1 className="text-[15px] font-bold tracking-tight">Sistema Comercial</h1>
            <p className="text-xs text-muted-foreground">Iniciá sesión para continuar</p>
          </div>
        </div>

        {memberships ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">Elegí el comercio</p>
            {memberships.map((m) => (
              <Button
                key={m.tenant_id}
                type="button"
                variant="outline"
                className="h-auto justify-between py-2.5"
                disabled={submitting}
                onClick={() => void submit(m.tenant_id)}
              >
                <span className="truncate">{m.tenant_name}</span>
                <span className="text-xs text-muted-foreground">{ROLE_LABELS[m.role]}</span>
              </Button>
            ))}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="button" variant="ghost" onClick={() => setMemberships(null)}>
              Volver
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Correo electrónico</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">Contraseña</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={submitting}>
              {submitting ? "Ingresando…" : "Ingresar"}
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}

import type React from "react"
import { useState } from "react"
import { Building, CreditCard, Mail, MapPin, Phone, User } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import type { components } from "@/api/schema"
import { $api } from "@/api/query"
import { NativeSelect } from "@/components/native-select"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export type Supplier = components["schemas"]["SupplierOut"]
type SupplierCreate = components["schemas"]["SupplierCreate"]
type SupplierUpdate = components["schemas"]["SupplierUpdate"]

type FormData = {
  name: string
  contact_name: string
  email: string
  phone: string
  address: string
  category: string
  tax_id: string
  payment_terms: string
  website: string
  notes: string
  status: "active" | "inactive"
}

const TEXT_FIELDS = [
  "contact_name", "email", "phone", "address", "category", "tax_id", "payment_terms", "website", "notes",
] as const

// Longitudes máximas de la API (parties/schemas.py).
const MAX = {
  name: 200, contact_name: 200, email: 254, phone: 50, address: 300, category: 100, tax_id: 20,
  payment_terms: 200, website: 300, notes: 2000,
} as const

const EMPTY: FormData = {
  name: "", contact_name: "", email: "", phone: "", address: "", category: "", tax_id: "",
  payment_terms: "", website: "", notes: "", status: "active",
}

const EMAIL_SHAPE = /^\S+@\S+\.\S+$/

function toForm(supplier: Supplier | null): FormData {
  if (!supplier) return EMPTY
  return {
    name: supplier.name,
    contact_name: supplier.contact_name ?? "",
    email: supplier.email ?? "",
    phone: supplier.phone ?? "",
    address: supplier.address ?? "",
    category: supplier.category ?? "",
    tax_id: supplier.tax_id ?? "",
    payment_terms: supplier.payment_terms ?? "",
    website: supplier.website ?? "",
    notes: supplier.notes ?? "",
    status: supplier.status,
  }
}

/** Texto recortado; vacío es `null` (la API trata el vacío como "sin valor"). */
const orNull = (value: string): string | null => value.trim() || null

function buildCreate(form: FormData): SupplierCreate {
  return {
    name: form.name.trim(),
    contact_name: orNull(form.contact_name),
    email: orNull(form.email),
    phone: orNull(form.phone),
    address: orNull(form.address),
    category: orNull(form.category),
    tax_id: orNull(form.tax_id),
    payment_terms: orNull(form.payment_terms),
    website: orNull(form.website),
    notes: orNull(form.notes),
    status: form.status,
  }
}

/** Solo los campos cuyo valor normalizado difiere del proveedor original. */
function buildChanges(supplier: Supplier, form: FormData): SupplierUpdate {
  const next = buildCreate(form)
  const changes: SupplierUpdate = {}
  if (next.name !== supplier.name) changes.name = next.name
  if (next.status !== supplier.status) changes.status = next.status
  for (const field of TEXT_FIELDS) {
    if (next[field] !== supplier[field]) changes[field] = next[field]
  }
  return changes
}

interface SupplierModalProps {
  /** `null` para un alta; el proveedor a editar en otro caso. */
  supplier: Supplier | null
  isOpen: boolean
  onClose: () => void
  /** Se llama tras guardar con éxito (la pantalla invalida la lista). */
  onSaved: () => void
}

export function SupplierModal({ supplier, isOpen, onClose, onSaved }: SupplierModalProps) {
  const [form, setForm] = useState<FormData>(() => toForm(supplier))
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"name" | "email", string>>>({})
  const [serverError, setServerError] = useState<string | null>(null)

  const create = $api.useMutation("post", "/api/v1/suppliers")
  const update = $api.useMutation("patch", "/api/v1/suppliers/{supplier_id}")
  const saving = create.isPending || update.isPending

  const set = <K extends keyof FormData>(field: K, value: FormData[K]) =>
    setForm((prev) => ({ ...prev, [field]: value }))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setServerError(null)
    const errors: typeof fieldErrors = {}
    if (!form.name.trim()) errors.name = "Ingresá el nombre del proveedor."
    if (form.email.trim() && !EMAIL_SHAPE.test(form.email.trim())) errors.email = "Ingresá un email válido."
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    const callbacks = {
      onSuccess: () => {
        onSaved()
        onClose()
      },
      onError: (error: unknown) => setServerError(apiErrorMessage(apiErrorCode(error))),
    }
    if (!supplier) {
      create.mutate({ body: buildCreate(form) }, callbacks)
      return
    }
    const changes = buildChanges(supplier, form)
    if (Object.keys(changes).length === 0) {
      onClose()
      return
    }
    update.mutate({ params: { path: { supplier_id: supplier.id } }, body: changes }, callbacks)
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            {supplier ? "Editar proveedor" : "Nuevo proveedor"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Solo el nombre es obligatorio; el resto de los datos se puede completar después.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          {serverError && (
            <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
              {serverError}
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <Building className="w-5 h-5" />
                Información de la empresa
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="name" className="text-foreground">
                  Nombre de la empresa *
                </Label>
                <Input
                  id="name"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Ej: Distribuidora Norte"
                  maxLength={MAX.name}
                  aria-required="true"
                  aria-invalid={fieldErrors.name ? true : undefined}
                  aria-describedby={fieldErrors.name ? "name-error" : undefined}
                />
                {fieldErrors.name && (
                  <p id="name-error" className="mt-1 text-sm text-destructive">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="category" className="text-foreground">
                    Categoría
                  </Label>
                  <Input
                    id="category"
                    value={form.category}
                    onChange={(e) => set("category", e.target.value)}
                    placeholder="Ej: Bebidas"
                    maxLength={MAX.category}
                  />
                </div>

                <div>
                  <Label htmlFor="status" className="text-foreground">
                    Estado
                  </Label>
                  <NativeSelect
                    id="status"
                    value={form.status}
                    onChange={(e) => set("status", e.target.value as FormData["status"])}
                  >
                    <option value="active">Activo</option>
                    <option value="inactive">Inactivo</option>
                  </NativeSelect>
                </div>
              </div>

              <div>
                <Label htmlFor="tax_id" className="text-foreground">
                  CUIT
                </Label>
                <Input
                  id="tax_id"
                  value={form.tax_id}
                  onChange={(e) => set("tax_id", e.target.value)}
                  placeholder="20-12345678-9"
                  maxLength={MAX.tax_id}
                />
              </div>

              <div>
                <Label htmlFor="website" className="text-foreground">
                  Sitio web
                </Label>
                <Input
                  id="website"
                  value={form.website}
                  onChange={(e) => set("website", e.target.value)}
                  placeholder="https://www.empresa.com"
                  maxLength={MAX.website}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <User className="w-5 h-5" />
                Información de contacto
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="contact_name" className="text-foreground">
                  Persona de contacto
                </Label>
                <Input
                  id="contact_name"
                  value={form.contact_name}
                  onChange={(e) => set("contact_name", e.target.value)}
                  placeholder="Ej: Juan Pérez"
                  maxLength={MAX.contact_name}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="email" className="text-foreground">
                    Email
                  </Label>
                  <div className="relative">
                    <Mail aria-hidden className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                    <Input
                      id="email"
                      type="email"
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      placeholder="contacto@empresa.com"
                      className="pl-10"
                      maxLength={MAX.email}
                      aria-invalid={fieldErrors.email ? true : undefined}
                      aria-describedby={fieldErrors.email ? "email-error" : undefined}
                    />
                  </div>
                  {fieldErrors.email && (
                    <p id="email-error" className="mt-1 text-sm text-destructive">
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="phone" className="text-foreground">
                    Teléfono
                  </Label>
                  <div className="relative">
                    <Phone aria-hidden className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                    <Input
                      id="phone"
                      value={form.phone}
                      onChange={(e) => set("phone", e.target.value)}
                      placeholder="+54 11 1234-5678"
                      className="pl-10"
                      maxLength={MAX.phone}
                    />
                  </div>
                </div>
              </div>

              <div>
                <Label htmlFor="address" className="text-foreground">
                  Dirección
                </Label>
                <div className="relative">
                  <MapPin aria-hidden className="absolute left-3 top-3 text-muted-foreground w-4 h-4" />
                  <Textarea
                    id="address"
                    value={form.address}
                    onChange={(e) => set("address", e.target.value)}
                    placeholder="Dirección completa..."
                    className="pl-10"
                    rows={2}
                    maxLength={MAX.address}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <CreditCard className="w-5 h-5" />
                Términos comerciales
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="payment_terms" className="text-foreground">
                  Términos de pago
                </Label>
                <Input
                  id="payment_terms"
                  value={form.payment_terms}
                  onChange={(e) => set("payment_terms", e.target.value)}
                  placeholder="Ej: Contado, 30 días"
                  maxLength={MAX.payment_terms}
                />
              </div>

              <div>
                <Label htmlFor="notes" className="text-foreground">
                  Notas adicionales
                </Label>
                <Textarea
                  id="notes"
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  placeholder="Información adicional sobre el proveedor..."
                  rows={3}
                  maxLength={MAX.notes}
                />
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary/90" disabled={saving}>
              {supplier ? "Guardar cambios" : "Crear proveedor"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

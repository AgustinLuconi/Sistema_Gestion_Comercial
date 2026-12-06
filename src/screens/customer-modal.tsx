import type React from "react"
import { useState } from "react"
import Decimal from "decimal.js"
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
import {
  CATEGORY_OPTIONS,
  DOC_OPTIONS,
  IVA_OPTIONS,
  type CustomerCategory,
  type DocType,
  type IvaCondition,
} from "./customer-options"

export type Customer = components["schemas"]["CustomerOut"]
type CustomerCreate = components["schemas"]["CustomerCreate"]
type CustomerUpdate = components["schemas"]["CustomerUpdate"]

/** Errores del servidor que corresponden al campo del documento. */
const DOCUMENT_CODES = new Set([
  "customer_document_taken",
  "invalid_cuit",
  "invalid_dni",
  "cuit_required_for_iva_condition",
  "document_incomplete",
])

type FormData = {
  name: string
  email: string
  phone: string
  address: string
  city: string
  postal_code: string
  doc_type: DocType | ""
  doc_number: string
  iva_condition: IvaCondition
  category: CustomerCategory
  credit_limit: string
  payment_terms: string
  notes: string
  status: "active" | "inactive"
}

const TEXT_FIELDS = ["email", "phone", "address", "city", "postal_code", "payment_terms", "notes"] as const

// Longitudes máximas de la API (parties/schemas.py).
const MAX = {
  name: 200, email: 254, phone: 50, address: 300, city: 100, postal_code: 20, doc_number: 20,
  payment_terms: 200, notes: 2000,
} as const

const EMPTY: FormData = {
  name: "", email: "", phone: "", address: "", city: "", postal_code: "", doc_type: "", doc_number: "",
  iva_condition: "consumidor_final", category: "Nuevo", credit_limit: "0.00", payment_terms: "", notes: "",
  status: "active",
}

const EMAIL_SHAPE = /^\S+@\S+\.\S+$/
// Hasta 12 enteros y 2 decimales (NUMERIC(14,2)).
const CREDIT_SHAPE = /^\d{1,12}(\.\d{1,2})?$/

function toForm(customer: Customer | null): FormData {
  if (!customer) return EMPTY
  return {
    name: customer.name,
    email: customer.email ?? "",
    phone: customer.phone ?? "",
    address: customer.address ?? "",
    city: customer.city ?? "",
    postal_code: customer.postal_code ?? "",
    doc_type: customer.doc_type ?? "",
    doc_number: customer.doc_number ?? "",
    iva_condition: customer.iva_condition,
    category: customer.category,
    credit_limit: customer.credit_limit,
    payment_terms: customer.payment_terms ?? "",
    notes: customer.notes ?? "",
    status: customer.status,
  }
}

/** Texto recortado; vacío es `null` (la API trata el vacío como "sin valor"). */
const orNull = (value: string): string | null => value.trim() || null

const digitsOnly = (value: string) => value.replaceAll("-", "")

/** Mensaje del documento antes de enviar (el backend valida el dígito verificador); `undefined` si está bien. */
function documentProblem(form: FormData): string | undefined {
  const hasType = form.doc_type !== ""
  const hasNumber = form.doc_number.trim() !== ""
  if (hasType !== hasNumber) return apiErrorMessage("document_incomplete")
  if (form.iva_condition === "responsable_inscripto" && form.doc_type !== "cuit") {
    return apiErrorMessage("cuit_required_for_iva_condition")
  }
  return undefined
}

function buildCreate(form: FormData): CustomerCreate {
  return {
    name: form.name.trim(),
    email: orNull(form.email),
    phone: orNull(form.phone),
    address: orNull(form.address),
    city: orNull(form.city),
    postal_code: orNull(form.postal_code),
    doc_type: form.doc_type || null,
    doc_number: orNull(form.doc_number),
    iva_condition: form.iva_condition,
    category: form.category,
    credit_limit: new Decimal(form.credit_limit.trim() || "0").toFixed(2),
    payment_terms: orNull(form.payment_terms),
    notes: orNull(form.notes),
    status: form.status,
  }
}

/** Solo los campos cuyo valor normalizado difiere del cliente original. */
function buildChanges(customer: Customer, form: FormData): CustomerUpdate {
  const next = buildCreate(form)
  const changes: CustomerUpdate = {}
  if (next.name !== customer.name) changes.name = next.name
  if (next.status !== customer.status) changes.status = next.status
  if (next.iva_condition !== customer.iva_condition) changes.iva_condition = next.iva_condition
  if (next.category !== customer.category) changes.category = next.category
  if (!new Decimal(next.credit_limit).eq(customer.credit_limit)) changes.credit_limit = next.credit_limit
  for (const field of TEXT_FIELDS) {
    if (next[field] !== customer[field]) changes[field] = next[field]
  }
  if (next.doc_type !== customer.doc_type) changes.doc_type = next.doc_type
  // El servidor guarda el número sin guiones: se compara sin ellos.
  const nextNumber = next.doc_number ? digitsOnly(next.doc_number) : null
  if (nextNumber !== customer.doc_number) changes.doc_number = next.doc_number
  return changes
}

interface CustomerModalProps {
  /** `null` para un alta; el cliente a editar en otro caso. */
  customer: Customer | null
  isOpen: boolean
  onClose: () => void
  /** Se llama tras guardar con éxito (la pantalla invalida la lista). */
  onSaved: () => void
  /** El cliente ya no existe: la pantalla refresca la lista. */
  onStale: () => void
}

export function CustomerModal({ customer, isOpen, onClose, onSaved, onStale }: CustomerModalProps) {
  const [form, setForm] = useState<FormData>(() => toForm(customer))
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"name" | "email" | "credit_limit", string>>>({})
  const [documentError, setDocumentError] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)

  const create = $api.useMutation("post", "/api/v1/customers")
  const update = $api.useMutation("patch", "/api/v1/customers/{customer_id}")
  const saving = create.isPending || update.isPending

  const set = <K extends keyof FormData>(field: K, value: FormData[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (field === "doc_type" || field === "doc_number" || field === "iva_condition") setDocumentError(null)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setServerError(null)
    const errors: typeof fieldErrors = {}
    if (!form.name.trim()) errors.name = "Ingresá el nombre del cliente."
    if (form.email.trim() && !EMAIL_SHAPE.test(form.email.trim())) errors.email = "Ingresá un email válido."
    if (form.credit_limit.trim() && !CREDIT_SHAPE.test(form.credit_limit.trim())) {
      errors.credit_limit = "Ingresá un monto válido, con hasta 2 decimales."
    }
    const docProblem = documentProblem(form)
    setFieldErrors(errors)
    setDocumentError(docProblem ?? null)
    if (Object.keys(errors).length > 0 || docProblem) return

    const callbacks = {
      onSuccess: () => {
        onSaved()
        onClose()
      },
      onError: (error: unknown) => {
        const code = apiErrorCode(error)
        const message = apiErrorMessage(code)
        if (code !== undefined && DOCUMENT_CODES.has(code)) setDocumentError(message)
        else setServerError(message)
        if (code === "customer_not_found") onStale()
      },
    }
    if (!customer) {
      create.mutate({ body: buildCreate(form) }, callbacks)
      return
    }
    const changes = buildChanges(customer, form)
    if (Object.keys(changes).length === 0) {
      onClose()
      return
    }
    update.mutate({ params: { path: { customer_id: customer.id } }, body: changes }, callbacks)
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            {customer ? "Editar cliente" : "Nuevo cliente"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Solo el nombre es obligatorio. El documento es opcional, salvo para un responsable inscripto, que exige CUIT.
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
                <User className="w-5 h-5" />
                Información personal
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="name" className="text-foreground">
                  Nombre completo / razón social *
                </Label>
                <Input
                  id="name"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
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
                  <Label htmlFor="iva_condition" className="text-foreground">
                    Condición IVA
                  </Label>
                  <NativeSelect
                    id="iva_condition"
                    value={form.iva_condition}
                    onChange={(e) => set("iva_condition", e.target.value as IvaCondition)}
                  >
                    {IVA_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <Label htmlFor="category" className="text-foreground">
                    Categoría
                  </Label>
                  <NativeSelect
                    id="category"
                    value={form.category}
                    onChange={(e) => set("category", e.target.value as CustomerCategory)}
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              <div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="doc_type" className="text-foreground">
                      Tipo de documento
                    </Label>
                    <NativeSelect
                      id="doc_type"
                      value={form.doc_type}
                      onChange={(e) => set("doc_type", e.target.value as DocType | "")}
                    >
                      <option value="">Sin documento</option>
                      {DOC_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <Label htmlFor="doc_number" className="text-foreground">
                      Número de documento
                    </Label>
                    <Input
                      id="doc_number"
                      value={form.doc_number}
                      onChange={(e) => set("doc_number", e.target.value)}
                      placeholder="20-12345678-6"
                      maxLength={MAX.doc_number}
                      inputMode="numeric"
                      aria-invalid={documentError ? true : undefined}
                      aria-describedby={documentError ? "document-error" : undefined}
                    />
                  </div>
                </div>
                {documentError && (
                  <p id="document-error" role="alert" className="mt-1 text-sm text-destructive">
                    {documentError}
                  </p>
                )}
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
                      placeholder="cliente@email.com"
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
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <Building className="w-5 h-5" />
                Dirección
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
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
                    className="pl-10"
                    rows={2}
                    maxLength={MAX.address}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="city" className="text-foreground">
                    Ciudad
                  </Label>
                  <Input id="city" value={form.city} onChange={(e) => set("city", e.target.value)} maxLength={MAX.city} />
                </div>
                <div>
                  <Label htmlFor="postal_code" className="text-foreground">
                    Código postal
                  </Label>
                  <Input
                    id="postal_code"
                    value={form.postal_code}
                    onChange={(e) => set("postal_code", e.target.value)}
                    maxLength={MAX.postal_code}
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
              <div className="grid grid-cols-2 gap-4">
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
                  <Label htmlFor="credit_limit" className="text-foreground">
                    Límite de crédito
                  </Label>
                  <Input
                    id="credit_limit"
                    value={form.credit_limit}
                    onChange={(e) => set("credit_limit", e.target.value)}
                    inputMode="decimal"
                    aria-invalid={fieldErrors.credit_limit ? true : undefined}
                    aria-describedby={fieldErrors.credit_limit ? "credit-error" : undefined}
                  />
                  {fieldErrors.credit_limit && (
                    <p id="credit-error" className="mt-1 text-sm text-destructive">
                      {fieldErrors.credit_limit}
                    </p>
                  )}
                </div>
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
              <div>
                <Label htmlFor="notes" className="text-foreground">
                  Notas
                </Label>
                <Textarea
                  id="notes"
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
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
              {customer ? "Guardar cambios" : "Crear cliente"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

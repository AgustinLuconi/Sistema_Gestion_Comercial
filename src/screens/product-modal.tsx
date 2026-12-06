import type React from "react"
import { useState } from "react"
import { Calculator, DollarSign, Package, Percent, Settings2 } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { NativeSelect } from "@/components/native-select"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { useCategories, useSuppliers } from "@/hooks/use-catalog-lookups"
import { formatMoneyText, formatPercentText, formatQuantityText } from "@/lib/decimal-format"
import { CategoryDialog } from "./category-dialog"
import {
  buildChanges,
  buildCreate,
  toForm,
  previewBreakdown,
  validate,
  type FieldErrors,
  type FormData,
  type PercentField,
} from "./product-form"
import { MAX, type Product } from "./product-options"

type CategoryOption = { id: string; name: string }

interface ProductModalProps {
  /** `null` para un alta; el producto a editar en otro caso. */
  product: Product | null
  isOpen: boolean
  onClose: () => void
  /** Se llama tras guardar con éxito (la pantalla invalida la lista). */
  onSaved: () => void
  /** El producto ya no existe: la pantalla refresca la lista. */
  onStale: () => void
}

const PERCENT_INPUTS: { field: PercentField; label: string; placeholder: string }[] = [
  { field: "iva_pct", label: "IVA (%)", placeholder: "21" },
  { field: "ganancias_pct", label: "Ganancias (%)", placeholder: "0" },
  { field: "iibb_pct", label: "IIBB (%)", placeholder: "0" },
  { field: "otros_pct", label: "Otros (%)", placeholder: "0" },
]

export function ProductModal({ product, isOpen, onClose, onSaved, onStale }: ProductModalProps) {
  const [form, setForm] = useState<FormData>(() => toForm(product))
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  // Categoría recién creada: queda en el selector aunque la lista todavía no se haya refrescado.
  const [createdCategory, setCreatedCategory] = useState<CategoryOption | null>(null)

  const categories = useCategories()
  const suppliers = useSuppliers()
  const create = $api.useMutation("post", "/api/v1/products")
  const update = $api.useMutation("patch", "/api/v1/products/{product_id}")
  const saving = create.isPending || update.isPending
  const isCreate = product === null

  const categoryOptions: CategoryOption[] = [...(categories.data?.items ?? [])]
  if (createdCategory && !categoryOptions.some((c) => c.id === createdCategory.id)) categoryOptions.push(createdCategory)

  const set = <K extends keyof FormData>(field: K, value: FormData[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setFieldErrors((prev) => (field in prev ? { ...prev, [field]: undefined } : prev))
  }

  const preview = previewBreakdown(form)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setServerError(null)
    const errors = validate(form, isCreate)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    const callbacks = {
      onSuccess: () => {
        onSaved()
        onClose()
      },
      onError: (error: unknown) => {
        const code = apiErrorCode(error)
        const message = apiErrorMessage(code)
        if (code === "sku_taken") setFieldErrors((prev) => ({ ...prev, sku: message }))
        else if (code === "invalid_stock_range") setFieldErrors((prev) => ({ ...prev, min_stock: message }))
        else setServerError(message)
        if (code === "product_not_found") onStale()
      },
    }
    if (!product) {
      create.mutate({ body: buildCreate(form) }, callbacks)
      return
    }
    const changes = buildChanges(product, form)
    if (Object.keys(changes).length === 0) {
      onClose()
      return
    }
    update.mutate({ params: { path: { product_id: product.id } }, body: changes }, callbacks)
  }

  const fieldProps = (field: keyof FieldErrors) => ({
    "aria-invalid": fieldErrors[field] ? (true as const) : undefined,
    "aria-describedby": fieldErrors[field] ? `${field}-error` : undefined,
  })
  const errorText = (field: keyof FieldErrors) =>
    fieldErrors[field] ? (
      <p id={`${field}-error`} className="mt-1 text-sm text-destructive">
        {fieldErrors[field]}
      </p>
    ) : null

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            {product ? "Editar producto" : "Nuevo producto"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Nombre, SKU, categoría y costo son obligatorios.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          {serverError && (
            <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
              {serverError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-foreground">
                  <Package aria-hidden className="w-5 h-5" />
                  Información básica
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="name" className="text-foreground">
                    Nombre del producto *
                  </Label>
                  <Input
                    id="name"
                    value={form.name}
                    onChange={(e) => set("name", e.target.value)}
                    maxLength={MAX.name}
                    aria-required="true"
                    {...fieldProps("name")}
                  />
                  {errorText("name")}
                </div>

                <div>
                  <Label htmlFor="sku" className="text-foreground">
                    SKU *
                  </Label>
                  <Input
                    id="sku"
                    value={form.sku}
                    onChange={(e) => set("sku", e.target.value)}
                    maxLength={MAX.sku}
                    aria-required="true"
                    {...fieldProps("sku")}
                  />
                  {errorText("sku")}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="category" className="text-foreground">
                      Categoría *
                    </Label>
                    <div className="flex gap-2">
                      <NativeSelect
                        id="category"
                        value={form.category_id}
                        onChange={(e) => set("category_id", e.target.value)}
                        aria-required="true"
                        {...fieldProps("category_id")}
                      >
                        <option value="">Seleccionar categoría</option>
                        {categoryOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Administrar categorías"
                        title="Administrar categorías"
                        onClick={() => setCategoriesOpen(true)}
                      >
                        <Settings2 aria-hidden className="w-4 h-4" />
                      </Button>
                    </div>
                    {errorText("category_id")}
                  </div>

                  <div>
                    <Label htmlFor="supplier" className="text-foreground">
                      Proveedor
                    </Label>
                    <NativeSelect
                      id="supplier"
                      value={form.supplier_id}
                      onChange={(e) => set("supplier_id", e.target.value)}
                    >
                      <option value="">Sin proveedor</option>
                      {(suppliers.data?.items ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>

                <div>
                  <Label htmlFor="description" className="text-foreground">
                    Descripción
                  </Label>
                  <Textarea
                    id="description"
                    value={form.description}
                    onChange={(e) => set("description", e.target.value)}
                    maxLength={MAX.description}
                    placeholder="Descripción detallada del producto..."
                    rows={3}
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
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-foreground">
                  <Calculator aria-hidden className="w-5 h-5" />
                  Precios e impuestos
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="cost" className="text-foreground">
                    Precio de costo *
                  </Label>
                  <div className="relative">
                    <DollarSign aria-hidden className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                    <Input
                      id="cost"
                      inputMode="decimal"
                      value={form.cost}
                      onChange={(e) => set("cost", e.target.value)}
                      placeholder="0.00"
                      className="pl-10"
                      aria-required="true"
                      {...fieldProps("cost")}
                    />
                  </div>
                  {errorText("cost")}
                </div>

                <Separator />

                <div className="space-y-3">
                  <h4 className="font-medium text-foreground flex items-center gap-2">
                    <Percent aria-hidden className="w-4 h-4" />
                    Impuestos
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    {PERCENT_INPUTS.map(({ field, label, placeholder }) => (
                      <div key={field}>
                        <Label htmlFor={field} className="text-sm text-foreground">
                          {label}
                        </Label>
                        <Input
                          id={field}
                          inputMode="decimal"
                          value={form[field]}
                          onChange={(e) => set(field, e.target.value)}
                          placeholder={placeholder}
                          {...fieldProps(field)}
                        />
                        {errorText(field)}
                      </div>
                    ))}
                  </div>
                </div>

                <Separator />

                <div>
                  <Label htmlFor="markup_pct" className="text-foreground">
                    Margen de ganancia (%)
                  </Label>
                  <Input
                    id="markup_pct"
                    inputMode="decimal"
                    value={form.markup_pct}
                    onChange={(e) => set("markup_pct", e.target.value)}
                    placeholder="35"
                    {...fieldProps("markup_pct")}
                  />
                  {errorText("markup_pct")}
                </div>

                <div className="bg-muted/50 p-4 rounded-lg space-y-2">
                  <h4 className="font-medium text-foreground">Cálculos automáticos (estimado)</h4>
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Total impuestos:</span>
                      <output aria-label="Total impuestos" className="font-medium text-foreground">
                        {preview === null ? "—" : formatPercentText(preview.totalTaxes)}
                      </output>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Precio de venta estimado:</span>
                      <output aria-label="Precio de venta estimado" className="font-semibold text-success">
                        {preview === null ? "—" : formatMoneyText(preview.price, 4)}
                      </output>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Ganancia:</span>
                      <output aria-label="Ganancia" className="font-medium text-foreground">
                        {preview === null ? "—" : formatMoneyText(preview.profit)}
                      </output>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Margen real:</span>
                      <output aria-label="Margen real" className="font-medium text-foreground">
                        {preview === null || preview.margin === null ? "—" : formatPercentText(preview.margin)}
                      </output>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {preview === null ? "Estimado: revisá los valores ingresados para ver el precio. " : ""}
                    El precio de venta definitivo lo calcula el servidor al guardar.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-foreground">
                <Package aria-hidden className="w-5 h-5" />
                Control de inventario
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {product === null ? (
                  <div>
                    <Label htmlFor="initial_stock" className="text-foreground">
                      Stock inicial
                    </Label>
                    <Input
                      id="initial_stock"
                      inputMode="decimal"
                      value={form.initial_stock}
                      onChange={(e) => set("initial_stock", e.target.value)}
                      placeholder="0"
                      {...fieldProps("initial_stock")}
                    />
                    {errorText("initial_stock")}
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-medium text-foreground">Stock actual</p>
                    <p className="mt-2 text-foreground">{formatQuantityText(product.stock_quantity)}</p>
                    <p className="text-xs text-muted-foreground">Se modifica con “Ajustar stock”.</p>
                  </div>
                )}
                <div>
                  <Label htmlFor="min_stock" className="text-foreground">
                    Stock mínimo
                  </Label>
                  <Input
                    id="min_stock"
                    inputMode="decimal"
                    value={form.min_stock}
                    onChange={(e) => set("min_stock", e.target.value)}
                    placeholder="5"
                    {...fieldProps("min_stock")}
                  />
                  {errorText("min_stock")}
                </div>
                <div>
                  <Label htmlFor="max_stock" className="text-foreground">
                    Stock máximo
                  </Label>
                  <Input
                    id="max_stock"
                    inputMode="decimal"
                    value={form.max_stock}
                    onChange={(e) => set("max_stock", e.target.value)}
                    placeholder="100"
                    {...fieldProps("max_stock")}
                  />
                  {errorText("max_stock")}
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" className="bg-primary hover:bg-primary/90" disabled={saving}>
              {product ? "Guardar cambios" : "Crear producto"}
            </Button>
          </div>
        </form>

        <CategoryDialog
          open={categoriesOpen}
          onClose={() => setCategoriesOpen(false)}
          onCreated={(category) => {
            setCreatedCategory(category)
            set("category_id", category.id)
          }}
          onDeleted={(id) => {
            setForm((prev) => (prev.category_id === id ? { ...prev, category_id: "" } : prev))
            setCreatedCategory((c) => (c?.id === id ? null : c))
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

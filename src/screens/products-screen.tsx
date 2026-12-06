import { useCallback, useMemo, useState } from "react"
import { keepPreviousData, useQueryClient } from "@tanstack/react-query"
import { Edit, Filter, History, MoreHorizontal, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
import { useAuth } from "@/auth/use-auth"
import { DataPagination } from "@/components/data-pagination"
import { NativeSelect } from "@/components/native-select"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useCategories, useSuppliers } from "@/hooks/use-catalog-lookups"
import { lastPage, useClampedPage } from "@/hooks/use-clamped-page"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { formatMoneyText, formatQuantityText } from "@/lib/decimal-format"
import { cn } from "@/lib/utils"
import { ProductModal } from "./product-modal"
import { invalidateProducts, STOCK_LEVEL_OPTIONS, stockLevelOf, type Product, type StockLevel } from "./product-options"
import { StockAdjustDialog } from "./stock-adjust-dialog"
import { StockHistoryDialog } from "./stock-history-dialog"

const PAGE_SIZE = 20

type StatusFilter = "all" | "active" | "inactive"

const statusBadge = (status: Product["status"]) =>
  status === "active" ? (
    <Badge className="bg-success-soft text-success hover:bg-success-soft">Activo</Badge>
  ) : (
    <Badge variant="secondary">Inactivo</Badge>
  )

function stockBadge(product: Product) {
  switch (stockLevelOf(product)) {
    case "sin_stock":
      return <Badge variant="destructive">Sin stock</Badge>
    case "bajo":
      return <Badge className="bg-warning-soft text-warning hover:bg-warning-soft">Stock bajo</Badge>
    default:
      return <Badge className="bg-success-soft text-success hover:bg-success-soft">En stock</Badge>
  }
}

export function ProductsScreen() {
  const queryClient = useQueryClient()
  const canManage = useAuth().can("catalog.manage")
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [categoryId, setCategoryId] = useState("all")
  const [supplierId, setSupplierId] = useState("all")
  const [stockLevel, setStockLevel] = useState<StockLevel | "all">("all")
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  // `editing`: undefined = modal cerrado, null = alta, producto = edición.
  const [editing, setEditing] = useState<Product | null | undefined>(undefined)
  const [adjusting, setAdjusting] = useState<Product | null>(null)
  const [viewingHistory, setViewingHistory] = useState<Product | null>(null)
  const [toDelete, setToDelete] = useState<Product | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Con la búsqueda vacía se usa "" de inmediato (sin esperar el retardo): limpiar no muestra resultados viejos.
  const debouncedSearch = useDebouncedValue(search.trim(), 300)
  const q = search.trim() === "" ? "" : debouncedSearch

  // La página pertenece a la combinación de filtros que la pidió: al cambiar cualquiera vuelve a la 1.
  const filterKey = JSON.stringify([q, status, categoryId, supplierId, stockLevel])
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1

  const categories = useCategories()
  const suppliers = useSuppliers()
  const categoryNames = useMemo(() => new Map((categories.data?.items ?? []).map((c) => [c.id, c.name])), [categories.data])
  const supplierNames = useMemo(() => new Map((suppliers.data?.items ?? []).map((s) => [s.id, s.name])), [suppliers.data])

  const list = $api.useQuery(
    "get",
    "/api/v1/products",
    {
      params: {
        query: {
          page,
          page_size: PAGE_SIZE,
          ...(q && { q }),
          ...(status !== "all" && { status }),
          ...(categoryId !== "all" && { category_id: categoryId }),
          ...(supplierId !== "all" && { supplier_id: supplierId }),
          ...(stockLevel !== "all" && { stock_level: stockLevel }),
        },
      },
    },
    { placeholderData: keepPreviousData },
  )
  const setPage = useCallback((next: number) => setPageState({ key: filterKey, page: next }), [filterKey])
  useClampedPage(page, list.data?.total, PAGE_SIZE, setPage)
  const remove = $api.useMutation("delete", "/api/v1/products/{product_id}")

  const invalidate = () => void invalidateProducts(queryClient)

  const hasFilters = q !== "" || status !== "all" || categoryId !== "all" || supplierId !== "all" || stockLevel !== "all"
  const activeFiltersCount = [status, categoryId, supplierId, stockLevel].filter((v) => v !== "all").length

  const clearFilters = () => {
    setSearch("")
    setStatus("all")
    setCategoryId("all")
    setSupplierId("all")
    setStockLevel("all")
  }

  const confirmDelete = () => {
    if (!toDelete || remove.isPending) return
    setDeleteError(null)
    remove.mutate(
      { params: { path: { product_id: toDelete.id } } },
      {
        onSuccess: () => {
          setToDelete(null)
          invalidate()
        },
        onError: (error) => {
          const code = apiErrorCode(error)
          setDeleteError(apiErrorMessage(code))
          if (code === "product_not_found") invalidate() // ya no existe: refresca la lista
        },
      },
    )
  }

  // La pantalla es de gestión (catalog.manage): la API devuelve la vista completa del producto.
  const items = (list.data?.items ?? []) as Product[]

  const loading = (
    <div role="status" aria-label="Cargando productos" className="space-y-3 p-4">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )

  const renderBody = () => {
    if (list.isPending) return loading
    if (list.isError) {
      return (
        <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">{apiErrorMessage(apiErrorCode(list.error))}</p>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Reintentar
          </Button>
        </div>
      )
    }
    // Mientras se pide la combinación nueva, los datos viejos vacíos no valen como "sin resultados".
    if (items.length === 0 && list.isPlaceholderData) return loading
    // Página vacía fuera de rango (se está volviendo a una válida): nunca "vacío" falso.
    if (items.length === 0 && list.data.total > 0 && page > lastPage(list.data.total, PAGE_SIZE)) return loading
    if (items.length === 0) {
      return hasFilters ? (
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">No hay productos con esos filtros</p>
          <Button variant="outline" onClick={clearFilters}>
            Limpiar filtros
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">Todavía no hay productos</p>
          {canManage && (
            <p className="text-sm text-muted-foreground">Creá el primero con el botón “Nuevo producto”.</p>
          )}
        </div>
      )
    }
    return (
      <div className="overflow-auto h-full">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              <TableHead>Producto</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Categoría</TableHead>
              <TableHead>Proveedor</TableHead>
              <TableHead>Precio costo</TableHead>
              <TableHead>Precio venta</TableHead>
              <TableHead>Stock</TableHead>
              <TableHead>Estado stock</TableHead>
              <TableHead>Estado</TableHead>
              {canManage && <TableHead className="w-16">Acciones</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((product) => {
              const inactive = product.status === "inactive"
              return (
                <TableRow
                  key={product.id}
                  data-inactive={inactive ? "true" : undefined}
                  className={cn("hover:bg-muted/50", inactive && "bg-muted/30 text-muted-foreground")}
                >
                  <TableCell className="min-w-[200px]">
                    <div className={cn("font-medium", inactive ? "text-muted-foreground" : "text-foreground")}>
                      {product.name}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{product.sku}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-foreground">
                      {categoryNames.get(product.category_id) ?? "—"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm">
                    {product.supplier_id ? (supplierNames.get(product.supplier_id) ?? "—") : "—"}
                  </TableCell>
                  <TableCell className="tabular font-semibold">{formatMoneyText(product.cost)}</TableCell>
                  <TableCell className={cn("tabular font-semibold", !inactive && "text-success")}>
                    {formatMoneyText(product.sale_price)}
                  </TableCell>
                  <TableCell>
                    <div className="text-center">
                      <div className="font-semibold">{formatQuantityText(product.stock_quantity)}</div>
                      {product.min_stock !== null && (
                        <div className="text-xs text-muted-foreground">Mín: {formatQuantityText(product.min_stock)}</div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{stockBadge(product)}</TableCell>
                  <TableCell>{statusBadge(product.status)}</TableCell>
                  {canManage && (
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" aria-label={`Acciones de ${product.name}`}>
                            <MoreHorizontal aria-hidden className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setEditing(product)}>
                            <Edit className="w-4 h-4 mr-2" />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setAdjusting(product)}>
                            <SlidersHorizontal className="w-4 h-4 mr-2" />
                            Ajustar stock
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setViewingHistory(product)}>
                            <History className="w-4 h-4 mr-2" />
                            Historial de stock
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => {
                              setDeleteError(null)
                              setToDelete(product)
                            }}
                          >
                            <Trash2 className="w-4 h-4 mr-2" />
                            Eliminar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    )
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 h-full flex flex-col bg-background">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold tracking-tight tabular text-foreground">Gestión de productos</h1>
        {canManage && (
          <Button onClick={() => setEditing(null)} className="bg-primary hover:bg-primary/90">
            <Plus className="w-4 h-4 mr-2" />
            Nuevo producto
          </Button>
        )}
      </div>

      <Card className="mb-6">
        <CardContent className="p-4">
          <div className="flex gap-4">
            <div className="relative flex-1">
              <Search aria-hidden className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
              <Input
                type="search"
                aria-label="Buscar productos"
                placeholder="Buscar por nombre o SKU..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                maxLength={100}
                className="pl-10"
              />
            </div>
            <Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" className="flex items-center gap-2 bg-transparent">
                  <Filter aria-hidden className="w-4 h-4" />
                  Filtros
                  {activeFiltersCount > 0 && (
                    <Badge variant="secondary" className="ml-1">
                      {activeFiltersCount}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80" align="end">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-medium text-foreground">Filtros</h4>
                    {activeFiltersCount > 0 && (
                      <Button variant="ghost" size="sm" onClick={clearFilters}>
                        <X aria-hidden className="w-4 h-4 mr-1" />
                        Limpiar
                      </Button>
                    )}
                  </div>
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="filter-category" className="text-sm font-medium text-foreground">
                        Categoría
                      </Label>
                      <NativeSelect id="filter-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                        <option value="all">Todas</option>
                        {(categories.data?.items ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div>
                      <Label htmlFor="filter-supplier" className="text-sm font-medium text-foreground">
                        Proveedor
                      </Label>
                      <NativeSelect id="filter-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                        <option value="all">Todos</option>
                        {(suppliers.data?.items ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div>
                      <Label htmlFor="filter-stock" className="text-sm font-medium text-foreground">
                        Nivel de stock
                      </Label>
                      <NativeSelect
                        id="filter-stock"
                        value={stockLevel}
                        onChange={(e) => setStockLevel(e.target.value as StockLevel | "all")}
                      >
                        <option value="all">Todos</option>
                        {STOCK_LEVEL_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div>
                      <Label htmlFor="filter-status" className="text-sm font-medium text-foreground">
                        Estado
                      </Label>
                      <NativeSelect
                        id="filter-status"
                        value={status}
                        onChange={(e) => setStatus(e.target.value as StatusFilter)}
                      >
                        <option value="all">Todos</option>
                        <option value="active">Activo</option>
                        <option value="inactive">Inactivo</option>
                      </NativeSelect>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </CardContent>
      </Card>

      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-0">{renderBody()}</CardContent>
      </Card>

      {list.data && (
        <div className="mt-4">
          <DataPagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} />
        </div>
      )}

      {canManage && editing !== undefined && (
        <ProductModal
          key={editing?.id ?? "new"}
          product={editing}
          isOpen
          onClose={() => setEditing(undefined)}
          onSaved={invalidate}
          onStale={invalidate}
        />
      )}

      {canManage && adjusting && (
        <StockAdjustDialog key={adjusting.id} product={adjusting} onClose={() => setAdjusting(null)} onStale={invalidate} />
      )}

      {canManage && viewingHistory && (
        <StockHistoryDialog key={viewingHistory.id} product={viewingHistory} onClose={() => setViewingHistory(null)} />
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && !remove.isPending && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar producto</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Querés eliminar “{toDelete?.name}”? Dejará de aparecer en los listados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
              {deleteError}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" onClick={confirmDelete} disabled={remove.isPending}>
              Eliminar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

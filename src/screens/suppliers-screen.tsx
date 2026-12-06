import { useCallback, useState } from "react"
import { keepPreviousData, useQueryClient } from "@tanstack/react-query"
import { Edit, Filter, Mail, MapPin, MoreHorizontal, Phone, Plus, Search, Trash2, X } from "lucide-react"

import { apiErrorCode, apiErrorMessage } from "@/api/errors"
import { $api } from "@/api/query"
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
import { useClampedPage } from "@/hooks/use-clamped-page"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { SupplierModal, type Supplier } from "./supplier-modal"

const PAGE_SIZE = 20

type StatusFilter = "all" | "active" | "inactive"

const statusBadge = (status: Supplier["status"]) =>
  status === "active" ? (
    <Badge className="bg-success-soft text-success hover:bg-success-soft">Activo</Badge>
  ) : (
    <Badge variant="secondary">Inactivo</Badge>
  )

export function SuppliersScreen() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [categoryInput, setCategoryInput] = useState("")
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  // `editing`: undefined = modal cerrado, null = alta, proveedor = edición.
  const [editing, setEditing] = useState<Supplier | null | undefined>(undefined)
  const [toDelete, setToDelete] = useState<Supplier | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const q = useDebouncedValue(search.trim(), 300)
  const category = useDebouncedValue(categoryInput.trim(), 300)

  // La página pertenece a la combinación de filtros que la pidió: al cambiar cualquiera vuelve a la 1
  // sin consultar antes la página vieja con filtros nuevos.
  const filterKey = JSON.stringify([q, status, category])
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1

  const list = $api.useQuery(
    "get",
    "/api/v1/suppliers",
    {
      params: {
        query: {
          page,
          page_size: PAGE_SIZE,
          ...(q && { q }),
          ...(status !== "all" && { status }),
          ...(category && { category }),
        },
      },
    },
    { placeholderData: keepPreviousData },
  )
  const setPage = useCallback((next: number) => setPageState({ key: filterKey, page: next }), [filterKey])
  useClampedPage(page, list.data?.total, PAGE_SIZE, setPage)
  const remove = $api.useMutation("delete", "/api/v1/suppliers/{supplier_id}")

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/suppliers"] })

  const hasFilters = q !== "" || status !== "all" || category !== ""
  const activeFiltersCount = (status !== "all" ? 1 : 0) + (category !== "" ? 1 : 0)

  const clearFilters = () => {
    setSearch("")
    setStatus("all")
    setCategoryInput("")
  }

  const confirmDelete = () => {
    if (!toDelete || remove.isPending) return
    setDeleteError(null)
    remove.mutate(
      { params: { path: { supplier_id: toDelete.id } } },
      {
        onSuccess: () => {
          setToDelete(null)
          void invalidate()
        },
        onError: (error) => {
          const code = apiErrorCode(error)
          setDeleteError(apiErrorMessage(code))
          if (code === "supplier_not_found") void invalidate() // ya no existe: refresca la lista
        },
      },
    )
  }

  const items = list.data?.items ?? []

  const renderBody = () => {
    if (list.isPending) {
      return (
        <div role="status" aria-label="Cargando proveedores" className="space-y-3 p-4">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )
    }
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
    // Página vacía pero con filas en total: se está volviendo a una página válida (nunca "vacío" falso).
    if (items.length === 0 && list.data.total > 0) {
      return (
        <div role="status" aria-label="Cargando proveedores" className="space-y-3 p-4">
          <Skeleton className="h-12 w-full" />
        </div>
      )
    }
    if (items.length === 0) {
      return hasFilters ? (
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">No hay proveedores con esos filtros</p>
          <Button variant="outline" onClick={clearFilters}>
            Limpiar filtros
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">Todavía no hay proveedores</p>
          <p className="text-sm text-muted-foreground">Creá el primero con el botón “Nuevo proveedor”.</p>
        </div>
      )
    }
    return (
      <div className="overflow-auto h-full">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              <TableHead>Proveedor</TableHead>
              <TableHead>Contacto</TableHead>
              <TableHead>Categoría</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>CUIT</TableHead>
              <TableHead>Términos de pago</TableHead>
              <TableHead className="w-16">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((supplier) => (
              <TableRow key={supplier.id} className="hover:bg-muted/50">
                <TableCell>
                  <div className="font-medium text-foreground">{supplier.name}</div>
                  {supplier.address && (
                    <div className="text-sm text-muted-foreground flex items-center gap-1">
                      <MapPin aria-hidden className="w-3 h-3" />
                      {supplier.address}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  {supplier.contact_name && <div className="font-medium text-foreground">{supplier.contact_name}</div>}
                  {supplier.email && (
                    <div className="text-sm text-muted-foreground flex items-center gap-1">
                      <Mail aria-hidden className="w-3 h-3" />
                      {supplier.email}
                    </div>
                  )}
                  {supplier.phone && (
                    <div className="text-sm text-muted-foreground flex items-center gap-1">
                      <Phone aria-hidden className="w-3 h-3" />
                      {supplier.phone}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  {supplier.category && (
                    <Badge variant="outline" className="text-foreground">
                      {supplier.category}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{statusBadge(supplier.status)}</TableCell>
                <TableCell className="tabular text-foreground">{supplier.tax_id}</TableCell>
                <TableCell className="text-foreground">{supplier.payment_terms}</TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" aria-label={`Acciones de ${supplier.name}`}>
                        <MoreHorizontal aria-hidden className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setEditing(supplier)}>
                        <Edit className="w-4 h-4 mr-2" />
                        Editar
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => {
                          setDeleteError(null)
                          setToDelete(supplier)
                        }}
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        Eliminar
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 h-full flex flex-col bg-background">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold tracking-tight tabular text-foreground">Proveedores</h1>
        <Button onClick={() => setEditing(null)} className="bg-primary hover:bg-primary/90">
          <Plus className="w-4 h-4 mr-2" />
          Nuevo proveedor
        </Button>
      </div>

      <div className="flex justify-end mb-6">
        <div className="flex gap-4">
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
            <Input
              type="search"
              aria-label="Buscar proveedores"
              placeholder="Buscar por nombre, contacto o CUIT..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={100}
              className="pl-10 w-80"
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
                    <Input
                      id="filter-category"
                      value={categoryInput}
                      onChange={(e) => setCategoryInput(e.target.value)}
                      placeholder="Nombre exacto de la categoría"
                      maxLength={100}
                    />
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
      </div>

      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-0">{renderBody()}</CardContent>
      </Card>

      {list.data && (
        <div className="mt-4">
          <DataPagination
            page={page}
            pageSize={PAGE_SIZE}
            total={list.data.total}
            onPageChange={setPage}
          />
        </div>
      )}

      {editing !== undefined && (
        <SupplierModal
          key={editing?.id ?? "new"}
          supplier={editing}
          isOpen
          onClose={() => setEditing(undefined)}
          onSaved={() => void invalidate()}
        />
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && !remove.isPending && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar proveedor</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Querés eliminar a “{toDelete?.name}”? Dejará de aparecer en los listados.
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

import { useCallback, useState } from "react"
import { keepPreviousData, useQueryClient } from "@tanstack/react-query"
import { Edit, Filter, Mail, MapPin, MoreHorizontal, Phone, Plus, Search, Trash2, X } from "lucide-react"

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
import { lastPage, useClampedPage } from "@/hooks/use-clamped-page"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { CATEGORY_OPTIONS, IVA_OPTIONS, ivaLabel, type CustomerCategory, type IvaCondition } from "./customer-options"
import { CustomerModal, type Customer } from "./customer-modal"

const PAGE_SIZE = 20

type StatusFilter = "all" | "active" | "inactive"

const statusBadge = (status: Customer["status"]) =>
  status === "active" ? (
    <Badge className="bg-success-soft text-success hover:bg-success-soft">Activo</Badge>
  ) : (
    <Badge variant="secondary">Inactivo</Badge>
  )

/** `CUIT 20-12345678-6` / `DNI 12345678`; vacío sin documento. */
function formatDocument(customer: Customer): string {
  if (!customer.doc_type || !customer.doc_number) return ""
  const label = customer.doc_type.toUpperCase()
  const n = customer.doc_number
  const shown = customer.doc_type !== "dni" && n.length === 11 ? `${n.slice(0, 2)}-${n.slice(2, 10)}-${n.slice(10)}` : n
  return `${label} ${shown}`
}

export function CustomersScreen() {
  const queryClient = useQueryClient()
  const canManage = useAuth().can("catalog.manage")
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [ivaCondition, setIvaCondition] = useState<IvaCondition | "all">("all")
  const [category, setCategory] = useState<CustomerCategory | "all">("all")
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  // `editing`: undefined = modal cerrado, null = alta, cliente = edición.
  const [editing, setEditing] = useState<Customer | null | undefined>(undefined)
  const [toDelete, setToDelete] = useState<Customer | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Con la búsqueda vacía se usa "" de inmediato (sin esperar el retardo): limpiar no muestra resultados viejos.
  const debouncedSearch = useDebouncedValue(search.trim(), 300)
  const q = search.trim() === "" ? "" : debouncedSearch

  // La página pertenece a la combinación de filtros que la pidió: al cambiar cualquiera vuelve a la 1
  // sin consultar antes la página vieja con filtros nuevos.
  const filterKey = JSON.stringify([q, status, ivaCondition, category])
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1

  const list = $api.useQuery(
    "get",
    "/api/v1/customers",
    {
      params: {
        query: {
          page,
          page_size: PAGE_SIZE,
          ...(q && { q }),
          ...(status !== "all" && { status }),
          ...(ivaCondition !== "all" && { iva_condition: ivaCondition }),
          ...(category !== "all" && { category }),
        },
      },
    },
    { placeholderData: keepPreviousData },
  )
  const setPage = useCallback((next: number) => setPageState({ key: filterKey, page: next }), [filterKey])
  useClampedPage(page, list.data?.total, PAGE_SIZE, setPage)
  const remove = $api.useMutation("delete", "/api/v1/customers/{customer_id}")

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["get", "/api/v1/customers"] })

  const hasFilters = q !== "" || status !== "all" || ivaCondition !== "all" || category !== "all"
  const activeFiltersCount =
    (status !== "all" ? 1 : 0) + (ivaCondition !== "all" ? 1 : 0) + (category !== "all" ? 1 : 0)

  const clearFilters = () => {
    setSearch("")
    setStatus("all")
    setIvaCondition("all")
    setCategory("all")
  }

  const confirmDelete = () => {
    if (!toDelete || remove.isPending) return
    setDeleteError(null)
    remove.mutate(
      { params: { path: { customer_id: toDelete.id } } },
      {
        onSuccess: () => {
          setToDelete(null)
          void invalidate()
        },
        onError: (error) => {
          const code = apiErrorCode(error)
          setDeleteError(apiErrorMessage(code))
          if (code === "customer_not_found") void invalidate() // ya no existe: refresca la lista
        },
      },
    )
  }

  const items = list.data?.items ?? []

  const loading = (
    <div role="status" aria-label="Cargando clientes" className="space-y-3 p-4">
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
    // Página vacía fuera de rango (se está volviendo a una válida): nunca "vacío" falso. Si la página
    // es válida y viene vacía con total>0 (inconsistencia del backend) se muestra el vacío normal.
    if (items.length === 0 && list.data.total > 0 && page > lastPage(list.data.total, PAGE_SIZE)) return loading
    if (items.length === 0) {
      return hasFilters ? (
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">No hay clientes con esos filtros</p>
          <Button variant="outline" onClick={clearFilters}>
            Limpiar filtros
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-foreground">Todavía no hay clientes</p>
          {canManage && (
            <p className="text-sm text-muted-foreground">Creá el primero con el botón “Nuevo cliente”.</p>
          )}
        </div>
      )
    }
    return (
      <div className="overflow-auto h-full">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              <TableHead>Cliente</TableHead>
              <TableHead>Contacto</TableHead>
              <TableHead>Documento</TableHead>
              <TableHead>Condición IVA</TableHead>
              <TableHead>Categoría</TableHead>
              <TableHead>Estado</TableHead>
              {canManage && <TableHead className="w-16">Acciones</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((customer) => (
              <TableRow key={customer.id} className="hover:bg-muted/50">
                <TableCell>
                  <div className="font-medium text-foreground">{customer.name}</div>
                  {(customer.address || customer.city) && (
                    <div className="text-sm text-muted-foreground flex items-center gap-1">
                      <MapPin aria-hidden className="w-3 h-3" />
                      {[customer.address, customer.city].filter(Boolean).join(", ")}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  {customer.email && (
                    <div className="text-sm text-muted-foreground flex items-center gap-1">
                      <Mail aria-hidden className="w-3 h-3" />
                      {customer.email}
                    </div>
                  )}
                  {customer.phone && (
                    <div className="text-sm text-muted-foreground flex items-center gap-1">
                      <Phone aria-hidden className="w-3 h-3" />
                      {customer.phone}
                    </div>
                  )}
                </TableCell>
                <TableCell className="tabular text-foreground">{formatDocument(customer)}</TableCell>
                <TableCell className="text-foreground">{ivaLabel(customer.iva_condition)}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-foreground">
                    {customer.category}
                  </Badge>
                </TableCell>
                <TableCell>{statusBadge(customer.status)}</TableCell>
                {canManage && (
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" aria-label={`Acciones de ${customer.name}`}>
                          <MoreHorizontal aria-hidden className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setEditing(customer)}>
                          <Edit className="w-4 h-4 mr-2" />
                          Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => {
                            setDeleteError(null)
                            setToDelete(customer)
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
            ))}
          </TableBody>
        </Table>
      </div>
    )
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 h-full flex flex-col bg-background">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold tracking-tight tabular text-foreground">Clientes</h1>
        {canManage && (
          <Button onClick={() => setEditing(null)} className="bg-primary hover:bg-primary/90">
            <Plus className="w-4 h-4 mr-2" />
            Nuevo cliente
          </Button>
        )}
      </div>

      <div className="flex justify-end mb-6">
        <div className="flex gap-4">
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
            <Input
              type="search"
              aria-label="Buscar clientes"
              placeholder="Buscar por nombre, email o documento..."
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
                    <Label htmlFor="filter-iva" className="text-sm font-medium text-foreground">
                      Condición IVA
                    </Label>
                    <NativeSelect
                      id="filter-iva"
                      value={ivaCondition}
                      onChange={(e) => setIvaCondition(e.target.value as IvaCondition | "all")}
                    >
                      <option value="all">Todas</option>
                      {IVA_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <Label htmlFor="filter-category" className="text-sm font-medium text-foreground">
                      Categoría
                    </Label>
                    <NativeSelect
                      id="filter-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as CustomerCategory | "all")}
                    >
                      <option value="all">Todas</option>
                      {CATEGORY_OPTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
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
      </div>

      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-0">{renderBody()}</CardContent>
      </Card>

      {list.data && (
        <div className="mt-4">
          <DataPagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} />
        </div>
      )}

      {canManage && editing !== undefined && (
        <CustomerModal
          key={editing?.id ?? "new"}
          customer={editing}
          isOpen
          onClose={() => setEditing(undefined)}
          onSaved={() => void invalidate()}
          onStale={() => void invalidate()}
        />
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && !remove.isPending && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar cliente</AlertDialogTitle>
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

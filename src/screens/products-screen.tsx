import { useState, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Plus,
  Search,
  Filter,
  MoreHorizontal,
  Edit,
  Trash2,
  Package,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  X,
} from "lucide-react"
import { ProductModal } from "./product-modal"

const products = [
  {
    id: 1,
    name: "Laptop Dell XPS 13",
    sku: "DELL-XPS13-001",
    category: "Computadoras",
    supplier: "Dell Technologies",
    costPrice: 42000,
    salePrice: 58000,
    stock: 15,
    minStock: 5,
    maxStock: 50,
    status: "active",
    lastUpdated: "2024-01-15",
  },
  {
    id: 2,
    name: 'Monitor Samsung 24"',
    sku: "SAM-MON24-002",
    category: "Monitores",
    supplier: "Samsung Electronics",
    costPrice: 18000,
    salePrice: 25000,
    stock: 8,
    minStock: 10,
    maxStock: 30,
    status: "active",
    lastUpdated: "2024-01-14",
  },
  {
    id: 3,
    name: "Mouse Logitech MX Master",
    sku: "LOG-MX-003",
    category: "Periféricos",
    supplier: "Logitech International",
    costPrice: 3500,
    salePrice: 4800,
    stock: 25,
    minStock: 15,
    maxStock: 100,
    status: "active",
    lastUpdated: "2024-01-13",
  },
  {
    id: 4,
    name: "Teclado Corsair K95",
    sku: "COR-K95-004",
    category: "Periféricos",
    supplier: "Corsair Gaming",
    costPrice: 8500,
    salePrice: 12000,
    stock: 2,
    minStock: 8,
    maxStock: 25,
    status: "active",
    lastUpdated: "2024-01-12",
  },
  {
    id: 5,
    name: "Impresora Canon Pixma",
    sku: "CAN-PIX-005",
    category: "Impresoras",
    supplier: "Canon Inc.",
    costPrice: 15000,
    salePrice: 21000,
    stock: 0,
    minStock: 5,
    maxStock: 20,
    status: "inactive",
    lastUpdated: "2024-01-10",
  },
]

const categories = ["Todas", "Computadoras", "Monitores", "Periféricos", "Impresoras", "Accesorios"]
const suppliers = [
  "Todos",
  "Dell Technologies",
  "Samsung Electronics",
  "Logitech International",
  "Corsair Gaming",
  "Canon Inc.",
]
const stockLevels = ["Todos", "En Stock", "Stock Bajo", "Sin Stock"]

export function ProductsScreen() {
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [filters, setFilters] = useState({
    category: "Todas",
    supplier: "Todos",
    stockLevel: "Todos",
    status: "Todos",
  })
  const [isFilterOpen, setIsFilterOpen] = useState(false)

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchesSearch =
        product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        product.sku.toLowerCase().includes(searchTerm.toLowerCase()) ||
        product.category.toLowerCase().includes(searchTerm.toLowerCase())

      const matchesCategory = filters.category === "Todas" || product.category === filters.category
      const matchesSupplier = filters.supplier === "Todos" || product.supplier === filters.supplier

      const matchesStockLevel =
        filters.stockLevel === "Todos" ||
        (filters.stockLevel === "En Stock" && product.stock > product.minStock) ||
        (filters.stockLevel === "Stock Bajo" && product.stock <= product.minStock && product.stock > 0) ||
        (filters.stockLevel === "Sin Stock" && product.stock === 0)

      const matchesStatus = filters.status === "Todos" || product.status === filters.status

      return matchesSearch && matchesCategory && matchesSupplier && matchesStockLevel && matchesStatus
    })
  }, [searchTerm, filters])

  const handleCreateProduct = () => {
    setSelectedProduct(null)
    setIsModalOpen(true)
  }

  const handleEditProduct = (product) => {
    setSelectedProduct(product)
    setIsModalOpen(true)
  }

  const getStockBadge = (product) => {
    if (product.stock === 0) {
      return <Badge variant="destructive">Sin Stock</Badge>
    } else if (product.stock <= product.minStock) {
      return (
        <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100 dark:bg-yellow-900 dark:text-yellow-200">
          Stock Bajo
        </Badge>
      )
    } else {
      return (
        <Badge className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900 dark:text-green-200">
          En Stock
        </Badge>
      )
    }
  }

  const getStatusBadge = (status: string) => {
    return status === "active" ? (
      <Badge className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900 dark:text-green-200">
        Activo
      </Badge>
    ) : (
      <Badge variant="secondary">Inactivo</Badge>
    )
  }

  const clearFilters = () => {
    setFilters({
      category: "Todas",
      supplier: "Todos",
      stockLevel: "Todos",
      status: "Todos",
    })
  }

  const activeFiltersCount = Object.values(filters).filter((value) => value !== "Todos").length

  // Métricas
  const metrics = {
    total: products.length,
    active: products.filter((p) => p.status === "active").length,
    lowStock: products.filter((p) => p.stock <= p.minStock && p.stock > 0).length,
    outOfStock: products.filter((p) => p.stock === 0).length,
    totalValue: products.reduce((sum, p) => sum + p.salePrice * p.stock, 0),
  }

  return (
    <div className="p-6 h-full flex flex-col bg-background">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold text-foreground">Gestión de Productos</h1>
        <Button onClick={handleCreateProduct} className="bg-green-500 hover:bg-green-600">
          <Plus className="w-4 h-4 mr-2" />
          Añadir Producto
        </Button>
      </div>

      {/* Métricas rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Productos</p>
                <p className="text-xl font-bold text-foreground">{metrics.total}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Activos</p>
                <p className="text-xl font-bold text-foreground">{metrics.active}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-yellow-100 dark:bg-yellow-900 rounded-lg flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Stock Bajo</p>
                <p className="text-xl font-bold text-foreground">{metrics.lowStock}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-red-100 dark:bg-red-900 rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Sin Stock</p>
                <p className="text-xl font-bold text-foreground">{metrics.outOfStock}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-100 dark:bg-purple-900 rounded-lg flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Valor Total</p>
                <p className="text-xl font-bold text-foreground">${metrics.totalValue.toLocaleString("es-AR")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Barra de búsqueda y filtros */}
      <Card className="mb-6">
        <CardContent className="p-4">
          <div className="flex gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
              <Input
                placeholder="Buscar por nombre, SKU o categoría..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" className="flex items-center gap-2 bg-transparent">
                  <Filter className="w-4 h-4" />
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
                        <X className="w-4 h-4 mr-1" />
                        Limpiar
                      </Button>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="text-sm font-medium text-foreground">Categoría</label>
                      <Select
                        value={filters.category}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, category: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {categories.map((category) => (
                            <SelectItem key={category} value={category}>
                              {category}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <label className="text-sm font-medium text-foreground">Proveedor</label>
                      <Select
                        value={filters.supplier}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, supplier: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {suppliers.map((supplier) => (
                            <SelectItem key={supplier} value={supplier}>
                              {supplier}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <label className="text-sm font-medium text-foreground">Nivel de Stock</label>
                      <Select
                        value={filters.stockLevel}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, stockLevel: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {stockLevels.map((level) => (
                            <SelectItem key={level} value={level}>
                              {level}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <label className="text-sm font-medium text-foreground">Estado</label>
                      <Select
                        value={filters.status}
                        onValueChange={(value) => setFilters((prev) => ({ ...prev, status: value }))}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Todos">Todos</SelectItem>
                          <SelectItem value="active">Activo</SelectItem>
                          <SelectItem value="inactive">Inactivo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </CardContent>
      </Card>

      {/* Tabla de productos */}
      <Card className="flex-1 overflow-hidden">
        <CardContent className="p-0">
          <div className="overflow-auto h-full">
            <Table>
              <TableHeader className="sticky top-0 bg-background z-10">
                <TableRow>
                  <TableHead className="text-foreground">Producto</TableHead>
                  <TableHead className="text-foreground">SKU</TableHead>
                  <TableHead className="text-foreground">Categoría</TableHead>
                  <TableHead className="text-foreground">Proveedor</TableHead>
                  <TableHead className="text-foreground">Precio Costo</TableHead>
                  <TableHead className="text-foreground">Precio Venta</TableHead>
                  <TableHead className="text-foreground">Stock</TableHead>
                  <TableHead className="text-foreground">Estado Stock</TableHead>
                  <TableHead className="text-foreground">Estado</TableHead>
                  <TableHead className="w-16 text-foreground">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProducts.map((product) => (
                  <TableRow key={product.id} className="hover:bg-muted/50">
                    <TableCell>
                      <div>
                        <div className="font-medium text-foreground">{product.name}</div>
                        <div className="text-sm text-muted-foreground">Actualizado: {product.lastUpdated}</div>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-sm text-foreground">{product.sku}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-foreground">
                        {product.category}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-foreground">{product.supplier}</TableCell>
                    <TableCell className="font-mono font-semibold text-foreground">
                      ${product.costPrice.toLocaleString("es-AR")}
                    </TableCell>
                    <TableCell className="font-mono font-semibold text-green-600 dark:text-green-400">
                      ${product.salePrice.toLocaleString("es-AR")}
                    </TableCell>
                    <TableCell>
                      <div className="text-center">
                        <div className="font-semibold text-foreground">{product.stock}</div>
                        <div className="text-xs text-muted-foreground">Min: {product.minStock}</div>
                      </div>
                    </TableCell>
                    <TableCell>{getStockBadge(product)}</TableCell>
                    <TableCell>{getStatusBadge(product.status)}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm">
                            <MoreHorizontal className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleEditProduct(product)}>
                            <Edit className="w-4 h-4 mr-2" />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-red-600 dark:text-red-400">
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
        </CardContent>
      </Card>

      {/* Botón flotante */}
      <Button
        onClick={handleCreateProduct}
        className="fixed bottom-6 right-6 w-14 h-14 rounded-full bg-green-500 hover:bg-green-600 shadow-lg"
        size="icon"
      >
        <Plus className="w-6 h-6" />
      </Button>

      {/* Modal de producto */}
      <ProductModal product={selectedProduct} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </div>
  )
}

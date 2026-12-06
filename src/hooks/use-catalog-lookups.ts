import { $api } from "@/api/query"

/** Cuántas categorías o proveedores se piden para los selectores (máximo de página de la API). */
export const LOOKUP_PAGE_SIZE = 200

/** Categorías para selectores y nombres de la lista (primeras 200). */
export function useCategories() {
  return $api.useQuery("get", "/api/v1/categories", { params: { query: { page_size: LOOKUP_PAGE_SIZE } } })
}

/** Proveedores para selectores y nombres de la lista (primeros 200). */
export function useSuppliers() {
  return $api.useQuery("get", "/api/v1/suppliers", { params: { query: { page_size: LOOKUP_PAGE_SIZE } } })
}

/** Textos en español para los códigos de error estables del backend (`{"detail": "<codigo>"}`). */
const MESSAGES: Record<string, string> = {
  // Categorías
  category_in_use: "La categoría tiene productos: movelos a otra categoría antes de borrarla.",
  category_name_taken: "Ya existe una categoría con ese nombre.",
  category_not_found: "La categoría no existe o fue eliminada.",
  // Productos y stock
  product_not_found: "El producto no existe o fue eliminado.",
  product_not_available: "El producto no está disponible (está inactivo o fue eliminado).",
  sku_taken: "Ya existe un producto con ese SKU.",
  sale_price_out_of_range: "El precio de venta calculado queda fuera del rango permitido.",
  invalid_stock_range: "El stock mínimo no puede ser mayor que el máximo.",
  invalid_quantity: "La cantidad no es válida.",
  stock_out_of_range: "La cantidad resultante supera el máximo que admite el stock.",
  insufficient_stock: "No hay stock suficiente: el saldo no puede quedar negativo.",
  reason_required: "Indicá el motivo del ajuste.",
  initial_not_allowed: "El movimiento inicial no se puede registrar a mano.",
  sort_not_allowed: "No se puede ordenar por ese campo.",
  filter_not_allowed: "No se puede filtrar por ese campo.",
  // Proveedores
  supplier_not_found: "El proveedor no existe o fue eliminado.",
  supplier_in_use: "El proveedor tiene productos: cambialos de proveedor antes de borrarlo.",
  supplier_tax_id_taken: "Ya existe un proveedor con ese CUIT.",
  // Clientes
  customer_not_found: "El cliente no existe o fue eliminado.",
  customer_document_taken: "Ya existe un cliente con ese documento.",
  invalid_cuit: "El CUIT no es válido.",
  invalid_dni: "El DNI no es válido.",
  document_incomplete: "Completá el tipo y el número de documento.",
  cuit_required_for_iva_condition: "La condición frente al IVA elegida exige un CUIT.",
  // Caja y ventas
  cash_session_not_found: "No tenés una caja abierta.",
  cash_session_already_open: "Ya tenés una caja abierta.",
  cash_session_closed: "La caja ya está cerrada.",
  cash_session_required: "Abrí tu caja antes de vender.",
  insufficient_cash: "No hay tanto efectivo en la caja para retirar.",
  payments_mismatch: "Los pagos tienen que sumar el total de la venta.",
  duplicate_product: "Un producto aparece dos veces en la venta.",
  duplicate_payment_method: "Un medio de pago aparece dos veces.",
  sale_not_found: "La venta no existe.",
  sale_already_voided: "La venta ya estaba anulada.",
  // Compras
  purchase_order_not_found: "La orden de compra no existe.",
  purchase_order_not_draft: "La orden ya se envió: solo se edita en borrador.",
  purchase_order_not_open: "La orden no está pendiente de recepción.",
  purchase_order_not_cancellable: "La orden ya se recibió completa o ya estaba cancelada.",
  purchase_order_item_not_found: "Ese producto no es parte de la orden.",
  quantity_exceeds_pending: "No se puede recibir más de lo que falta.",
  duplicate_item: "Un producto aparece dos veces en la recepción.",
  exchange_rate_required: "Cargá el tipo de cambio para una orden en dólares.",
  exchange_rate_not_allowed: "Una orden en pesos no lleva tipo de cambio.",
  invalid_cost: "El costo queda fuera del rango permitido.",
  // Reportes
  invalid_period: "La fecha de inicio no puede ser posterior a la de fin.",
  period_too_long: "El período puede tener como máximo 366 días.",
  // Sesión y permisos
  tenant_suspended: "Este comercio está suspendido. Contactá al soporte.",
  membership_disabled: "Tu acceso a este comercio está deshabilitado.",
  forbidden: "No tenés permiso para hacer esto.",
  not_authenticated: "Tu sesión no está iniciada. Volvé a ingresar.",
  invalid_token: "Tu sesión expiró. Volvé a ingresar.",
  invalid_credentials: "Correo o contraseña incorrectos.",
  csrf_header_required: "La petición no es válida. Recargá la página e intentá de nuevo.",
}

const GENERIC = "Ocurrió un error inesperado. Probá de nuevo en un momento."

export function apiErrorMessage(code: string | undefined): string {
  return code !== undefined && Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : GENERIC
}

/** Código estable de un cuerpo de error `{"detail": "<codigo>"}`; `undefined` si no tiene esa forma (p. ej. 422). */
export function apiErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("detail" in error)) return undefined
  const { detail } = error
  return typeof detail === "string" ? detail : undefined
}

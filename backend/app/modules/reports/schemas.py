"""Salida de la API de reportes. Montos en pesos con 2 decimales; cantidades con 3."""

import uuid
from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field

from app.modules.sales.models import PaymentMethod


class Period(BaseModel):
    date_from: date
    date_to: date = Field(description="Inclusive.")


class PaymentShare(BaseModel):
    method: PaymentMethod
    amount: Decimal


class DaySales(BaseModel):
    day: date
    sales_count: int
    total: Decimal


class SalesReport(BaseModel):
    """Ventas no anuladas del período (por fecha de la venta, en hora argentina)."""

    period: Period
    sales_count: int
    total: Decimal
    average_ticket: Decimal = Field(description="Total / cantidad de ventas; 0 si no hubo.")
    voided_count: int
    voided_total: Decimal
    payments: list[PaymentShare]
    by_day: list[DaySales] = Field(description="Un día por fila, también los días sin ventas.")


class ProductSales(BaseModel):
    product_id: uuid.UUID
    product_name: str
    product_sku: str
    quantity: Decimal
    total: Decimal


class TopProductsReport(BaseModel):
    period: Period
    items: list[ProductSales]


class StockAlert(BaseModel):
    product_id: uuid.UUID
    name: str
    sku: str
    stock_quantity: Decimal
    min_stock: Decimal | None


class InventoryReport(BaseModel):
    """Foto actual del stock de productos activos (no depende de un período)."""

    active_products: int
    out_of_stock_count: int
    low_stock_count: int
    value_at_cost: Decimal = Field(description="Suma de saldo × costo, saldos positivos.")
    value_at_sale_price: Decimal = Field(description="Suma de saldo × precio de venta.")
    alerts: list[StockAlert] = Field(
        description="Sin stock y bajo el mínimo, los más urgentes primero (hasta 100)."
    )


class SupplierPurchases(BaseModel):
    supplier_id: uuid.UUID
    supplier_name: str
    receipts_count: int
    total_ars: Decimal


class PurchasesReport(BaseModel):
    """Lo recibido en el período (por fecha de recepción), valuado al costo de la orden en
    pesos."""

    period: Period
    total_ars: Decimal
    suppliers: list[SupplierPurchases]

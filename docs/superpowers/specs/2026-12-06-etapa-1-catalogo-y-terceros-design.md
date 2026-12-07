# Etapa 1: Catálogo y terceros — Diseño

Fecha: 2026-12-06. Parte del [diseño general del backend](2026-12-02-backend-multicomercio-design.md) (§13, etapa 1). Este documento manda sobre el general en lo que se contradigan.

## 1. Intención

Que las pantallas **Productos, Proveedores y Clientes** dejen de usar datos de ejemplo y trabajen contra el backend: cada comercio carga y consulta su propio catálogo, con el stock como libro de movimientos y los clientes con su condición frente al IVA. Es la primera etapa con tablas de negocio, así que también fija el patrón (repositorios, Unit of Work, aislamiento por comercio) que seguirán las etapas siguientes.

Resultado visible: un administrador crea productos, proveedores y clientes reales; el cajero puede buscar productos y clientes (lo necesitará Caja en la etapa 2); dos comercios nunca ven los datos del otro.

## 2. Alcance

**Metas**
- Productos con categoría, proveedor opcional, costo, markup, porcentajes de impuestos y **precio de venta guardado** (calculado por el backend), SKU único por comercio, stock mínimo y máximo, estado activo/inactivo y borrado lógico.
- Categorías de producto por comercio (tabla).
- Stock como **libro de movimientos**: alta inicial y ajustes (entrada o salida con motivo); saldo por producto actualizado en la misma transacción.
- Proveedores y clientes con ABM, búsqueda y filtros. Clientes con documento (CUIT, CUIL o DNI) validado, **condición frente al IVA**, límite de crédito y condiciones de pago.
- Listados con búsqueda, filtros, orden y paginación en el servidor.
- Permisos en el backend: lectura de productos y clientes con `catalog.read`; ABM con `catalog.manage`. **El cajero no ve costo ni márgenes** (sección 7).
- Auditoría de cambios de costo, precio, markup, impuestos, ajustes de stock y borrados.
- Las tres pantallas del frontend conectadas a la API, sin cambiar su diseño visual.
- Infraestructura nueva: **Repository y Unit of Work** (sección 4) y un test de cobertura RLS más estricto.

**No-metas**
- Cuenta corriente y saldo de clientes, y "total de compras": dependen de ventas (etapa 2).
- Órdenes de compra y recepciones (etapa 3); la calculadora de precios y el tratamiento correcto de IVA y percepciones (etapa 3).
- Facturación (etapa 5). Solo se guarda la condición IVA del cliente.
- Importación masiva desde planillas, imágenes de producto, códigos de barras, variantes, listas de precios, múltiples depósitos.
- Calificación (`rating`) de proveedores: el diseño de ejemplo la muestra pero no tiene de dónde salir.

**Anti-metas (fracasos aunque "funcione")**
- Un comercio que ve o modifica datos de otro.
- Un número de stock editado sin dejar movimiento.
- Dinero en `float`, o un precio calculado distinto en el servidor y en la vista previa del formulario.
- Borrar físicamente algo que tendrá historia (ventas, stock).

## 3. Decisiones tomadas con Agustín

- **Arquitectura:** se mantiene la estructura por módulos del backend (`router`, `models`, `schemas`, `service`) y se suman **Repository** y **Unit of Work**. No se adopta arquitectura hexagonal completa.
- **Precio:** el producto guarda costo, markup y porcentajes; la fórmula es la del modal actual; el **precio de venta se guarda** y lo calcula el backend en cada alta o cambio.

## 4. Arquitectura de la etapa

```
core/uow.py               # UnitOfWork genérico: sesión con contexto de comercio, commit/rollback. No importa módulos.
modules/catalog/          # productos y categorías
modules/inventory/        # movimientos de stock
modules/parties/          # clientes y proveedores
  repository.py  service.py  models.py  schemas.py  router.py   (por módulo)
```

- El **repositorio** de cada módulo encapsula las consultas y escrituras de SQLAlchemy; es una clase concreta que recibe la sesión. El **service** contiene las reglas, usa repositorios y decide el `commit`. El router queda delgado.
- Una operación que cruza módulos (por ejemplo, un ajuste de stock que actualiza el saldo del producto) usa **un solo Unit of Work y una sola transacción**. Los módulos se hablan por funciones de service, no por las tablas del otro.
- `core/` no importa ningún módulo. Para lograrlo, `AuditLog` y el acceso al principal salen de `modules.identity` hacia un lugar que `core/` pueda usar (deuda de la etapa 0). `identity` se adapta al patrón solo cuando se lo toque.
- Las interfaces abstractas (`Protocol`) aparecen solo cuando haya un segundo adaptador real (por ejemplo `FiscalProvider`, etapa 5).

## 5. Modelo de datos

Todas las tablas llevan `tenant_id`, `ENABLE` y `FORCE ROW LEVEL SECURITY` con la política estándar del proyecto, y entran en el test de aislamiento.

- **categories:** nombre (único por comercio, sin distinguir mayúsculas), `deleted_at`.
- **products:** nombre, SKU (único por comercio entre los no borrados), descripción, categoría, proveedor (opcional), `cost` NUMERIC(14,4), `markup_pct`, `iva_pct`, `ganancias_pct`, `iibb_pct`, `otros_pct` (NUMERIC, ≥ 0), `sale_price` NUMERIC(14,4) guardado, `min_stock`, `max_stock`, `stock_quantity` (saldo), `status` (activo/inactivo), `deleted_at`, marcas de creación y cambio.
- **stock_movements:** producto, tipo (`initial`, `adjustment_in`, `adjustment_out`; más adelante `purchase_receipt`, `sale`, `sale_void`), cantidad con signo NUMERIC(14,3), motivo (obligatorio en ajustes), saldo resultante, referencia opcional (tipo e id del origen), usuario y fecha. **No se actualiza ni se borra.**
- **suppliers:** nombre, contacto, email, teléfono, dirección, categoría, CUIT (validado, único por comercio entre los no borrados si está presente), condiciones de pago, sitio web, notas, estado, `deleted_at`.
- **customers:** nombre, email, teléfono, dirección, ciudad, código postal, tipo y número de documento (CUIT, CUIL, DNI), **condición IVA** (responsable inscripto, monotributo, exento, consumidor final), categoría (VIP, Premium, Regular, Nuevo), límite de crédito NUMERIC(14,2), condiciones de pago, notas, estado, `deleted_at`. El campo `customerType` (A/B/C) del diseño de ejemplo se elimina: el tipo de factura se deduce de la condición IVA cuando exista la facturación.

## 6. Reglas de negocio

- **Fórmula** (la del modal actual, replicada tal cual): `precio de venta = (costo + costo × (IVA% + Ganancias% + IIBB% + Otros%) / 100) × (1 + markup% / 100)`. Se calcula con `Decimal` en una función de dominio única y se guarda redondeado a 4 decimales. El margen que muestra el modal (`precio − costo`) mezcla IVA con ganancia; se muestra igual y se corrige en la calculadora de la etapa 3.
- **El frontend** calcula la misma fórmula solo como vista previa. Para que nunca diverja, una lista de casos de prueba (entradas y resultados esperados) vive en un archivo compartido y la ejecutan tanto los tests del backend como los del frontend.
- **Stock:** el saldo cambia solo a través de un movimiento, en la misma transacción, con el producto bloqueado (`FOR UPDATE`) para que dos ajustes simultáneos no se pisen. Un ajuste que dejaría el saldo negativo se rechaza. La política de vender con stock negativo se decide en la etapa 2.
- **Alta de producto con stock inicial:** el producto nace con saldo 0 y, si se informa stock, se registra un movimiento `initial` en la misma transacción.
- **Borrado:** lógico. Un producto, proveedor o cliente borrado no aparece en listados ni búsquedas y libera su SKU o documento; sus movimientos y referencias se conservan. No se puede borrar una categoría con productos activos.
- **Estado inactivo:** el registro sigue existiendo y visible con el filtro correspondiente, pero no se ofrece para nuevas operaciones.
- **Validaciones:** CUIT y CUIL con dígito verificador; DNI numérico; porcentajes entre 0 y 1000; costo y cantidades no negativos; longitudes máximas en todos los textos.
- **Auditoría:** se registra quién cambió qué en costo, markup, impuestos, precio, ajustes de stock y borrados, con valores anterior y nuevo. Los datos personales de clientes no se copian al registro más allá del identificador.

## 7. API (prefijo `/api/v1`)

- Productos, categorías, proveedores y clientes: `GET` lista (parámetros `q`, filtros, `sort`, `page`, `page_size`; 50 por defecto, 200 máximo), `GET` uno, `POST`, `PATCH`, `DELETE` (lógico).
- Productos: filtros por categoría, proveedor, estado y nivel de stock (en stock, bajo, sin stock); la búsqueda `q` cubre nombre y SKU.
- Stock: `POST /products/{id}/stock-movements` (ajuste o inicial) y `GET /products/{id}/stock-movements` (historial paginado).
- Clientes: búsqueda `q` por nombre, documento, email; filtros por categoría, condición IVA y estado.
- Permisos: lectura de productos y clientes con `catalog.read` (incluye al cajero, que la necesitará para Caja); todo lo que escribe, todo lo de proveedores y el historial de movimientos de stock con `catalog.manage`. Cada endpoint declara su permiso y tiene prueba por rol. **Decisión de Agustín:** el cajero no puede dar de alta ni editar clientes por ahora; se reevalúa en la etapa 2, cuando se vea cómo trabaja Caja.
- **Vista restringida del producto (decisión de Agustín: el cajero no ve el costo).** Quien tiene `catalog.read` pero no `catalog.manage` recibe de `GET /products` y `GET /products/{id}` solo: id, nombre, SKU, categoría, descripción, precio de venta, saldo de stock y estado. **No recibe** costo, markup, porcentajes de impuestos, stock mínimo y máximo ni proveedor. Con `catalog.manage` se devuelve la vista completa. Son dos esquemas distintos, para que el contrato OpenAPI y el cliente tipado reflejen la diferencia y el frontend no dependa de campos opcionales.
- **Sin fugas indirectas:** para el rol restringido, ordenar o filtrar por un campo oculto (costo, markup, proveedor, impuestos) se rechaza con 400, y los mensajes de error no revelan valores ocultos. La búsqueda `q` solo cubre nombre y SKU.
- Los errores usan el formato ya existente del backend; los de conflicto (SKU o documento repetido) devuelven 409 con un código estable.

## 8. Frontend

- Las pantallas Productos, Proveedores y Clientes y sus modales usan el cliente tipado (`$api`) en lugar de las constantes. El diseño visual no cambia.
- Los filtros pasan del cliente al servidor; la búsqueda aplica un retardo corto antes de consultar.
- El modal de producto conserva la vista previa del cálculo, con la misma fórmula (archivo de casos compartido).
- Las pantallas de Productos y Clientes ya no aparecen para el cajero (reglas de la etapa 0); la vista restringida es lo que usará Caja en la etapa 2. Si el cajero entra a una URL de gestión, la guarda lo redirige.
- El modal de cliente reemplaza el tipo A/B/C por la condición IVA y agrega tipo y número de documento.
- Estados de carga, vacío y error en cada pantalla. Los datos se invalidan tras cada alta, cambio o borrado.
- Las columnas que dependen de ventas (por ejemplo "total de compras") se ocultan hasta la etapa 2, en lugar de mostrar un valor falso.

## 9. Pruebas

- **Aislamiento:** cada tabla nueva tiene prueba de que otro comercio no puede leer, escribir ni borrar sus filas. El test de cobertura RLS pasa a exigir que **cada política referencie `app.tenant_id`** (hoy una política `USING (true)` pasaría).
- Permisos por rol en cada endpoint (cajero, administrador, dueño). Para el cajero, además: la respuesta de productos no contiene ningún campo oculto (se verifica el JSON completo, no solo el esquema), ordenar o filtrar por campos ocultos da 400, y alta, edición y borrado de clientes dan 403.
- Concurrencia de stock: dos ajustes simultáneos sobre el mismo producto no pierden ninguno ni dejan saldo negativo.
- La fórmula de precio contra la lista compartida de casos; el saldo siempre igual a la suma de movimientos.
- Unicidad de SKU y documento (incluyendo registros borrados y comercios distintos).
- Las pruebas corren contra PostgreSQL real, como en la etapa 0. La prueba de aceptación se amplía a dos comercios con catálogos propios.
- Frontend: pruebas de las pantallas con la API simulada para carga, vacío, error y filtros.

## 10. Enfoques considerados

- **Precio:** (1) guardar el precio calculado por el backend [elegido]: permite ordenar, filtrar y reportar en SQL; (2) calcularlo en cada lectura: siempre al día, sin orden ni filtro en la base; (3) guardar solo costo y precio final: descartado, no es lo que hace el modal.
- **Arquitectura:** hexagonal completa por módulo (dominio, aplicación y adaptadores, con test de arquitectura) frente a la estructura actual con Repository y Unit of Work [elegido]: menos archivos y sin refactor de `identity`, a cambio de un desacoplamiento menos estricto.

## 11. Decisiones mías, a confirmar

- Saldo de stock guardado en el producto (`stock_quantity`) además del libro, para filtrar y ordenar por stock en SQL.
- Cantidades con 3 decimales (preparadas para productos por peso), aunque hoy el modal use enteros.
- Categorías de producto en tabla propia; categorías de cliente y de proveedor como valores simples validados.
- Paginación por página y tamaño (no por cursor); búsqueda con `ILIKE`, sin índices de texto hasta que haga falta.
- Ganancias, IIBB y "otros" se guardan como porcentajes opcionales por producto, aunque no sean costos por producto en sentido estricto.
- **Documento del cliente:** tipo y número son opcionales (un consumidor final puede no tener). Si hay número, es único por comercio entre los clientes no borrados (409 si se repite). El dígito verificador se valida solo para CUIT y CUIL; para DNI solo el formato. Un cliente "responsable inscripto" exige CUIT.
- **Borrados con referencias:** no se puede borrar un proveedor que tenga productos no borrados (409; primero se reasignan o se borran). Un producto con stock se puede desactivar o borrar (lógico); su historial queda. "Con productos activos", para una categoría, significa productos no borrados, cualquiera sea su estado. No se registran movimientos sobre productos inactivos o borrados.
- **Movimiento `initial`:** solo se acepta mientras el producto no tenga ningún movimiento; después, únicamente ajustes. Con el producto ya movido, un segundo `initial` devuelve 409.
- **Condiciones de pago:** texto corto con longitud máxima (por ejemplo "Contado", "30 días"), sin lista cerrada, hasta que existan cuentas corrientes (etapa 2).

## 12. Queda a cargo de quien construye

- Nombres exactos de columnas, índices y restricciones; el orden de las migraciones.
- Cómo lograr que la creación de un producto con stock inicial sea atómica sin que `catalog` e `inventory` se importen mutuamente.
- La forma concreta del Unit of Work y de la inyección en FastAPI, y el formato de los errores de validación.
- Diseño de los estados vacíos y de carga, y los textos de error, con el estilo ya existente.
- Deuda de la etapa 0 que corresponde atender al abrir la etapa (ver `docs/deuda-tecnica.md`, sección "Resuelto en la etapa 1").

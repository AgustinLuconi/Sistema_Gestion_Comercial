# Backend multi-comercio con facturación ARCA y cobros Mercado Pago — Diseño

Fecha: 2026-12-02 · Revisado: 2026-12-05 (orden de las etapas) · Autor del pedido: Agustín

## 1. Intención y por qué

El frontend actual ("Sistema Comercial") es una app React con nueve pantallas (Dashboard, Productos, Órdenes de Compra, Proveedores, Clientes, Caja, Calculadora, Reportes, Configuración) cuyos datos son constantes dentro del código. Se quiere convertirlo en un **producto profesional para vender a varios comercios**, donde cada comercio pueda **gestionar su negocio, facturar con ARCA (ex AFIP) y cobrar con Mercado Pago** desde el mismo sistema.

Se usa en dos modos a la vez:

- **Mostrador:** un cajero con acceso limitado a la Caja (vender, cobrar, facturar en el momento).
- **Oficina:** un administrador que ve reportes, proveedores, stock, compras y configuración.

Lo que se espera de esta etapa: un backend que reemplace los datos de ejemplo por datos reales, con usuarios, roles y separación estricta entre comercios.

## 2. Alcance

### Metas

- Varios comercios ("tenants") en una misma instalación, sin que ninguno vea datos de otro.
- Usuarios con roles por comercio (al menos: dueño/administrador y cajero).
- Catálogo de productos, stock, proveedores, clientes, compras, ventas y caja.
- Emisión de comprobantes electrónicos con ARCA: Factura A, B y C (y sus notas de crédito/débito).
- Cobros con Mercado Pago, conectando cada comercio su propia cuenta.
- Conectar las pantallas existentes al backend de forma progresiva, sin rehacer el frontend.

### No-metas (primera versión)

- **Funcionar sin internet en el mostrador** (venta offline con sincronización). Es una decisión del diseño, no del pedido: costaría mucho y se evalúa más adelante.
- Multi-sucursal con stock por sucursal (el stock es único por comercio; el modelo debe permitir agregarlo después).
- Cobro de la suscripción del propio SaaS a los comercios (solo se prevé un estado del comercio: activo/suspendido).
- Sincronización con tiendas online (Tienda Nube, Mercado Libre, WooCommerce).
- Impresión directa en ticketeras térmicas (la primera versión genera PDF/HTML imprimible desde el navegador).
- Comprobantes distintos de A/B/C y sus notas (exportación, crédito fiscal, etc.).
- Contabilidad completa, liquidación de sueldos, valuación avanzada de inventario.
- **Cuenta corriente de clientes con cobranzas parciales** (el modelo guarda límite de crédito y condición, pero la lógica de saldos se agrega después de la etapa 3).
- Compras y ventas en moneda extranjera: las **órdenes de compra** guardan moneda y tipo de cambio ingresado a mano; las **ventas** son solo en pesos.

### Anti-metas (fracasos aunque "funcione")

- Que un comercio vea o modifique datos de otro.
- Emitir dos veces el mismo comprobante, o dejar huecos/duplicados en la numeración fiscal.
- Perder una venta porque ARCA o Mercado Pago estaban caídos.
- Aceptar un aviso de pago (webhook) falso o procesar dos veces el mismo.
- Guardar datos de tarjetas (el cobro con tarjeta lo resuelve Mercado Pago).
- Guardar tokens, claves o certificados sin protección.
- Usar números de punto flotante para dinero.

## 3. Decisiones

**Decididas por Agustín**

- Base de datos: **PostgreSQL**.
- Backend: **Python + FastAPI** (opción 2 de las tres propuestas; se recomendó TypeScript, pero se eligió Python para usar `pyafipws`, la biblioteca más madura para ARCA).
- Producto **multi-comercio**, con **roles** (cajero limitado a Caja; administrador con acceso a todo).
- Facturación con **ARCA** y cobros con **Mercado Pago**.
- **Orden de entrega (2026-12-05): ARCA y Mercado Pago van al final de todo.** Primero se construye y se usa el sistema completo (fundaciones, catálogo, ventas y caja, compras y reportes, endurecimiento) y después se le agrega la facturación electrónica y los cobros. Hasta entonces las ventas emiten un **ticket interno no fiscal**. Costo asumido: el punto más riesgoso (ARCA: biblioteca con poco mantenimiento y delegación manual por comercio) se descubre tarde; se mitiga porque la venta y el comprobante ya son entidades separadas y todo pasa por la interfaz `FiscalProvider` (secciones 7 y 8), de modo que un cambio de biblioteca no toca ventas ni caja.

**Llamados del diseño (marcados para que Agustín los revise)**

- [Llamado] Un monolito modular (un solo servicio de API más un worker), no microservicios.
- [Llamado] Una sola base de datos con `tenant_id` en cada tabla y **Row-Level Security** de PostgreSQL.
- [Llamado] Primera versión **solo online**.
- [Llamado] Cada comercio conecta **su propia cuenta** de Mercado Pago (OAuth); sin comisión de la plataforma en la primera versión.
- [Llamado] Cola de trabajos **sobre PostgreSQL** (sin Redis), con patrón *outbox*.
- [Llamado] Gestor de dependencias `uv` con `pyproject.toml` y lockfile (hoy usás `pip` + `requirements.txt`; es una mejora de reproducibilidad, fácil de revertir).
- [Llamado] Organización del código por **dominio** (módulos), no por capas, porque el dominio es más grande que el de `A_Cuanto_Esta?`.
- [Llamado] El backend vive en `backend/` junto al frontend actual; el frontend se mueve a `frontend/` solo si se decide más adelante.
- [Llamado] **Alta de comercios manual en la primera versión.** Existe un rol de **operador de la plataforma** (Agustín) que crea, suspende y reactiva comercios mediante un comando o endpoints internos, sin pantalla. El dueño del comercio invita a sus usuarios. El **registro autoservicio** (alta pública con verificación de email) queda para después.
- [Llamado] Los emails (invitaciones, recuperación de contraseña) se envían con un **proveedor externo de email** a elegir al construir; la API solo conoce una interfaz `EmailSender`.
- [Llamado] Un comercio **sin configuración fiscal completa** puede vender y emitir un **ticket interno no fiscal**; en cuanto se configura ARCA, toda venta genera comprobante fiscal salvo que el administrador indique lo contrario de forma explícita y auditada.
- [Llamado] Una persona tiene **una sola sesión de caja abierta a la vez**.
- [Llamado] Zona horaria `America/Argentina/Buenos_Aires` para fechas de negocio; en base se guarda `timestamptz`.

## 4. Enfoques considerados

| | 1. TypeScript (Node) | **2. Python (FastAPI)** — elegido | 3. Supabase |
|---|---|---|---|
| ARCA | Biblioteca de Node sin confirmar | `pyafipws`, la más madura | A mano en funciones de servidor |
| Ventajas | Un solo lenguaje; validaciones compartidas | Mejor opción para ARCA; ya lo usaste | Arranque rápido; auth y aislamiento nativos |
| Costos | Riesgo concentrado en ARCA | Dos lenguajes; tipos duplicados | Menos control; lógica repartida |

**Por qué se eligió la 2:** el punto más riesgoso y más específico del producto es ARCA, y es donde Python tiene mejor respaldo. **Costos asumidos y mitigaciones:** (a) tipos duplicados → el frontend consume tipos y cliente **generados desde el OpenAPI** del backend, nunca escritos a mano; (b) `pyafipws` es sincrónico y viene de código antiguo → se aísla detrás de una interfaz `FiscalProvider` y se valida con una prueba en homologación (sección 13, etapa 5).

## 5. Arquitectura

```
Navegador (SPA React + TanStack Router)
        │  /api  (mismo dominio en producción; proxy de Vite en desarrollo)
        ▼
FastAPI (API)  ────────────►  PostgreSQL 16+  ◄────────  Worker (tareas en segundo plano)
        │                          ▲                          │
        │                          └──── outbox / cola ───────┤
        ▼                                                     ▼
 Mercado Pago (OAuth, pagos)                       ARCA (WSAA + WSFEv1)  ·  Mercado Pago (webhooks)
```

- **API:** FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic. Prefijo `/api/v1`. Documentación `/docs` solo fuera de producción (como en `A_Cuanto_Esta?`).
- **Worker:** proceso aparte con la misma base de código. Ejecuta: emisión/reintento de comprobantes ARCA, procesamiento de webhooks de Mercado Pago, generación de PDFs, renovación de tokens.
- **Cola:** tabla de trabajos en PostgreSQL consumida con `SELECT … FOR UPDATE SKIP LOCKED`, escrita **en la misma transacción** que el cambio de negocio (outbox). Se puede usar una biblioteca como Procrastinate; la elección concreta la valida quien construye.
- **Estructura de carpetas (propuesta):**

```
backend/
  app/
    core/            # config, db, seguridad, auth, tenancy (RLS), errores, logging
    modules/
      identity/      # usuarios, membresías, roles, sesiones
      catalog/       # productos, categorías
      inventory/     # movimientos de stock
      parties/       # clientes y proveedores
      purchasing/    # órdenes de compra y recepciones
      sales/         # ventas, ítems, cajas (sesiones y movimientos)
      payments/      # pagos, integración Mercado Pago
      fiscal/        # comprobantes, interfaz FiscalProvider, adaptador ARCA
      reports/
    main.py
  alembic/
  tests/
  pyproject.toml
```

Cada módulo tiene su `router`, `models`, `schemas` y `service`. Los módulos se hablan por funciones de servicio, no accediendo a tablas ajenas.

- **Despliegue:** contenedores Docker (api, worker, postgres, proxy), como en Babylon. El lugar donde se aloja queda abierto (sección 14).

## 6. Multi-comercio y roles

**Aislamiento.** Todas las tablas de negocio tienen `tenant_id`. En PostgreSQL se activa `ENABLE` y `FORCE ROW LEVEL SECURITY` con una política `tenant_id = current_setting('app.tenant_id')::uuid`. Por cada petición, la API abre una transacción y ejecuta `SELECT set_config('app.tenant_id', :id, true)` (alcance de transacción, para que funcione bien con pooling de conexiones). El usuario de base de datos de la aplicación **no es dueño de las tablas y no tiene `BYPASSRLS`**; las migraciones corren con otro usuario. Una petición sin comercio fijado no ve ninguna fila.

**Usuarios y pertenencia.** `users` (global: email, hash de contraseña) y `memberships` (usuario, comercio, rol, estado). Un usuario puede pertenecer a más de un comercio; al iniciar sesión elige comercio, y el comercio activo viaja en el token.

**Roles (RBAC definido en código, no editable en la primera versión):**

| Permiso | Cajero | Administrador | Dueño |
|---|---|---|---|
| Ver/buscar productos y clientes | ✔ | ✔ | ✔ |
| Crear venta, cobrar, emitir comprobante | ✔ | ✔ | ✔ |
| Abrir/cerrar **su** caja, ver sus movimientos | ✔ | ✔ | ✔ |
| Ver cajas de otros, anular ventas, notas de crédito | ✗ | ✔ | ✔ |
| ABM de productos, stock, proveedores, clientes | ✗ | ✔ | ✔ |
| Compras (órdenes y recepciones) y reportes | ✗ | ✔ | ✔ |
| Configuración fiscal, conexión Mercado Pago, usuarios | ✗ | ✗ | ✔ |

El permiso se verifica en el **backend** en cada endpoint; el frontend solo oculta lo que no corresponde.

**Operador de la plataforma** (fuera de los roles de comercio): crea, suspende y reactiva comercios y asigna su primer dueño. No pertenece a ningún comercio y **no lee datos de negocio** de ellos por defecto; si hiciera falta soporte con acceso a datos, debe quedar registrado en `audit_log`.

## 7. Modelo de datos (v1)

Entidades principales: `tenants`, `users`, `memberships`, `products`, `stock_movements`, `suppliers`, `customers`, `purchase_orders` (+ ítems y recepciones), `sales` (+ ítems), `cash_sessions` y `cash_movements`, `payments`, `invoices` (+ ítems), `fiscal_points_of_sale`, `integration_accounts` (Mercado Pago), `outbox_jobs`, `audit_log`.

Reglas que importan:

- **Dinero:** `NUMERIC` en base y `Decimal` en Python; nunca `float`. Precios unitarios y cantidades con más decimales que los totales; los totales se redondean a 2. Cada comprobante guarda neto, IVA por alícuota, percepciones y total.
- **Stock como libro de movimientos:** el stock actual se calcula desde `stock_movements` (entradas, salidas, ajustes) o se mantiene un saldo derivado actualizado en la misma transacción. Nunca se edita un número "a mano" sin dejar movimiento.
- **Clientes:** CUIT/CUIL/DNI y **condición frente al IVA** (obligatoria para facturar desde el 1/12/2026, ver sección 8), límite de crédito y cuenta corriente.
- **Ventas ≠ comprobantes:** una venta existe y queda registrada aunque su factura aún esté pendiente. El comprobante es una entidad aparte, con estado.
- **Auditoría:** `audit_log` registra quién cambió qué en datos sensibles (precios, anulaciones, configuración fiscal, roles).
- **Borrado lógico** en entidades con historia fiscal o de stock.

## 8. Facturación ARCA

**Servicios:** WSAA (autenticación, ticket de acceso con vigencia de aproximadamente 12 horas, que se cachea) y WSFEv1 (factura electrónica: consulta del último número autorizado y solicitud de CAE).

**Modelo de acceso (a confirmar en la prueba de la etapa 5):** un certificado digital de la **plataforma** firma la autenticación, cada comercio **delega** el servicio de facturación a la plataforma en ARCA, y el CUIT del comercio viaja en cada solicitud. Alternativa si la delegación no resulta viable: que cada comercio suba su propio certificado (se guardaría cifrado). Entornos de **pruebas (homologación)** y **producción** usan certificados distintos.

**Elección del tipo de comprobante:** se deriva de la condición frente al IVA **del comercio emisor** y de la del **cliente receptor** según las reglas vigentes de ARCA (por ejemplo, un monotributista emite Factura C; un responsable inscripto emite A o B según el receptor). El cliente "Consumidor Final" se usa cuando la venta no identifica a nadie. La regla vive en un solo lugar, con pruebas, y se valida contra la normativa en la etapa 5.

**Nuevo requisito:** desde el **1 de diciembre de 2026** la condición frente al IVA del receptor es obligatoria en toda factura electrónica. Debe validarse contra el manual vigente de WSFEv1.

**Flujo de un comprobante** (máquina de estados): `borrador → pendiente → autorizado (CAE) | rechazado`.
1. La venta se confirma y se crea el comprobante en `pendiente`, junto con un trabajo en el outbox, en la misma transacción.
2. El worker pide el último número autorizado y solicita el CAE, **serializando por (comercio, punto de venta, tipo)** (por ejemplo con un *advisory lock* de PostgreSQL) para no duplicar ni saltear números.
3. Si ARCA responde, se guarda número, CAE, vencimiento y se genera el PDF con QR. Si no responde, se **reintenta con espera creciente**; la venta nunca se pierde.
4. Si ARCA rechaza, se guarda el motivo y el comprobante queda `rechazado` para corrección manual.

**Interfaz `FiscalProvider`:** el resto del sistema solo conoce esta interfaz. La implementación inicial usa `pyafipws`; si resultara inadecuada, se puede reemplazar por otra (servicio propio o proveedor externo) sin tocar ventas ni caja.

**Riesgos conocidos:** `pyafipws` es sincrónico y de código antiguo (compatibilidad con la versión de Python a validar); la delegación por comercio; el aviso de ARCA ante caídas; la numeración ante reintentos.

**Estado real de `pyafipws` (verificado el 2026-12-02):** el paquete publicado en PyPI es de **2016** (versión 2.7.1874) y no sirve; la versión vigente se instala **desde GitHub** (`reingart/pyafipws`, rama `main`, licencia LGPL-3.0, sin archivar). Su último commit es de **mayo de 2025** y tiene 55 issues abiertas, es decir: funciona y es la implementación libre más completa, pero casi no tiene mantenimiento. No se encontró otra biblioteca Python mantenida para ARCA.

**Verificado sin credenciales (2026-12-02, commit `d595b07`):** instala desde GitHub y se importa en Python 3.13 y 3.14, pero **necesita `setuptools`** porque su dependencia `pysimplesoap` usa `distutils`, eliminado desde Python 3.12; se conecta a homologación y `FEDummy` responde OK en los tres servidores; y **ya soporta la condición IVA del receptor**: `CrearFactura` acepta `condicion_iva_receptor_id`, se envía como `CondicionIVAReceptorId` en `FECAESolicitar` y existe `ParamGetCondicionIvaReceptor`. (Una versión anterior de este documento afirmaba que probablemente faltaba: era un error de lectura del código, ya corregido.) Falta confirmar con una emisión real que ARCA acepte el campo.

**Onboarding fiscal de cada comercio (según la documentación oficial de ARCA sobre delegación de webservices):** (1) el comercio, desde su Administrador de Relaciones con clave fiscal nivel 3, delega el servicio *Facturación Electrónica* en el CUIT de la plataforma; (2) **el administrador de relaciones de la plataforma debe aceptar esa designación y autorizar uno de sus certificados para ese servicio y ese comercio, manualmente en el portal de ARCA**. Es un paso manual por cada comercio nuevo, que no escala sin ayuda y debe quedar en el proceso de alta (y evaluarse una alternativa: que cada comercio genere su propio certificado y lo suba a la plataforma, con el costo de custodiar sus claves).

**Plan de contingencia (si `pyafipws` no alcanza):** escribir un cliente propio mínimo de WSAA y WSFEv1 (cliente SOAP + firma CMS del ticket de acceso, del orden de unos cientos de líneas) detrás de la misma interfaz `FiscalProvider`, o delegar en un proveedor externo de facturación. Cualquiera de las dos salidas no cambia el resto del sistema.

## 9. Cobros con Mercado Pago

- **Conexión:** cada comercio autoriza a la plataforma con **OAuth**; se guardan `access_token` y `refresh_token` **cifrados**, y se renuevan antes de vencer.
- **Pagos:** se crean con el token del comercio. Sin comisión de la plataforma en la primera versión (el modelo la admite más adelante).
- **Confirmación:** por **webhook**, verificando la firma, respondiendo rápido y procesando en el worker de forma **idempotente** (el mismo aviso dos veces no duplica nada). También se consulta el estado del pago ante dudas.
- **Idempotencia al crear pagos:** se envía clave de idempotencia por operación.
- **Medios de pago locales** (efectivo, transferencia) se registran manualmente en la Caja.
- **A definir en su propio diseño:** si se usa la API de pagos o la **Orders API** (la documentación indica que el proceso está en evolución) y cómo se resuelven **QR y terminal Point** (no se pudo confirmar si admiten el mismo esquema).

## 10. Seguridad

- Contraseñas con **Argon2id**. Inicio de sesión con límite de intentos.
- **Token de acceso corto** (minutos) y **refresh token rotativo** en cookie `HttpOnly`, `Secure`, `SameSite`. Mismo dominio para SPA y API, con protección CSRF en las operaciones por cookie.
- Secretos y claves (certificado ARCA, claves de cifrado, secreto de webhooks) fuera del código y de la base; los tokens de comercios, cifrados en reposo.
- Validación estricta de toda entrada con Pydantic; consultas siempre parametrizadas.
- Registro estructurado de eventos sensibles; sin datos personales ni tokens en los logs.
- Copias de seguridad de PostgreSQL y prueba periódica de restauración.
- Datos personales (CUIT/DNI de clientes): tratarlos conforme a la normativa argentina de protección de datos personales; consultar con un profesional para el alcance legal.

## 11. Integración con el frontend

- El backend publica OpenAPI; el frontend genera **tipos y cliente TypeScript** de ahí en cada cambio (por ejemplo `openapi-typescript`), y consume los datos con **TanStack Query** (compatible con TanStack Router ya usado).
- Las constantes de las pantallas se reemplazan módulo por módulo (primero Productos, Proveedores y Clientes; luego Caja; etc.) sin rehacer el diseño visual.
- Rutas protegidas por rol: el router redirige al login si no hay sesión y oculta del menú lo que el rol no puede usar (Cajero solo ve Caja).
- En desarrollo, el proxy de Vite reenvía `/api` al backend para evitar CORS.

## 12. Pruebas y calidad

- **pytest contra PostgreSQL real** (contenedor), no SQLite: la separación entre comercios depende de RLS.
- **Pruebas de aislamiento** obligatorias: para cada tabla de negocio, un comercio no puede leer, escribir ni borrar filas de otro, aun con un error de código en una consulta.
- Pruebas de permisos por rol en cada endpoint.
- Pruebas de **idempotencia** (webhooks y reintentos) y de **numeración fiscal** (concurrencia).
- Integración con ARCA y Mercado Pago contra sus **entornos de prueba**, marcadas aparte para no correr siempre.
- Revisión de tipos (`mypy` o `pyright`) y `ruff` en integración continua; migraciones Alembic revisadas a mano.

## 13. Entrega por etapas

Cada etapa produce algo usable y tiene su propio plan detallado, que se escribe cuando se llega a ella. El orden refleja la decisión del 2026-12-05: **ARCA y Mercado Pago al final de todo**.

| Etapa | Contenido | Resultado visible |
|---|---|---|
| **0. Fundaciones** | Estructura del backend, Docker Compose (api, worker, postgres), configuración, Alembic, autenticación, comercios, **RLS con sus pruebas**, integración continua, tipos generados, login y menú por rol en el frontend | Login real; comercios aislados; cada rol ve solo lo suyo |
| **1. Catálogo y terceros** | Productos, stock (movimientos), proveedores, clientes con condición IVA | Pantallas Productos, Proveedores, Clientes con datos reales |
| **2. Ventas y Caja** | Sesiones de caja, ventas, pagos en efectivo/transferencia, ticket interno no fiscal, rol Cajero | Pantalla Caja operativa |
| **3. Compras, reportes, calculadora y configuración** | Órdenes de compra y recepción, reportes, calculadora de precios con IVA y percepciones, ajustes | Resto de las pantallas con datos reales |
| **4. Endurecimiento** | Copias de seguridad, monitoreo, límites, auditoría, revisión de seguridad | Sistema completo y seguro, listo para usarse sin facturación electrónica ni cobros online |
| **5. ARCA** | **Prueba en homologación primero**: emitir una Factura C con `pyafipws` instalado desde GitHub; confirmar delegación, ticket, numeración, compatibilidad con la versión de Python y si admite la **condición IVA del receptor**; criterio de salida: o funciona (con o sin parche) o se activa el plan de contingencia de la sección 8. Después, diseño propio y facturación: comprobantes sobre ventas, PDF con QR, reintentos, notas de crédito | Facturar en el momento |
| **6. Mercado Pago** | OAuth por comercio, pagos, webhooks (con su propio diseño) y una revisión de seguridad focalizada en secretos y webhooks | Cobrar con Mercado Pago |

Mientras las etapas 5 y 6 no existan: las tablas fiscales y de integraciones **no se crean**; el modelo de clientes ya guarda la condición frente al IVA (etapa 1) y las ventas ya se separan de sus comprobantes (etapa 2), para que agregar la facturación después no obligue a reescribir nada.

ARCA (etapa 5) y Mercado Pago (etapa 6) recibirán un diseño propio, más detallado, antes de construirse.

## 14. Preguntas abiertas y pendientes

**Resuelto por Agustín:** tiene CUIT con clave fiscal, por lo que la prueba de ARCA (primer paso de la etapa 5) puede hacerse cuando llegue su turno. El nivel de clave fiscal que exige ARCA para gestionar certificados y delegaciones se confirma al empezar esa prueba.

**Resuelto por Agustín:** ya tiene cuenta en Mercado Pago Developers. Antes de la etapa 6 solo falta crear la *aplicación* dentro de esa cuenta (necesaria para la conexión OAuth de los comercios).

**Estado:** diseño **aprobado por Agustín** el 2026-12-02.

**Para quien construye (decide con criterio propio):**
- Dónde se aloja (servidor propio o proveedor tipo Render) y presupuesto mensual: no cambia el diseño, solo el despliegue y las copias de seguridad.
- Cómo se cobra a los comercios por el sistema: fuera de esta etapa; el comercio solo tiene estado activo/suspendido.
- Versión de Python (a fijar después de la prueba de `pyafipws`; la máquina tiene 3.14, el contenedor puede usar otra).
- Biblioteca de cola de trabajos sobre PostgreSQL; biblioteca de PDF; biblioteca de cifrado de tokens.
- Detalle del esquema de tablas, índices y nombres.
- Herramienta de generación de tipos TypeScript desde OpenAPI.

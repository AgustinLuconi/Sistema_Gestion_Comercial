# Tikea

**Tikea** es un sistema integral de gestión comercial para Argentina. Hoy es un frontend React con nueve pantallas que funcionan con datos de ejemplo. El objetivo es convertirlo en un producto **multi-comercio** con facturación electrónica de ARCA (ex AFIP) y cobros con Mercado Pago.

> **Estado:** las etapas 0 y 1 están hechas. El backend es multi-comercio con aislamiento por Row-Level Security, usuarios, roles, login, CLI del operador, y catálogo y terceros (productos, categorías, stock como libro de movimientos, proveedores y clientes; ver [arquitectura del backend](docs/arquitectura-backend.md)). El frontend tiene login con pantallas protegidas por permisos y las pantallas de Productos, Proveedores y Clientes conectadas a la API. El resto de las pantallas todavía usa datos de ejemplo hasta su etapa. Para trabajar en el proyecto, ver la [guía de desarrollo](docs/dev-setup.md).

## Pantallas

| Ruta | Pantalla |
| --- | --- |
| `/dashboard` | Dashboard |
| `/productos` | Productos |
| `/ordenes-de-compra` | Órdenes de compra |
| `/proveedores` | Proveedores |
| `/clientes` | Clientes |
| `/caja` | Caja |
| `/calculadora` | Calculadora |
| `/reportes` | Reportes |
| `/configuracion` | Configuración |

La interfaz incluye tema claro/oscuro y barra lateral de navegación.

## Stack

- **React 19** + **TypeScript**
- **Vite 8** como bundler
- **TanStack Router** (rutas por archivo en `src/routes/`)
- **Tailwind CSS 4** + componentes **shadcn/ui** (Radix UI) en `src/components/ui/`
- **Recharts** para gráficos, **React Hook Form** para formularios
- **pnpm** como gestor de paquetes

## Puesta en marcha

Requisitos: Node.js y [pnpm](https://pnpm.io/). Para levantar también el backend (base, API, worker) seguí la [guía de desarrollo](docs/dev-setup.md); el login necesita la API en el puerto 8100.

```bash
pnpm install
pnpm dev
```

Scripts disponibles:

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo con recarga en caliente |
| `pnpm build` | Build de producción en `dist/` |
| `pnpm preview` | Sirve el build localmente |
| `pnpm typecheck` | Verifica tipos con `tsc --noEmit` |
| `pnpm lint` | Ejecuta ESLint |

> CI exige `tsc` sin errores y eslint limpio en los archivos que hoy lo están (algunos de la etapa 0 todavía no; ver [deuda técnica](docs/deuda-tecnica.md)).

Para publicarla en un servidor propio, ver [despliegue](docs/despliegue.md); gratis con Neon, Render y Vercel, ver [despliegue gratis](docs/despliegue-gratis.md).

## Estructura

```
src/
├── routes/        # Rutas (TanStack Router, una por pantalla)
├── screens/       # Pantallas de la aplicación
├── components/    # Componentes propios y shadcn/ui (ui/)
├── hooks/         # Hooks (tema, toast, mobile)
└── lib/           # Utilidades
docs/              # Diseño y planes de implementación
spikes/arca/       # Prueba descartable de facturación con ARCA
```

## Documentación

- [Diseño del backend multi-comercio](docs/superpowers/specs/2026-12-02-backend-multicomercio-design.md): metas, decisiones y alcance. Prevé PostgreSQL, FastAPI, aislamiento por comercio, roles (administrador y cajero), facturación ARCA (A, B y C) y cobros con Mercado Pago.
- [Arquitectura del backend](docs/arquitectura-backend.md): cómo se organiza un módulo (repository, service, router), unidad de trabajo, errores, paginación y permisos.
- [Plan de la etapa 0: fundaciones](docs/superpowers/plans/2026-12-02-etapa-0-fundaciones.md): backend con aislamiento por Row-Level Security, usuarios, roles y login (revisado el 2026-12-05 tras el rediseño del frontend).
- [Deuda técnica](docs/deuda-tecnica.md): lo resuelto de la etapa 0 y lo pendiente por etapa y área, con el motivo de cada punto.
- [Prueba de ARCA](spikes/arca/README.md): script descartable para comprobar la emisión de facturas en el entorno de homologación con `pyafipws`. Las facturas de prueba no tienen valor fiscal. Queda para la etapa 5.

## Hoja de ruta

0. **Fundaciones** (hecho): backend multi-comercio (FastAPI, PostgreSQL con RLS), usuarios, roles, login, CLI del operador, CI, y frontend con login y pantallas protegidas por permisos. Ver [guía de desarrollo](docs/dev-setup.md).
1. **Catálogo y terceros** (hecho): productos con categorías, precio y stock, proveedores y clientes con condición IVA y documento, conectados al backend. Ver [arquitectura del backend](docs/arquitectura-backend.md) y [deuda técnica](docs/deuda-tecnica.md).
2. **Ventas y Caja** (con ticket interno no fiscal).
3. **Compras, reportes, calculadora y configuración.**
4. **Endurecimiento:** copias de seguridad, monitoreo, auditoría.
5. **Facturación electrónica con ARCA**, empezando por la prueba en homologación.
6. **Cobros con Mercado Pago.**

ARCA y Mercado Pago van al final de todo (decisión del 2026-12-05).

## Seguridad

Los archivos `.env*`, claves privadas y certificados no se versionan. Para la prueba de ARCA usá `spikes/arca/.env.example` como plantilla.

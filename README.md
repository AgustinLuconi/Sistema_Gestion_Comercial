# Sistema de Gestión Comercial

Sistema integral de gestión comercial para Argentina. Hoy es un frontend React con nueve pantallas que funcionan con datos de ejemplo. El objetivo es convertirlo en un producto **multi-comercio** con facturación electrónica de ARCA (ex AFIP) y cobros con Mercado Pago.

> **Estado:** frontend funcional con datos de ejemplo. El backend está en etapa de diseño y planificación (ver [Documentación](#documentación)).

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

Requisitos: Node.js y [pnpm](https://pnpm.io/).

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

> `typecheck` y `lint` arrastran errores previos en `src/screens/`; todavía no son un requisito de CI.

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
- [Plan de la etapa 0: fundaciones](docs/superpowers/plans/2026-12-02-etapa-0-fundaciones.md): backend con aislamiento por Row-Level Security, usuarios, roles y login.
- [Prueba de ARCA](spikes/arca/README.md): script descartable para comprobar la emisión de facturas en el entorno de homologación con `pyafipws`. Las facturas de prueba no tienen valor fiscal.

## Hoja de ruta

1. **Frontend** con datos de ejemplo (actual).
2. **Etapa 0:** fundaciones del backend (multi-comercio, usuarios, roles, login).
3. **Etapa 0b:** prueba de ARCA en homologación.
4. Catálogo, stock, compras, ventas y caja conectados al backend.
5. Facturación ARCA y cobros con Mercado Pago.

## Seguridad

Los archivos `.env*`, claves privadas y certificados no se versionan. Para la prueba de ARCA usá `spikes/arca/.env.example` como plantilla.

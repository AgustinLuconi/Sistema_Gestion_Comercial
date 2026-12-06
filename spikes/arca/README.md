# Prueba de ARCA (primer paso de la etapa 5) — código descartable

> Se pospuso: ARCA y Mercado Pago se construyen al final de todo (decisión del 2026-12-05). Este spike queda listo para cuando llegue su turno.

Objetivo: comprobar con el entorno de **homologación** (pruebas) de ARCA que `pyafipws` puede autenticarse y emitir una factura, antes de construir nada que dependa de esa biblioteca. Las facturas de prueba no tienen valor fiscal.

Ya verificado sin credenciales (2026-12-02): `pyafipws` (commit `d595b07` de `reingart/pyafipws`) instala y se importa en Python 3.13 y 3.14 (requiere `setuptools`), se conecta a homologación y `FEDummy` responde OK en los tres servidores. Su código ya soporta `CondicionIVAReceptorId`.

## Pasos que hace la persona dueña del CUIT (una sola vez)

1. **Completar `.env`:** `cp .env.example .env` y escribir `ARCA_CUIT` (11 dígitos, sin guiones, el CUIT de la **persona física**).
2. **Adherirse al WSASS** (servicio de ARCA para certificados de pruebas). Con clave fiscal de **persona física** (nivel 2 o superior; **no** sirve la de una empresa):
   1. Entrar a arca.gob.ar con clave fiscal → *Mis Servicios* → **Administrador de Relaciones de Clave Fiscal**.
   2. **Adherir servicio** → **Servicios interactivos** → buscar **WSASS** → *Continuar*.
   3. Cerrar sesión y volver a entrar: **WSASS** aparece en *Mis Servicios*.
3. **Generar clave y pedido de certificado:** `./make_csr.sh`. Imprime el CSR (texto entre `-----BEGIN CERTIFICATE REQUEST-----` y `-----END …`). La clave privada queda en `certs/homologacion.key` y **no se comparte**.
4. **Crear el certificado:** en WSASS → **Nuevo Certificado** → un alias nuevo (por ejemplo `sistemacomercial`) → pegar el CSR → *Crear DN y Obtener Certificado*. Copiar el certificado que devuelve (`-----BEGIN CERTIFICATE-----…`) y guardarlo como `certs/homologacion.crt`.
5. **Autorizar el certificado al servicio de facturación:** WSASS → **Crear autorización a servicio** → elegir el alias → *CUIT representado* = el mismo CUIT → servicio **wsfe** (Facturación Electrónica) → *Crear Autorización de Acceso*.

## Ejecución

```bash
.venv/bin/python emit_factura.py --dry-run   # autentica y consulta, NO emite
.venv/bin/python emit_factura.py             # emite una factura de prueba
```

Si el comprobante tipo 11 (Factura C) fuera rechazado por la condición del emisor, probar `ARCA_CBTE_TIPO=6` (Factura B).

## Qué falta probar después (con los mismos scripts)

- Numeración: dos emisiones seguidas dan N y N+1; emisiones en paralelo no duplican (se prueba con bloqueo por punto de venta y tipo).
- Delegación: autorizar el mismo certificado para otro CUIT representado (WSASS → *Crear autorización*) y emitir con `ARCA_REPRESENTED_CUIT`.
- Condición IVA del receptor: variar `ARCA_RECEPTOR_COND_IVA` con los valores que lista el paso 4 de la salida.

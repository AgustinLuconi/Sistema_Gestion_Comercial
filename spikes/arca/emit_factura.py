"""PRUEBA DESCARTABLE (spike de la etapa 0b). No es código de producto.

Uso:
    .venv/bin/python emit_factura.py --dry-run   # autentica y consulta; NO emite
    .venv/bin/python emit_factura.py             # emite una factura de prueba en HOMOLOGACIÓN

Qué responde: ¿funciona WSAA + WSFEv1 con pyafipws?, ¿acepta la condición IVA del receptor?,
¿cómo se numera? Todo contra el entorno de pruebas de ARCA: las facturas no tienen valor fiscal.
"""

from __future__ import annotations

import sys
from datetime import date

from common import authenticate, connect_wsfe, load_config, mask

TOTAL = 1000.00


def main(dry_run: bool) -> int:
    cfg = load_config()
    print(f"Emisor representado: {mask(cfg.represented_cuit)} | certificado de: {mask(cfg.cuit)}")
    print(f"Punto de venta {cfg.pto_vta} | tipo de comprobante {cfg.cbte_tipo} | condición IVA receptor {cfg.receptor_cond_iva}")

    wsaa = authenticate(cfg)
    print("1) WSAA OK: ticket de acceso obtenido")

    ws = connect_wsfe(cfg, wsaa)
    ws.Dummy()
    print(f"2) WSFEv1 conectado | estado: app={ws.AppServerStatus} db={ws.DbServerStatus} auth={ws.AuthServerStatus}")

    print("3) Puntos de venta habilitados para este CUIT:")
    for line in ws.ParamGetPtosVenta():
        print("   ", line)
    clase = {1: "A", 6: "B", 11: "C"}.get(cfg.cbte_tipo, "C")
    print(f"4) Condiciones de IVA del receptor válidas para comprobantes clase {clase}:")
    for line in ws.ParamGetCondicionIvaReceptor(clase):
        print("   ", line)

    ultimo = ws.CompUltimoAutorizado(cfg.cbte_tipo, cfg.pto_vta)
    print(f"5) Último comprobante autorizado (tipo {cfg.cbte_tipo}, PV {cfg.pto_vta}): {ultimo}")
    if ws.Excepcion:
        print("   ERROR:", ws.Excepcion)
        return 1
    numero = int(ultimo) + 1

    if dry_run:
        print("\n--dry-run: no se emitió nada. El próximo número sería", numero)
        return 0

    hoy = date.today().strftime("%Y%m%d")
    if cfg.cbte_tipo == 6:  # Factura B: el IVA va discriminado
        neto, iva = round(TOTAL / 1.21, 2), round(TOTAL - TOTAL / 1.21, 2)
    else:  # Factura C: sin IVA discriminado
        neto, iva = TOTAL, 0.0

    ws.CrearFactura(
        concepto=1, tipo_doc=99, nro_doc=0,  # consumidor final sin identificar
        tipo_cbte=cfg.cbte_tipo, punto_vta=cfg.pto_vta, cbt_desde=numero, cbt_hasta=numero,
        imp_total=TOTAL, imp_tot_conc=0.0, imp_neto=neto, imp_iva=iva, imp_trib=0.0, imp_op_ex=0.0,
        fecha_cbte=hoy, fecha_venc_pago=None, fecha_serv_desde=None, fecha_serv_hasta=None,
        moneda_id="PES", moneda_ctz=1.0,
        condicion_iva_receptor_id=cfg.receptor_cond_iva,
    )
    if cfg.cbte_tipo == 6:
        ws.AgregarIva(5, neto, iva)  # id 5 = alícuota 21 %

    ws.CAESolicitar()
    print("\n6) Resultado de FECAESolicitar:")
    print("   Resultado:", ws.Resultado, "(A = aprobado, R = rechazado)")
    print("   CAE:", ws.CAE or "-", "| vencimiento:", ws.Vencimiento or "-", "| número:", getattr(ws, "CbtDesde", "-"))
    print("   Observaciones:", getattr(ws, "Obs", "") or "ninguna")
    print("   Errores:", getattr(ws, "ErrMsg", "") or ws.Excepcion or "ninguno")

    if ws.Resultado != "A":
        return 1
    ws.CompConsultar(cfg.cbte_tipo, cfg.pto_vta, numero)
    print("7) Verificación por consulta: CAE guardado en ARCA =", ws.CAE, "| resultado:", ws.Resultado)
    return 0


if __name__ == "__main__":
    sys.exit(main(dry_run="--dry-run" in sys.argv))

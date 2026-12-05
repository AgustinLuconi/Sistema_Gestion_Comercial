"""PRUEBA DESCARTABLE (spike de la etapa 0b). No es código de producto.

Utilidades compartidas: lectura de .env, autenticación WSAA y cliente WSFEv1 contra HOMOLOGACIÓN.
"""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path

from pyafipws.wsaa import WSAA
from pyafipws.wsaa import WSDL as WSAA_WSDL
from pyafipws.wsfev1 import WSDL as WSFE_WSDL
from pyafipws.wsfev1 import WSFEv1

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"


def mask(cuit: str) -> str:
    """Enmascara el CUIT para no dejarlo completo en la salida."""
    return f"{cuit[:2]}*******{cuit[-2:]}" if len(cuit) == 11 else "???"


def load_env(path: Path | None = None) -> dict[str, str]:
    """Lee `.env` (KEY=VALUE) sin dependencias externas; las variables del entorno tienen prioridad."""
    values: dict[str, str] = {}
    env_file = path or HERE / ".env"
    if env_file.exists():
        for raw in env_file.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if line and not line.startswith("#") and "=" in line:
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip().strip('"').strip("'")
    values.update({k: v for k, v in os.environ.items() if k.startswith("ARCA_")})
    return values


@dataclass(frozen=True)
class Config:
    cuit: str  # dueño del certificado (persona física que lo generó en WSASS)
    represented_cuit: str  # CUIT en cuyo nombre se factura (por defecto, el mismo)
    cert: Path
    key: Path
    pto_vta: int
    cbte_tipo: int
    receptor_cond_iva: int


def load_config() -> Config:
    env = load_env()
    cuit = env.get("ARCA_CUIT", "")
    if not (cuit.isdigit() and len(cuit) == 11):
        sys.exit("Falta ARCA_CUIT en .env (11 dígitos, sin guiones).")
    cert = HERE / env.get("ARCA_CERT", "certs/homologacion.crt")
    key = HERE / env.get("ARCA_KEY", "certs/homologacion.key")
    for path, what in ((cert, "el certificado (.crt) que entrega WSASS"), (key, "la clave privada (.key) que genera make_csr.sh")):
        if not path.exists():
            sys.exit(f"No encuentro {what}: {path.relative_to(HERE)}")
    return Config(
        cuit=cuit,
        represented_cuit=env.get("ARCA_REPRESENTED_CUIT", cuit),
        cert=cert,
        key=key,
        pto_vta=int(env.get("ARCA_PTO_VTA", "1")),
        cbte_tipo=int(env.get("ARCA_CBTE_TIPO", "11")),
        receptor_cond_iva=int(env.get("ARCA_RECEPTOR_COND_IVA", "5")),
    )


def authenticate(cfg: Config, service: str = "wsfe") -> WSAA:
    """Pide el ticket de acceso (token y firma) al WSAA de homologación; usa caché hasta que venza."""
    CACHE.mkdir(exist_ok=True)
    wsaa = WSAA()
    wsaa.LanzarExcepciones = False
    ta = wsaa.Autenticar(service, str(cfg.cert), str(cfg.key), wsdl=WSAA_WSDL, cache=str(CACHE) + "/")
    if not ta:
        sys.exit(f"WSAA falló: {wsaa.Excepcion or '(sin detalle)'}")
    return wsaa


def connect_wsfe(cfg: Config, wsaa: WSAA) -> WSFEv1:
    ws = WSFEv1()
    ws.LanzarExcepciones = False
    ws.Cuit = cfg.represented_cuit  # CUIT en cuyo nombre se opera
    ws.Token = wsaa.Token
    ws.Sign = wsaa.Sign
    if not ws.Conectar(wsdl=WSFE_WSDL, cache=None):
        sys.exit(f"No se pudo conectar a WSFEv1: {ws.Excepcion}")
    return ws

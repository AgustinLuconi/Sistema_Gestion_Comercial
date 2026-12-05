#!/usr/bin/env bash
# PRUEBA DESCARTABLE (spike de la etapa 0b). Genera la clave privada y el CSR para el WSASS de ARCA.
# Lee ARCA_CUIT (y opcionalmente ARCA_ORG / ARCA_SYSTEM) de .env. NUNCA imprime la clave privada.
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { echo "Falta .env (copiá .env.example y completá ARCA_CUIT)"; exit 1; }
get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true; }
CUIT="$(get ARCA_CUIT)"; ORG="$(get ARCA_ORG)"; SYSTEM="$(get ARCA_SYSTEM)"
ORG="${ORG:-SistemaComercial}"; SYSTEM="${SYSTEM:-SistemaComercial}"
[[ "$CUIT" =~ ^[0-9]{11}$ ]] || { echo "ARCA_CUIT debe tener 11 dígitos, sin guiones"; exit 1; }

mkdir -p certs
if [ -f certs/homologacion.key ] && [ "${FORCE:-0}" != "1" ]; then
  echo "Ya existe certs/homologacion.key. No la piso (usá FORCE=1 solo si querés empezar de cero)."
  echo "Mostrando el CSR existente:"; cat certs/homologacion.csr; exit 0
fi

openssl genrsa -out certs/homologacion.key 2048 2>/dev/null
chmod 600 certs/homologacion.key
openssl req -new -key certs/homologacion.key \
  -subj "/C=AR/O=${ORG}/CN=${SYSTEM}/serialNumber=CUIT ${CUIT}" \
  -out certs/homologacion.csr

echo "Clave privada creada (queda en certs/homologacion.key, no la compartas ni la subas a git)."
echo "Copiá TODO el texto siguiente (incluidas las líneas BEGIN y END) y pegalo en el WSASS:"
echo
cat certs/homologacion.csr

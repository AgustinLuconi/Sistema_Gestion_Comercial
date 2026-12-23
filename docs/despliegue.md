# Despliegue

Tikea corre en un solo servidor con Docker: la base (PostgreSQL), las migraciones, la API, el
worker y la web. La web la sirve Caddy, que además pasa `/api` a la API y saca el certificado
HTTPS solo.

GitHub prueba este mismo armado en cada PR (workflow **Despliegue**): levanta todo, crea un
comercio con la CLI y entra por Caddy.

## Lo que hace falta

- Un servidor con Docker y Docker Compose (1 GB de RAM alcanza para empezar; 2 GB da margen
  para compilar las imágenes).
- Un dominio o subdominio apuntando a la IP del servidor (registro A), y los puertos 80 y 443
  abiertos.

## Primera vez

```sh
git clone https://github.com/AgustinLuconi/Tikea.git && cd Tikea
cp .env.prod.example .env.prod
# completar .env.prod: DOMAIN y cada secreto con `openssl rand -hex 32`
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm cli \
  create-tenant --name "Mi comercio" --slug mi-comercio --owner-email yo@ejemplo.com
```

La CLI pide la contraseña del dueño. Después se entra en `https://DOMAIN` con ese correo.

## Actualizar

```sh
git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

`migrate` corre las migraciones antes de que arranquen la API y el worker.

## Copias de seguridad

La base vive en el volumen `tikea_pgdata`. Una copia diaria con `pg_dump`:

```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T db \
  pg_dump -U postgres -Fc sistema_comercial > tikea-$(date +%F).dump
```

Conviene guardarla fuera del servidor.

## Qué queda cerrado

- La base no publica su puerto: solo la ven los servicios de compose.
- La API y el worker solo tienen el usuario `sc_app` (sin saltarse la seguridad por comercio).
  El dueño de las tablas lo usa solo `migrate`, y el rol administrador solo la CLI.
- Con `ENVIRONMENT=production` la API no arranca si `COOKIE_SECURE` es falso o si `JWT_SECRET`
  es uno de los valores de ejemplo del repo.
- Caddy agrega HSTS y cabeceras de seguridad, y sirve todo por HTTPS.

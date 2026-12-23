# Publicar Tikea gratis (Neon + Render + Vercel)

Armado sin costo para empezar a usar Tikea:

| Parte | Dónde | Qué tener en cuenta (planes gratis, diciembre 2026) |
| --- | --- | --- |
| Base de datos | [Neon](https://neon.com) | No vence. 1 GB por proyecto y 100 horas de cómputo por mes. Se apaga tras 5 minutos sin uso y vuelve sola al siguiente pedido. |
| API | [Render](https://render.com) | Se duerme tras 15 minutos sin pedidos y tarda cerca de un minuto en despertar. 750 horas por mes. Sin disco propio. |
| Web | [Vercel](https://vercel.com) | Sus términos limitan el plan Hobby a uso personal o no comercial. Si Tikea se empieza a cobrar, hay que pasar la web a otro lugar (ver al final). |
| Copias | GitHub Actions | Una copia diaria cifrada, guardada 30 días en Actions. |

Si el primer pedido del día tarda, es Render despertando: después anda normal.

GitHub prueba este armado en cada PR (workflow **Armado gratis**) con un Postgres que imita a Neon:
los scripts de roles, todos los tests, la CLI y la copia.

## 1. Base en Neon

1. Crear una cuenta y un proyecto, con región **AWS US East (N. Virginia)** (queda cerca de la API).
2. Generar dos contraseñas: `openssl rand -hex 32` (una para `sc_owner`, otra para `sc_app`).
3. En **SQL Editor**, sobre la base `neondb`, pegar `docker/neon/01-roles.sql`, reemplazar
   `__SC_OWNER_PASSWORD__` y `__SC_APP_PASSWORD__` por esas contraseñas, y ejecutarlo una vez.
4. En **Connect**, copiar la URL de conexión **directa** (sin `-pooler` en el host). Vas a
   necesitar tres variantes de la misma URL, cambiando usuario y contraseña:
   - `sc_owner`: para las migraciones.
   - `sc_app`: para la API.
   - `neondb_owner` (la que da Neon): para la CLI y las copias.

   Se pueden pegar como las da Neon (`postgresql://…?sslmode=require`); Tikea les agrega el driver.

## 2. Secretos en GitHub

En el repo: **Settings → Secrets and variables → Actions → New repository secret**.

| Secreto | Valor |
| --- | --- |
| `NEON_OWNER_URL` | URL de Neon con `sc_owner` |
| `NEON_ADMIN_URL` | URL de Neon con `neondb_owner` |
| `BACKUP_PASSPHRASE` | Una frase larga para cifrar las copias (`openssl rand -hex 32`). Guardala aparte: sin ella las copias no se pueden abrir. |

Después, en **Actions → Migraciones → Run workflow**, correr las migraciones por primera vez.
De ahí en más corren solas cada vez que cambian en `main`.

## 3. API en Render

1. **New → Blueprint** y elegir este repo: Render lee `render.yaml` y crea el servicio `tikea-api`.
2. Cuando pida `DATABASE_URL`, pegar la URL de Neon con `sc_app`. El `JWT_SECRET` lo genera Render.
3. Esperar el primer deploy y abrir `https://tikea-api.onrender.com/health`: tiene que responder
   `{"status":"ok"}`.

Si Render da otra dirección (porque el nombre `tikea-api` ya está tomado), cambiarla en
`vercel.json` y en `public/_redirects`.

## 4. Web en Vercel

1. **Add New → Project** e importar este repo. Vercel detecta Vite solo (build `pnpm build`,
   carpeta `dist`).
2. Deploy. `vercel.json` pasa `/api/...` a Render, así la web y la API quedan en la misma
   dirección y la sesión funciona sin configurar CORS.

## 5. Primer comercio

La CLI corre desde tu compu (necesita [uv](https://docs.astral.sh/uv/)):

```sh
cd backend
ENVIRONMENT=production COOKIE_SECURE=true JWT_SECRET="$(openssl rand -hex 32)" \
DATABASE_URL="<URL con sc_app>" DATABASE_ADMIN_URL="<URL con neondb_owner>" \
uv run python -m app.cli create-tenant --name "Mi comercio" --slug mi-comercio --owner-email yo@ejemplo.com
```

Pide la contraseña del dueño. Después se entra en la dirección de Vercel con ese correo.

## Copias de seguridad

El workflow **Copia de seguridad** corre todos los días a las 6 (hora argentina) y se puede
correr a mano. Cada copia queda en la ejecución del workflow, como `tikea-copia-….gpg`.

Para restaurar una copia:

```sh
gpg --decrypt tikea-AAAA-MM-DD.dump.gpg > tikea.dump
pg_restore --no-owner --no-privileges -d "<URL de neondb_owner>" tikea.dump
```

Neon además deja volver la base a cualquier momento de las últimas 6 horas desde su panel.

## Si Tikea se empieza a cobrar

La web es solo la carpeta `dist` más una regla que pasa `/api` a Render. Cualquier alojamiento
estático que permita esa regla sirve: `public/_redirects` ya la trae en el formato de Netlify.
También se puede pasar todo a un servidor propio con `docker-compose.prod.yml` (ver
[despliegue](despliegue.md)).

## Lo que no entra en el plan gratis

- El worker de tareas en segundo plano: hoy Tikea no encola tareas, así que no hace falta.
- La API dormida: el primer pedido después de 15 minutos tarda cerca de un minuto.

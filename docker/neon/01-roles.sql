-- Tikea en Neon, paso 1 de 2. Correr UNA vez en el SQL Editor de Neon, conectado como el dueño
-- del proyecto (neondb_owner), sobre la base donde va a vivir Tikea (por defecto, neondb).
-- Antes, reemplazar las dos contraseñas (generarlas con `openssl rand -hex 32`).
--
-- Roles:
--   sc_owner  dueño de las tablas: lo usan solo las migraciones (GitHub Actions).
--   sc_app    lo usa la API: sin BYPASSRLS, así la seguridad por comercio (RLS) siempre aplica.
--   sc_admin  sin login: agrupa los permisos de administración. Se lo damos a neondb_owner, que en
--             Neon ya puede saltarse RLS; con esa URL corren la CLI del operador y las copias.

CREATE ROLE sc_owner LOGIN PASSWORD '__SC_OWNER_PASSWORD__';
CREATE ROLE sc_app LOGIN NOBYPASSRLS PASSWORD '__SC_APP_PASSWORD__';
CREATE ROLE sc_admin NOLOGIN;
GRANT sc_admin TO CURRENT_USER;

-- sc_owner crea las tablas en public; sc_app y sc_admin necesitan poder entrar al esquema.
GRANT USAGE, CREATE ON SCHEMA public TO sc_owner;
GRANT USAGE ON SCHEMA public TO sc_app, sc_admin;

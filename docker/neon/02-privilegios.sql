-- Tikea en Neon, paso 2 de 2: privilegios por defecto de lo que cree sc_owner (los mismos que
-- docker/db/init/01-roles.sql). Corre como sc_owner antes de cada migración (workflow
-- Migraciones); se puede repetir sin problema.
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT ALL ON TABLES TO sc_admin;

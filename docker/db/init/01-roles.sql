-- Roles y bases de desarrollo. Solo se ejecuta al crear el volumen por primera vez.
CREATE ROLE sc_owner LOGIN PASSWORD 'sc_owner_dev';
CREATE ROLE sc_app LOGIN NOBYPASSRLS PASSWORD 'sc_app_dev';
CREATE ROLE sc_admin LOGIN BYPASSRLS PASSWORD 'sc_admin_dev';

CREATE DATABASE sistema_comercial OWNER sc_owner;
CREATE DATABASE sistema_comercial_test OWNER sc_owner;

\connect sistema_comercial
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT ALL ON TABLES TO sc_admin;

\connect sistema_comercial_test
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT ALL ON TABLES TO sc_admin;

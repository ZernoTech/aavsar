# Phase 2 — Business membership

A tenant is one business. It can operate multiple venues. One person has one
global account and can hold one role per business.

    app_users 1 --- * tenant_memberships * --- 1 tenants
                            |
                            *
                            1
                          roles 1 --- * role_permissions * --- 1 permissions

For example, someone can own Rose Hall and work as staff at Lake Hall.
Selecting Lake Hall must never carry over the Rose Hall owner permissions.

| Role | Read tenant | Manage venues | Manage members |
| --- | --- | --- | --- |
| OWNER | Yes | Yes | Yes |
| MANAGER | Yes | Yes | No |
| STAFF | Yes | No | No |

These are initial permission mappings. V2 grants no business writes.
Platform administration is separate from business ownership.

## Inspect in pgAdmin

1. Open aavsar_db, Schemas, public. Refresh Tables.
2. Check the latest successful migration in Query Tool.

~~~sql
SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank;
SELECT role_code, permission_code FROM role_permissions ORDER BY 1, 2;
~~~

## Runtime integration still required

1. Use separate migration and runtime credentials. The runtime login must be a
   non-owner without superuser or BYPASSRLS privileges. Grant only required reads.
2. Authenticate the person. Derive user_id from the verified principal.
   Treat the requested tenant as untrusted. In a single Spring transaction
   bind both UUIDs with parameterized set_config calls using true for local scope.
   Never expose arbitrary SQL or allow a client to choose the authenticated user.
3. Require an active tenant returned by the tenants policy before authorizing
   operations. The membership policy alone does not check tenant suspension.
   Check the relevant role permission. Add explicit write policies before CRUD.
4. Use tenant_id on future business tables, composite foreign keys to enforce
   same-tenant relationships, and policies requiring active membership.

## Repeat checks

Use a separate PostgreSQL 16 test cluster and a separate checkout or build
directory to avoid DevTools reloading changes in the running app. Set DB_URL,
DB_USERNAME and DB_PASSWORD for the disposable cluster. From backend run
mvnw.cmd test, then run psql -X -v ON_ERROR_STOP=1 -f src/test/sql/tenant_isolation.sql
with PGHOST, PGPORT, PGDATABASE and PGUSER targeting that same disposable cluster.
The script requires a test administrator and enabled PL/pgSQL assertions.
It creates fixtures, switches to a restricted role, tests visibility and denied
updates, then rolls back. Run it only on the empty migrated test database.

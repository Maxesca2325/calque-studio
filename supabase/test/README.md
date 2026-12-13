# Tester les espaces privés en local

La base de production n'est jamais touchée par ces tests. Ils tournent sur un Postgres local, avec la vraie
migration et les vraies règles de sécurité (RLS) :

```bash
# Postgres 16 local, port 54329
initdb -D /tmp/pg -A trust && pg_ctl -D /tmp/pg -o '-p 54329 -k /tmp' start

# 1. Règles de la base seules (deux espaces, Max, OAuth, Google, quota)
psql -h /tmp -p 54329 -U postgres -c 'create database t'
psql -h /tmp -p 54329 -U postgres -d t -f supabase/test/prod-before.sql \
  -f supabase/migrations/20261213160000_espaces_prives.sql -f supabase/test/isolation.sql

# 2. Serveur complet (API, MCP, OAuth) sur cette base, via un faux PostgREST
CALQUE_TEST_PG="-h /tmp -p 54329 -U postgres" npm test
```

`prod-before.sql` reproduit la structure de la base de production telle qu'elle était le 13 décembre 2026.

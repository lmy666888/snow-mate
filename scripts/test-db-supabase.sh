#!/usr/bin/env bash
# The same policy checks against the running local Supabase database, whose default grants differ
# from plain PostgreSQL. Everything is rolled back.
set -euo pipefail
cd "$(dirname "$0")/.."
tests() { echo 'begin;'; cat supabase/tests/policies.sql; sed '/^\\ir /d' supabase/tests/social.sql; cat supabase/tests/rule_golden.sql supabase/tests/community.sql; echo 'rollback;'; }
tests | docker exec -i supabase_db_snowmate psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q

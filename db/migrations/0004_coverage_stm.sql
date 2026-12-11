-- STM coverage profile: product management practice sources and horizontal-adjacency sources
-- (wider publishing and information markets) get their own source categories.
-- Existing rows are untouched; the coverage profile (src/lib/config/coverage.ts) updates seeded defaults once.
alter table sources drop constraint if exists sources_category_check;
alter table sources add constraint sources_category_check
  check (category in ('primary', 'publishing', 'technology', 'startup', 'community', 'regulatory', 'research', 'adjacent', 'product_management'));

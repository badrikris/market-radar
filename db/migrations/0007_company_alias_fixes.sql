-- Company alias corrections (confirmed by the product owner, 15 Dec 2026).
-- Aliases decide which company a signal counts toward, so wrong ones mis-attribute news.
-- - ScholarOne belongs to Silverchair (acquired from Clarivate, Nov 2024).
-- - Informa is Taylor & Francis's parent group with large non-STM businesses; not an alias.
-- - Newgen Software is a different company from Newgen KnowledgeWorks.
-- Only these alias values change; admin edits to other fields are untouched. Safe to re-run.
update organisations set aliases = array_remove(aliases, 'ScholarOne') where name = 'Clarivate';
update organisations set aliases = aliases || array['ScholarOne']
 where name = 'Silverchair' and not ('ScholarOne' = any(aliases));
update organisations set aliases = array_remove(aliases, 'Informa') where name = 'Taylor & Francis';
update organisations set aliases = array_remove(aliases, 'Newgen Software') where name = 'Newgen KnowledgeWorks';

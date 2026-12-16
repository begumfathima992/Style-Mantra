-- =============================================================================
-- Eastern Thread: one photo per colour.
-- Every variant of a colour shares the same image_url. products.image_url stays
-- as the product's main photo (used where no colour is chosen yet).
-- =============================================================================

alter table public.variants add column if not exists image_url text;

-- Owner may set it when creating or editing variants (stock remains ungranted).
grant insert (image_url) on public.variants to authenticated;
grant update (image_url) on public.variants to authenticated;

-- Make the Data API pick up the new column straight away.
notify pgrst, 'reload schema';

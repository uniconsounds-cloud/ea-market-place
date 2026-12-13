-- Add min_balance_tolerance_pct column to `products` table (default 25% tolerance)
-- Example: min_balance = 200, min_balance_tolerance_pct = 25 => EA keeps running down to 150.
-- Run this in Supabase SQL Editor.

ALTER TABLE public.products
ADD COLUMN IF NOT EXISTS min_balance_tolerance_pct numeric NOT NULL DEFAULT 25;

UPDATE public.products
SET min_balance_tolerance_pct = 25
WHERE min_balance_tolerance_pct IS NULL;

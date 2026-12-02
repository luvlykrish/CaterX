# Kitchen rate dashboard

## Build
- Add a protected Kitchen Dashboard for signed-in kitchen owners to review assigned event leads and update their own approved kitchen's plate rate.
- Tie new applications to the signed-in account email. Let the owner account link existing kitchens by email from the admin kitchen-review view; existing unlinked kitchens remain admin-managed until linked.
- Add database access rules so owners can only read their linked kitchen and its assigned leads, and can only change the plate rate after approval. Keep admin review and status controls intact.
- Remove the fixed 78% payout. Show actual per-kitchen rate and calculate assigned lead cost as rate per plate × guest count; remove the misleading shared WhatsApp target payout.
- Add focused pricing/access tests, verify routing and preview build, and record the security boundary in AGENTS.md.

## Technical details
- Add a nullable owner-email field to existing kitchen rows, preserving all existing data and rates.
- Use existing Supabase Auth and RLS; no service-role access or client-side admin checks.

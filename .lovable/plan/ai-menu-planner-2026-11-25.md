# AI Menu Planner

## Scope
- Add an in-app planner where event organizers describe their occasion, guest count, budget, and dietary needs.
- Return a tailored menu, recommended meal format, and practical notes; let users apply the recommended format to the existing estimate.
- Keep generation in a server-side AI Gateway call and provide clear loading, error, and retry states without losing the user's description.

## Technical details
- Install and inspect the Lovable AI Gateway SDK, discover an available model and its supported text surface, and generate its types before implementing inference.
- Add a validated TanStack server function and a compact, responsive homepage interface that follows CaterX's current design tokens.
- Update the project architecture notes, then verify the recommendation flow in the preview and check the build logs.

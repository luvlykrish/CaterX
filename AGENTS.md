<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Admin access is granted via public.user_roles by an auth.users trigger matching one verified owner email; never check admin from user metadata — keeps owner privileges server-enforced by RLS.
- Pricing logic lives only in src/lib/pricing.ts — one source for calculator, proposals and RFQ payouts.
- Kitchen self-service is linked by verified sign-in email and enforced by database policies; owners can change only approved kitchen rates so assigned event costs stay trustworthy.
- AI menu recommendations use a validated TanStack server function and Lovable AI Gateway SDK; keeping prompts and model calls server-side protects the integration boundary.

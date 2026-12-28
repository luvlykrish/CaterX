# Caterx

Act as a Principal Full-Stack Engineer and UX Designer. Build a modern, high-converting B2B & Event Catering Arbitrage Web Application called "CaterConnect". 

DESIGN SYSTEM & THEME:
- Clean, premium corporate identity using Rose primary (#E41062), deep Plum hero (#4A1034), Warm Amber accent (#EB9254), and a soft blush background. The proposal PDF uses the same palette.
- Mobile-first responsive layout with Tailwind CSS and Lucide React icons.

CORE FEATURES & PAGES:

1. HERO SECTION & DYNAMIC CATERING CALCULATOR:
- A headline: "Premium Bulk Catering for Corporate Offices & Private Events".
- An interactive dynamic price estimation wizard:
  * Inputs: city, event date, guests (20–5,000), event type, diet, meal format and setup.
  * Output: a range from comparable recent caterer rate cards, the lowest matching rate when fewer are available, or a general estimate when none match.
  * Action: "Get Instant Custom Proposal" CTA button that opens a lead modal.

2. LEAD CAPTURE & WHATSAPP INTEGRATION:
- Lead Modal fields: Contact Name, Business Name (Optional), Phone Number (WhatsApp), Event Date, Delivery Location.
- Include a checkbox: "Send quotation via WhatsApp immediately".
- Proposal submission requires a signed-in, email-verified account. It saves the lead to MongoDB (`leads` collection) and generates a downloadable PDF proposal layout. If the customer applied an AI menu, the menu (headline, format, course-by-course dishes) is attached to the lead, shown in the PDF, the caterer dashboard, the admin lead list, and the RFQ WhatsApp message. The menu stays attached if guests or event type change, and the customer can remove it in the modal.
- The AI menu planner requires a signed-in, email-verified account and returns three options in the chosen format (Thali Box or Full Buffet). The customer can edit, add, or delete dishes before applying. The event description is analysed only when `OPENAI_API_KEY` is set on the server; otherwise standard menus are shown with a notice.
- Public statistics add a baseline of 25 events to non-deleted legacy leads in assigned, deposit, or completed status, and a baseline of 10 caterers to non-deleted approved vendor records. The displayed city list is derived only from those approved vendors.
- The reviews page shows three explicitly labeled examples alongside approved customer reviews. Email-verified users may submit reviews; admins approve or reject them on the Reviews tab of the partner board. Only approved reviews are public and included in the count beyond the three examples.

3. VENDOR / CATERER PARTNER BOARD (ADMIN VIEW):
- Create a protected `/admin` route for the platform owner (Me).
- Display incoming customer lead cards showing: Guest Count, Date, Location, Target Retail Price.
- Add an "Auto-Broadcast RFQ" button that generates a pre-formatted message to send to partner caterers (e.g., "New Order: 100 Pax Veg Buffet on 28th Oct. Target Payout: ₹280/plate").
- Track lead status badges: [New Lead], [Broadcasted], [Vendor Assigned], [30% Deposit Paid], [Completed].

4. VENDOR LANDING / ONBOARDING PAGE (`/partners`):
- A dedicated page for local caterers titled "Partner With Us to Grow Your Commercial Caterer".
- Simple signup form collecting: Caterer Name, City, FSSAI License Number, Daily Cooking Capacity, Sample Price per Plate (₹), and a Price per Plate (₹) with an "Inclusive all setup" checkbox: ticked means the price covers food + counters + service boy, unticked means food only.
- Applicants provide their FSSAI business details but do not need to supply an evidence URL. Admins still compare the official FoSCoS record and save evidence before verification and approval.

TECH STACK TO USE:
- React + TypeScript + Tailwind CSS
- Lucide React Icons
- MongoDB Client Integration for Lead Storage & Auth
- Framer Motion for smooth tab transitions and calculator updates.

Build the complete application layout with sample data for demonstration.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone https://github.com/luvlykrish/CaterX.git
cd "C:\Users\Krishan Kumar\Downloads\CaterX"
npm i
npm run dev
```

### Verification email

Sign-up and resend send a verification link. Two options:

- **Resend (recommended on Render free plan):** set `RESEND_API_KEY` and `EMAIL_FROM` (a sender on your verified Resend domain, e.g. `CaterX <no-reply@yourdomain.com>`). Render's free web services block SMTP ports 25, 465 and 587, so SMTP will time out there.
- **SMTP:** `SMTP_HOST`, `SMTP_PORT` (465 uses TLS by default; 587 uses STARTTLS), `SMTP_SECURE` (optional `true`/`false` override), `SMTP_USER`, and `SMTP_PASS` (or the encrypted `.encrypt/` files locally). Requires a paid Render instance or a host that allows SMTP.

Always set `APP_URL` to the public site URL; the link in the email is built from it.

If sending fails, the sign-up or resend form shows an error and the server logs the reason.

### RFQs and contact privacy

Approved caterer owners can save a Google Drive or Google Docs file or folder sharing link in their dashboard, using their verified linked account. Set General access to "Anyone with the link". At save time the server checks anonymous access to the linked item using the Drive API; shortcuts are not supported. Set `GOOGLE_DRIVE_API_KEY` on the server to an API key with the Google Drive API enabled, and restrict it to that API. If verification is unavailable, the link is not saved. Previously saved links remain eligible but are marked unchecked until the owner saves them again. Folder contents may have different permissions, and permissions can change after the check; caterers must keep shared items accessible. Images must not contain text or they will be rejected; this is a notice, not automated image inspection. Rates, food photos and previous work can be shared there, so avoid including private information. A valid portfolio link is required for new RFQ invitations; existing invitations and bookings are not removed. Admins can invite approved, FSSAI-verified caterers with a matching setup rate and portfolio. Caterers whose city appears in the delivery location are listed first; other cities can be expanded. Invitations and caterer responses remain on the lead for the admin, including declines; a declined RFQ disappears from that caterer's dashboard.

The caterer dashboard and customer bid show image previews for a shared image or images directly inside a shared folder. Google Drive supplies image metadata and short-lived thumbnail URLs; browsers load thumbnails directly from Google, and CaterX does not save images in its database or filesystem. Nested folders and images inside documents are not included. Previews depend on public access and Google's thumbnail availability; the portfolio link remains available when previews fail.

Every selected bid requires the customer's approval in My Requests. A current portfolio link is required when the admin sends a bid; the link is included with the bid and in the optional WhatsApp message. Customers must sign in before submitting a request; older guest requests cannot be approved and must be submitted again while signed in. Once the customer approves, the admin verifies receipt of a commission equal to 10% of the accepted caterer bid total and records its payment reference. This is a manual verification, not a payment integration. Only then does the assigned caterer receive the customer's name and phone number. Older assignments without explicit customer approval remain locked.

Admins can remove leads and partner requests from the dashboard. Removal is a soft delete: the records and deletion metadata remain in MongoDB, but removed records no longer appear in the application.

### Customer budget estimates

Approved caterer owners can add up to 20 customer-price estimate rate cards in the caterer dashboard. The owner must sign in with their verified linked email; pending, rejected and deleted caterers cannot edit cards. Each card covers one event type, diet, format and setup, with guest-count limits, event-date validity, a menu and service description, per-plate customer price, fixed city delivery charge and tax treatment. The stated 10% booking commission is deducted from the customer price, not added to it. These cards are separate from existing legacy bid rates; existing rates are not assumed to describe a comparable menu and do not automatically become rate cards.

The calculator considers approved, FSSAI-verified, non-deleted caterer profiles in the specified city, each with sufficient capacity and an applicable card updated within the last **30 days**. City matching is case-insensitive and exact apart from whitespace. A card's event-date range and guest limits must include the event. Saving a card refreshes its timestamp. The calculation uses the lowest eligible customer total per caterer. With **10 or more distinct** matching caterers it shows the 25th–75th percentile range; with one to nine it shows the lowest matching price. Tax and delivery are included as stated by the caterer; if tax is extra, the stated percentage applies to the combined plate and delivery subtotal. No automatic market-data feed is used.

When no rate cards match, including before city and date are entered, the calculator uses the earlier fixed event, diet, format, guest-count and setup assumptions. This is explicitly labeled as a general estimate, not a caterer or market rate; tax and delivery may be extra. A rate-loading failure is also shown to the customer. Rate-card menus can differ, date-specific availability is not checked, and custom menus, venue-specific delivery and other extras can change the final price. All prices are estimates, not binding quotes. The server recalculates the estimate and records its source when a lead is submitted; the PDF and WhatsApp summary identify the source. Historical lead estimates remain as saved at submission.

### RFQ schema (Step 1)

The new RFQ collections are separate from the existing `leads` and `vendors` workflow; no existing data is migrated or dashboard behavior changed. With Node.js 22.14 or newer, set `MONGODB_URI` and optionally `MONGODB_DB_NAME` (default `CaterX`) in the environment or the project-root `.env` / `.env.local` file, then run:

```powershell
npm run migrate:rfq
```

The migration and expiry worker load `.env` first and `.env.local` second; explicitly exported environment variables take precedence over both files. Keep these files private and do not commit credentials.

The migration creates the five validated RFQ collections, a notification outbox, and indexes. It upgrades the original Step 1 lead validator and Step 2 outbox validator, can be rerun, and refuses unrelated existing validators. Unique indexes enforce one invitation per caterer/RFQ, one accepted quote per RFQ, and one active sample per quote. Existing conflicting data must be resolved before those indexes can be created. It requires permission to create and modify collections and indexes; failures are reported without rolling back earlier changes.

MongoDB `_id` is the requested ID. References are ObjectIds: `customer_id` points to `users`, `caterer_id` to `vendors`, and other IDs to their named RFQ collections. MongoDB does not enforce foreign keys; future write workflows must check references and cross-record ownership. Dates are BSON dates, quote amounts are whole rupees, and booking commission and net amounts may include paise. JSON fields are BSON objects or arrays. `notes`, `notified_at`, `payment_gateway_order_id`, and `transfer_id` may be null.

Use the model constructors for initial statuses and the booking's 0.10 commission rate. The booking constructor calculates the rounded commission using the shared pricing function; MongoDB validators enforce field types and status enums but do not supply defaults or enforce arithmetic. Use `transitionRfqStatus` for atomic compare-and-set transitions; direct database writes can bypass transition rules. Future code that changes an RFQ lead's status must also increment `quote_version` to synchronize with quote transactions. Integration with the existing dashboard workflow remains separate.

Allowed transitions:

- Lead: `OPEN` → `QUOTING_CLOSED` → `CATERER_SELECTED` → `BOOKED`; any pre-booking state can become `EXPIRED` or `CANCELLED`.
- Invitation: `PENDING` → `QUOTED`, `DECLINED`, or `EXPIRED`.
- Quote: `SUBMITTED` → `SHORTLISTED`, `ACCEPTED`, or `REJECTED`; `SHORTLISTED` → `ACCEPTED` or `REJECTED`.
- Sample: `REQUESTED` → `CONFIRMED` → `COMPLETED`, with cancellation before completion; payment `UNPAID` → `PAID`.
- Booking: `CONFIRMED` → `IN_PROGRESS`, `DISPUTED`, or `CANCELLED`; `IN_PROGRESS` → `COMPLETED`, `DISPUTED`, or `CANCELLED`; `COMPLETED` → `DISPUTED`; `DISPUTED` → `COMPLETED` or `CANCELLED`. Payment `PENDING` → `PAID` → `PARTIALLY_REFUNDED` → `REFUNDED`, or `PAID` → `REFUNDED`.

### Automated RFQ API (Step 2)

Run the migration again before deploying Step 2. MongoDB must support transactions (a replica set or Atlas); standalone MongoDB cannot process these endpoints. Both endpoints require an `Authorization: Bearer <session token>` header from a verified account and `Content-Type: application/json`.

- `POST /api/rfqs` accepts `{ "event_date": "YYYY-MM-DD", "event_type": "...", "city": "...", "guest_count": 100, "cuisine_preferences": ["..."], "budget_min": 100, "budget_max": 500, "notes": null }`. Dates are interpreted in UTC; a lead expires 24 hours after submission. It returns the RFQ ID, expiry, and invitation and queued-notification counts. Matching uses case-insensitive exact city, capacity at least the guest count, approved status, verified FSSAI, a valid portfolio link, and no soft deletion.
- `POST /api/rfqs/:id/quotes` accepts `{ "caterer_id": "<vendor ObjectId>", "price_per_plate": 120, "total_amount": 12000, "menu_breakdown": {}, "valid_until": "2099-12-30T12:00:00Z", "notes": null }`. `total_amount` is optional; when provided it must equal the server-computed price times guest count. Only the verified owner of an approved, verified invited caterer can quote, and an invitation can be quoted once. Already-expired RFQs reject quotes even before the expiry job runs.

RFQ creation and quote submission atomically enqueue notifications in `rfq_notification_outbox`; `notified_at` remains null until actual delivery. Email and in-app entries are queued for verified linked caterer accounts; SMS entries require a valid-looking caterer phone number. Quote notifications queue an in-app entry and, if the customer email remains verified, an email entry. **No delivery worker or inbox UI is included**: entries remain pending, and no email or SMS is sent by these endpoints. Outbox access must remain server-only; it can contain recipient contact information and must not expose customer contact details to caterers.

Configure an external scheduler to run `npm run worker:expire-rfqs` hourly (`0 * * * *`) with the same MongoDB environment. It expires overdue `OPEN` and `QUOTING_CLOSED` RFQs, but not selected or booked RFQs; it is safe to rerun. The application does not start the scheduler automatically.

### Quote selection and samples (Step 3)

Run `npm run migrate:rfq` again before deploying. All endpoints use the same verified bearer session and replica-set transaction requirements as Step 2:

- `GET /api/rfqs/:id/quotes` is restricted to the RFQ's customer and returns `{ quotes, next_cursor }`, including each quote's price and caterer name, city, rating, bio, portfolio link, verified badge, and past-event count. Rating, bio and portfolio are null when unavailable; past events count completed legacy leads plus completed new bookings. No caterer phone number or owner email is returned. Use `?limit=20&cursor=<next_cursor>` for subsequent pages (default 20, maximum 50); all quote statuses remain visible after selection.
- `POST /api/quotes/:quoteId/select` lets the customer select a valid quote before the RFQ expires. If quoting is open it is closed first, then the quote is accepted, other submitted/shortlisted quotes are rejected, and notifications are queued atomically. Selection is blocked while another quote has a requested or confirmed sample; the sample must finish or be cancelled first. There is currently no sample-cancellation API.
- `POST /api/quotes/:quoteId/sample-plate` accepts `{ "tasting_date": "2099-12-01T10:00:00Z", "delivery_or_dine_in": "delivery" }`; the other allowed mode is `"dine_in"`. The server uses the caterer's sample plate price, allows one active request per quote, and queues a caterer notification. A sample can be requested for an available quote before selection or for the accepted quote afterward. Requests are `UNPAID`; no payment intent is created.
- `PATCH /api/sample-plates/:id/status` accepts `{ "status": "CONFIRMED" }` and then `{ "status": "COMPLETED" }` from the linked, verified caterer owner. Completion queues a `SAMPLE_COMPLETED_BOOKING_PROMPT` event for the customer; it does not create a booking or unlock contact information.

Notifications remain pending in the server-only outbox until a separate delivery worker and inbox UI are implemented. Sample payment collection and cancellation are not implemented.

To run the optional integration tests, point `RFQ_TEST_MONGODB_URI` at an isolated replica set and run `npm test -- src/test/rfq-mongo.integration.test.ts src/test/rfq-api.integration.test.ts src/test/rfq-decisions.integration.test.ts`. The tests create and drop uniquely named test databases.

### Booking checkout (Step 4)

Run `npm run migrate:rfq` before deploying. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on the server, enable Razorpay Route and linked accounts, and subscribe the webhook to `payment.captured` and `order.paid`. The webhook URL is `POST /api/webhooks/payment`. Keep secrets server-side and use Razorpay test credentials for testing.

- A verified admin sets a caterer's linked account with `PATCH /api/admin/caterers/:id/linked-account` and `{ "account_id": "acc_..." }`. Authorization uses the database-backed admin role. Account changes affect new checkouts only.
- The customer starts checkout with `POST /api/bookings/checkout` and `{ "quote_id": "<accepted quote ObjectId>" }`. No client-supplied amount is accepted. `sample_plate_id` is rejected: paid tasting credits are not implemented. The response includes the Razorpay order ID, public key ID, amount in paise, and currency. The accepted quote must still be valid, the caterer approved and FSSAI-verified, and the event release time must be in the future.
- The gross amount is read from the quote. The 10% commission and remaining caterer transfer are calculated in integer paise. Razorpay holds the linked-account transfer until 00:00 Asia/Kolkata on the event date; a Route hold is not a legal escrow guarantee, and settlement follows Razorpay's schedule. An order already issued before that time may still be payable afterward; checkout itself rejects requests after the release time.
- A durable checkout intent prevents creating a second order for the same RFQ. If order creation times out, returns an unexpected response, or the server fails before persisting the result, the intent remains `CREATING` and retries are blocked. An operator must reconcile the receipt `rfq_<RFQ ObjectId>` and transfer details with Razorpay before any manual recovery; there is currently no automated reconciliation or retry/reset API. Never create a replacement order merely because the first response was lost.
- Webhooks are verified against the raw body and processed transactionally. Captured amount, currency, order, and payment ID must match; retries and the two capture event types do not create duplicate confirmations. An event received before its order is recorded returns a retryable error. Confirmation messages are queued in the existing outbox; delivery is not implemented. This integration does not change the separate legacy contact-release workflow.

Run checkout integration tests against an isolated replica set with `npm test -- src/test/rfq-checkout.integration.test.ts`. The tests mock Razorpay and create no real payment orders.

### Payment mode and manual commission

Run `npm run migrate:rfq` again. Under Admin → Commissions, an admin can switch new RFQ checkouts between Razorpay and manual commission. Until changed, Razorpay remains the default. The setting is stored in MongoDB; only a verified bearer session whose database role is admin may read or change it. Existing checkout intents keep their original method, and Razorpay webhooks continue to process existing orders even in manual mode.

With manual mode enabled, `POST /api/bookings/checkout` still accepts only an accepted `quote_id`, but returns `payment_method: "MANUAL_COMMISSION"`, `status: "AWAITING_COMMISSION"`, a reserved `booking_id`, and `commission_amount_paise`. No Razorpay credentials, order, linked account, or online payment is required. The customer pays the caterer directly; the caterer pays the 10% commission to CaterX outside the application. An admin verifies actual receipt and enters the payment reference under Manual commissions. Only then is the booking created and the RFQ marked booked; confirmation notifications are queued, not delivered.

Manual bookings have `payment_method: "MANUAL_COMMISSION"` and `payment_status: "PENDING"`: the latter means the gross booking amount was **not captured by CaterX**, not that the verified commission is unpaid. Commission verification is recorded separately with the administrator, reference and time. Manual commissions appear in the Manual commissions list and are excluded from the separate captured-payment ledger totals. This does not change the legacy lead contact-release rules or expose customer contact information.

Admin API equivalents are `GET` / `PATCH /api/admin/payment-settings` with `{ "mode": "MANUAL" }` or `{ "mode": "RAZORPAY" }`, `GET /api/admin/manual-commissions` (optional `status`, `limit`, `cursor`), and `POST /api/admin/bookings/:id/manual-commission` with `{ "reference": "..." }`. Never submit amounts for manual verification: the server calculates the commission from the accepted quote. No payment or notification delivery is performed by these manual endpoints.

### Commission ledger (Step 5, partial)

Run `npm run migrate:rfq` again. The admin Commissions tab and `GET /api/admin/commissions` show captured bookings, net GMV and commission after full processed refunds, and paginated rows. Query parameters are `from` and `to` (inclusive UTC booking-creation dates, `YYYY-MM-DD`), `caterer_id`, `payout_status`, `limit` (maximum 50), and `cursor`. Partial refunds lack a recorded amount in the current schema, so those bookings are excluded from net totals and flagged for reconciliation.

Payout information is a manually refreshed snapshot, not a live settlement guarantee. `POST /api/admin/bookings/:id/sync-payout` reads the transfer from Razorpay and updates its verified snapshot; it does not move money. Known pending totals include only last-checked `ON_HOLD` or `PENDING` payouts, and unknown amounts are shown separately. External refunds, reversals, or settlements can make a snapshot stale.

**Payout release and refunds are not implemented.** The current webhook handles payment captures only; it does not process refund events. Continue using the Razorpay dashboard and reconcile manually until safe, idempotent refund/reversal and release controls are implemented. The existing event-date automatic release remains unchanged.

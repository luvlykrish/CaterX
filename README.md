# Caterx

Act as a Principal Full-Stack Engineer and UX Designer. Build a modern, high-converting B2B & Event Catering Arbitrage Web Application called "CaterConnect". 

DESIGN SYSTEM & THEME:
- Clean, premium corporate identity using Rose primary (#E41062), deep Plum hero (#4A1034), Warm Amber accent (#EB9254), and a soft blush background. The proposal PDF uses the same palette.
- Mobile-first responsive layout with Tailwind CSS and Lucide React icons.

CORE FEATURES & PAGES:

1. HERO SECTION & DYNAMIC CATERING CALCULATOR:
- A headline: "Premium Bulk Catering for Corporate Offices & Private Events".
- An interactive dynamic price estimation wizard:
  * Inputs: Number of Guests (Slider from 20 to 500 Pax), Event Type (Corporate Lunch, House Party, Wedding Buffet), Dietary Preference (Pure Veg, Non-Veg Mix), Meal Format (Thali Box, Full Buffet).
  * Output: Real-time calculated price range (e.g., "Estimated Budget: ₹350 - ₹450 / plate. Total: ₹35,000").
  * Action: "Get Instant Custom Proposal" CTA button that opens a lead modal.

2. LEAD CAPTURE & WHATSAPP INTEGRATION:
- Lead Modal fields: Contact Name, Business Name (Optional), Phone Number (WhatsApp), Event Date, Delivery Location.
- Include a checkbox: "Send quotation via WhatsApp immediately".
- Form submission should save the lead to MongoDB (`leads` collection) and generate a downloadable PDF proposal layout. If the customer applied an AI menu, the menu (headline, format, course-by-course dishes) is attached to the lead, shown in the PDF, the caterer dashboard, the admin lead list, and the RFQ WhatsApp message. The menu stays attached if guests or event type change, and the customer can remove it in the modal.
- The AI menu planner returns three options in the chosen format (Thali Box or Full Buffet). The customer can edit, add, or delete dishes before applying. The event description is analysed only when `OPENAI_API_KEY` is set on the server; otherwise standard menus are shown with a notice.

3. VENDOR / CATERER PARTNER BOARD (ADMIN VIEW):
- Create a protected `/admin` route for the platform owner (Me).
- Display incoming customer lead cards showing: Guest Count, Date, Location, Target Retail Price.
- Add an "Auto-Broadcast RFQ" button that generates a pre-formatted message to send to partner caterers (e.g., "New Order: 100 Pax Veg Buffet on 28th Oct. Target Payout: ₹280/plate").
- Track lead status badges: [New Lead], [Broadcasted], [Vendor Assigned], [30% Deposit Paid], [Completed].

4. VENDOR LANDING / ONBOARDING PAGE (`/partners`):
- A dedicated page for local caterers titled "Partner With Us to Grow Your Commercial Caterer".
- Simple signup form collecting: Caterer Name, City, FSSAI License Number, Daily Cooking Capacity, Sample Price per Plate (₹), and a Price per Plate (₹) with an "Inclusive all setup" checkbox: ticked means the price covers food + counters + service boy, unticked means food only.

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

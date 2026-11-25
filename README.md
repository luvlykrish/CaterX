# Caterx

Act as a Principal Full-Stack Engineer and UX Designer. Build a modern, high-converting B2B & Event Catering Arbitrage Web Application called "CaterConnect". 

DESIGN SYSTEM & THEME:
- Clean, premium corporate identity using Emerald Green (#059669), Warm Amber (#D97706), and Light Slate Gray background (#F8FAFC).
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
- Form submission should save the lead to a Supabase table (`leads`) and generate a downloadable PDF proposal layout.

3. VENDOR / CATERER PARTNER BOARD (ADMIN VIEW):
- Create a protected `/admin` route for the platform owner (Me).
- Display incoming customer lead cards showing: Guest Count, Date, Location, Target Retail Price.
- Add an "Auto-Broadcast RFQ" button that generates a pre-formatted message to send to partner caterers (e.g., "New Order: 100 Pax Veg Buffet on 28th Oct. Target Payout: ₹280/plate").
- Track lead status badges: [New Lead], [Broadcasted], [Vendor Assigned], [30% Deposit Paid], [Completed].

4. VENDOR LANDING / ONBOARDING PAGE (`/partners`):
- A dedicated page for local kitchens titled "Partner With Us to Grow Your Commercial Kitchen".
- Simple signup form collecting: Kitchen Name, City, FSSAI License Number, Daily Cooking Capacity, Sample Price per Plate.

TECH STACK TO USE:
- React + TypeScript + Tailwind CSS
- Lucide React Icons
- Supabase Client Integration for Lead Storage & Auth
- Framer Motion for smooth tab transitions and calculator updates.

Build the complete application layout with sample data for demonstration.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://caterx.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/3a5028b6-cd1c-486d-a70a-aa059bcf63c6).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

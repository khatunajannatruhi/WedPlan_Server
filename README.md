# WedPlan — Server API

Backend REST API for **WedPlan**, a full-stack role-based wedding planning platform built with Express.js, MongoDB, JWT Authentication, Stripe Checkout (with verified webhooks), and ImgBB image hosting.

## Important Features

- **Role-Based Access Control (RBAC)**: Server-side verification for `customer`, `vendor`, and `admin` roles on every protected API endpoint.
- **Secure JWT & Better Auth Integration**: Verifies real Better Auth sessions against MongoDB before issuing JWTs; middleware fetches fresh user state (`role`, `isBlocked`, `subscriptionPlan`) from MongoDB on every request.
- **Service Marketplace API**: Advanced search, category filtering, location filtering, price range filtering, and ascending/descending price sorting across approved wedding services.
- **Booking Request Workflow**: Prevents self-booking and duplicate active bookings for the same service/date; enforces valid state transitions (`pending` -> `accepted`/`rejected`/`cancelled`).
- **Free vs Premium Vendor Plans**: Enforces a 3-service limit for free vendors and unlocks unlimited listings for active Premium subscribers.
- **Verified Stripe Checkout & Webhooks**: Server-controlled subscription pricing, raw-body webhook signature verification, idempotent transaction logging, and automatic expiration/cancellation handling.
- **Admin Moderation & Read-Only Transactions**: Approve/reject/delete services, block/unblock users, and audit platform transactions without allowing manual tampering of payment statuses.
- **Secure Image Uploads**: Server-side ImgBB upload proxy keeps `IMGBB_API_KEY` off the client.

## Technology Stack

- **Runtime**: Node.js (>= 18)
- **Framework**: Express.js 4
- **Database**: MongoDB (Official Driver)
- **Authentication**: JWT (`jsonwebtoken`) + Better Auth session validation
- **Payments**: Stripe (`stripe` SDK + Webhook signature verification)
- **Image Hosting**: ImgBB REST API
- **Deployment**: Vercel Serverless Functions

## Repositories & Live Links

- **Server Repository**: https://github.com/khatunajannatruhi/WedPlan_Server
- **Client Repository**: https://github.com/khatunajannatruhi/WedPlan_Client
- **Live Website Link**: *(Add your deployed WedPlan client Vercel URL here)*
- **Live API Base URL**: *(Add your deployed WedPlan server Vercel URL here)*

## Installation & Local Development

1. Clone the repository:
   ```bash
   git clone https://github.com/khatunajannatruhi/WedPlan_Server.git
   cd WedPlan_Server
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Fill in your MongoDB URI, `JWT_SECRET` (must match `BETTER_AUTH_SECRET` on the client), Stripe keys, ImgBB API key, and admin seed credentials.

4. Seed initial categories, approved sample wedding services, and the admin account:
   ```bash
   npm run seed
   ```

5. Start the development server:
   ```bash
   npm run dev
   ```
   The API will run at `http://localhost:5000`.

## Environment Variables

| Variable | Description |
| --- | --- |
| `PORT` | Server port (default: `5000`) |
| `MONGODB_URI` | MongoDB Atlas connection string |
| `MONGODB_DB_NAME` | Database name (default: `wedplan`) |
| `JWT_SECRET` | Secret for signing/verifying JWTs |
| `BETTER_AUTH_SECRET` | Shared Better Auth secret from client |
| `CLIENT_URL` | Allowed client origin URL for CORS and Stripe redirects |
| `STRIPE_SECRET_KEY` | Stripe test secret key (`sk_test_...`) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (`whsec_...`) |
| `IMGBB_API_KEY` | ImgBB API key for image uploads |
| `ADMIN_EMAIL` | Admin account email for seeding |
| `ADMIN_PASSWORD` | Admin account password for seeding |

## API Endpoints Overview

### Public
- `GET /` — API metadata & health
- `GET /api/health` — Database health status
- `GET /api/categories` — All 6 wedding service categories with counts
- `GET /api/services` — Search, filter, sort approved services
- `GET /api/services/:id` — Service details with vendor info

### Auth & Profile
- `POST /api/jwt` — Exchange verified Better Auth session token for API JWT
- `POST /api/jwt/logout` — Clear JWT cookie
- `GET /api/users/me` — Current authenticated user profile
- `PATCH /api/users/me` — Update allowed profile fields (cannot change role/subscription)
- `POST /api/upload` — Upload image to ImgBB

### Customer (`role: customer`)
- `GET /api/customer/overview` — Customer booking metrics
- `POST /api/bookings` — Submit a booking request
- `GET /api/bookings/my` — List logged-in customer bookings
- `PATCH /api/bookings/:id/cancel` — Cancel own pending booking

### Vendor (`role: vendor`)
- `GET /api/vendor/overview` — Vendor dashboard metrics & plan quota
- `GET /api/vendor/services` — Vendor's submitted services
- `POST /api/services` — Create a new service (default status: `pending`)
- `PATCH /api/services/:id` — Update own service or toggle availability
- `DELETE /api/services/:id` — Delete own service
- `GET /api/vendor/bookings` — Booking requests for vendor's services
- `PATCH /api/vendor/bookings/:id` — Accept or reject a pending booking request

### Payments (Stripe)
- `POST /api/payments/create-checkout-session` — Create Stripe Checkout subscription session (vendor only)
- `GET /api/payments/session/:sessionId` — Read-only verification status (vendor owner only)
- `GET /api/payments/my-transactions` — Logged-in vendor's transactions
- `POST /api/payments/webhook` — Verified Stripe webhook endpoint (raw body)

### Admin (`role: admin`)
- `GET /api/admin/overview` — Platform overview statistics
- `GET /api/admin/users` — List, search, filter registered users
- `GET /api/admin/users/:id` — Detailed user record
- `PATCH /api/admin/users/:id/block` — Block or unblock a user
- `GET /api/admin/services` — Review all services
- `PATCH /api/admin/services/:id/status` — Approve, reject, or deactivate a service
- `DELETE /api/admin/services/:id` — Delete inappropriate service
- `GET /api/admin/transactions` — Read-only list of platform transactions

## Deployment Notes (Vercel)

1. Import `WedPlan_Server` into Vercel.
2. Add all environment variables from `.env.example`.
3. Set `CLIENT_URL` to your deployed `WedPlan_Client` URL.
4. Register `https://<your-server>.vercel.app/api/payments/webhook` in Stripe Dashboard (Events: `checkout.session.completed`, `checkout.session.expired`, `invoice.payment_failed`, `customer.subscription.deleted`) and copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Ensure MongoDB Atlas Network Access allows `0.0.0.0/0`.

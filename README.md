# UNFAZED

UNFAZED is a therapist practice-management and client engagement platform. It brings public therapist profiles, appointment scheduling, intake, client records, session notes, payments, chat, notifications, and practice analytics into one web application. The project is built as a React frontend and an Express API backed by MongoDB, with the frontend and backend deployed separately.

## Table of contents

- [Project overview](#project-overview)
- [Problem statement and objectives](#problem-statement-and-objectives)
- [Implemented modules](#implemented-modules)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Repository structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Local setup](#local-setup)
- [Environment configuration](#environment-configuration)
- [Run the application](#run-the-application)
- [Tests and production build](#tests-and-production-build)
- [Production deployment](#production-deployment)
- [Security and privacy](#security-and-privacy)
- [Limitations and future enhancements](#limitations-and-future-enhancements)
- [Project links](#project-links)

## Project overview

UNFAZED provides independent therapists with tools to manage a digital practice and lets clients discover therapists, submit intake information, book appointments, make supported payments, and communicate with their therapist. The therapist dashboard brings together profile and schedule management, client records, payments, notes, chat, and analytics.

This is an academic major project and a working application. Its capabilities and current constraints are described below based on the implementation in this repository.

## Problem statement and objectives

Independent therapy practices often coordinate discovery, scheduling, intake, records, payments, and follow-up across separate tools. This creates extra administrative work and can make the client journey harder to manage consistently.

Project objectives:

- Provide therapists with a single workspace for common practice-management tasks.
- Give clients a public profile and booking/intake flow.
- Support appointment lifecycle and payment records with server-side validation.
- Keep therapist-owned client records and clinical notes scoped to authorized users.
- Support real-time therapist-client chat and track communication notifications.
- Provide analytics and tier-based feature limits for practice growth.

## Implemented modules

| Module | Implemented capabilities |
| --- | --- |
| Therapist authentication and public profiles | Therapist registration and login, JWT-backed protected dashboard, editable therapist profile, slug-based public profile, and server-rendered Open Graph/Twitter metadata for profile links. |
| Scheduling and appointment booking | Therapist availability and date overrides, timezone-aware slots, public booking, appointment records and lifecycle states, cancellation/no-show actions, and reminder scheduling. |
| Client CRM and intake forms | Therapist-scoped client records, client details and session history, tags/status, consent history, expiring token-based public intake links, and intake submission. |
| Razorpay payments and packages | INR pricing stored in paise, session and package checkout using Razorpay test mode, payment signature/webhook verification, payment history and invoices, package balances, and guarded session consumption. |
| Clinical notes and privacy | Therapist-authenticated session notes, private/shared note types, client access to shared notes, and ownership checks around client/session data. |
| Real-time communication and notifications | Authenticated Socket.IO chat, persisted conversation history, notification records/read state, and appointment/payment/session events. The WhatsApp adapter is currently a local stub that logs notification intent; it does not deliver WhatsApp messages. |
| Subscription tiers and analytics | Free, Pro, and Premium tier configurations, active-client and analytics-depth entitlements, feature access checks, and therapist dashboard analytics. Tier entitlements are implemented; recurring subscription billing is not. |

## Technology stack

| Area | Technologies used |
| --- | --- |
| Frontend | React 19, React DOM, React Router, Vite 7, Tailwind CSS 4, Axios, React Hook Form, TipTap, React Big Calendar, Recharts, date-fns, date-fns-tz, Socket.IO Client |
| Backend | Node.js, Express 5, Mongoose 8, MongoDB, Socket.IO, JWT (`jsonwebtoken`), `bcryptjs`, `express-validator`, `dotenv`, PDFKit |
| Payments | Razorpay integration in test mode |
| Hosting | Vercel for frontend/static profile metadata function; Render for backend API |
| Tests | Node.js built-in test runner (`node --test`) |

Dependencies are listed in [unfazed-frontend/package.json](unfazed-frontend/package.json) and [unfazed-backend/package.json](unfazed-backend/package.json). The project uses two separate Node packages; there is no root package script.

## Architecture

```mermaid
flowchart LR
    Client[Client or therapist browser]
    Vercel[React app on Vercel]
    OG[Vercel profile metadata function]
    API[Express REST API and Socket.IO on Render]
    DB[(MongoDB)]
    Pay[Razorpay test gateway]
    Notify[Notification adapter<br/>local WhatsApp stub]

    Client --> Vercel
    Vercel -->|REST requests| API
    Client <-->|Socket.IO chat| API
    Vercel --> OG
    OG -->|public therapist profile lookup| API
    API --> DB
    API <-->|orders, verification, webhooks| Pay
    API --> Notify
```

The frontend sends API requests to the configured API base URL and includes a stored bearer token for authenticated therapist actions. The backend mounts REST route groups under `/api`, connects to MongoDB, and attaches Socket.IO to the HTTP server. The Vercel function handles single-segment public profile requests so social crawlers receive therapist-specific metadata; Vercel rewrites other frontend paths to the SPA shell. Payments use server-created orders and verified gateway events/signatures. See the backend [deployment](unfazed-backend/DEPLOYMENT.md), [payment](unfazed-backend/PAYMENTS.md), and [reminder](unfazed-backend/REMINDERS.md) notes for operational details.

## Repository structure

```text
UNFAZED/
├── README.md
├── unfazed-frontend/
│   ├── api/                 # Vercel profile metadata function and tests
│   ├── public/              # Static public assets
│   ├── src/
│   │   ├── api/              # HTTP client
│   │   ├── components/       # Shared UI components
│   │   ├── context/          # Authentication state
│   │   ├── pages/            # Public, auth, client, and therapist pages
│   │   ├── routes/           # Protected route handling
│   │   ├── styles.css
│   │   └── utils/             # Formatting and analytics helpers/tests
│   ├── .env.example
│   ├── package.json
│   └── vercel.json
└── unfazed-backend/
    ├── src/
    │   ├── config/            # Database, frontend-origin, payment config
    │   ├── controllers/       # HTTP request handlers
    │   ├── middleware/        # Auth, database, entitlement, error handling
    │   ├── models/            # Mongoose data models
    │   ├── routes/             # API route groups
    │   ├── services/           # Scheduling, payment, chat, notifications, tiers
    │   └── utils/              # Timezone, slug, diagnostics, payment helpers
    ├── scripts/                # Subscription-tier seed script
    ├── test/                   # Backend test suite
    ├── .env.example
    ├── app.js
    ├── server.js
    └── package.json
```

## Prerequisites

- Node.js and npm (use a Node.js release supported by the installed Vite 7 and Express 5 dependencies).
- A MongoDB deployment or local MongoDB instance reachable by the backend. MongoDB transactions are required for coupled payment/package entitlement operations.
- A Razorpay **test-mode** account only if you want to exercise checkout and webhook flows. Payment checkout remains disabled when payment credentials are absent.
- Git to clone the repository.

## Local setup

Clone the repository and install each package independently:

```bash
git clone https://github.com/vishnu22858/UNFAZED.git
cd UNFAZED

cd unfazed-backend
npm install
cp .env.example .env
```

Edit `unfazed-backend/.env` with local MongoDB and JWT values as described below. For local Razorpay testing, use test credentials from your Razorpay account. Never put production credentials in a committed file.

In another terminal, configure and install the frontend:

```bash
cd UNFAZED/unfazed-frontend
npm install
cp .env.example .env
```

The example frontend API URL points to `http://localhost:5000/api`. If using PowerShell, replace each `cp .env.example .env` with `Copy-Item .env.example .env`.

## Environment configuration

The checked-in `.env.example` files contain placeholders only. Copy them to local `.env` files, which are ignored by Git. Do not place credentials, keys, real client information, or secrets in this README or in source control.

### Backend: `unfazed-backend/.env`

| Variable | Purpose | Required/use |
| --- | --- | --- |
| `PORT` | HTTP server port. Defaults to `5000` if unset. | Optional locally; set to the platform-provided port when required by the host. |
| `FRONTEND_URL` | Frontend origin used for CORS, Socket.IO, and generated intake links. It must be an origin only (scheme + host, optionally port). | Required in production; defaults to the local Vite origin outside production. |
| `FRONTEND_ALLOWED_ORIGINS` | Comma-separated additional loopback origins for local development, such as another local host/port. | Optional locally; do not set in production. |
| `MONGO_URI` | MongoDB connection URI. | Required to start the API and use database-backed features. |
| `JWT_SECRET` | Secret used to sign and verify authentication tokens. | Required for authentication/chat token operations. Use a strong private value. |
| `RAZORPAY_KEY_ID` | Razorpay key identifier. The application accepts test-mode keys only. | Optional; needed for checkout. |
| `RAZORPAY_KEY_SECRET` | Razorpay server-side key secret. | Optional; needed for checkout and payment verification. |
| `RAZORPAY_WEBHOOK_SECRET` | Secret configured for verifying Razorpay webhook signatures. | Needed to verify webhooks when enabling Razorpay payments. |

### Frontend: `unfazed-frontend/.env`

| Variable | Purpose | Default in example |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Base URL for browser API requests; include the `/api` prefix. | `http://localhost:5000/api` |

### Vercel profile function

The server-side Open Graph function reads `UNFAZED_API_BASE_URL` to fetch a public therapist profile. Set it in Vercel to the backend API base URL, including `/api` (for example, the deployed backend origin followed by `/api`). This variable is read by the function code and is not in either package's `.env.example`; it is a Vercel function environment setting. Do not use a private or credential-bearing URL.

## Run the application

Start the backend from `unfazed-backend`:

```bash
npm run dev
```

The API listens on port `5000` by default. Start the frontend in a separate terminal from `unfazed-frontend`:

```bash
npm run dev
```

Vite prints the local frontend URL (normally `http://localhost:5173`). Ensure MongoDB is reachable and `FRONTEND_URL` matches the frontend origin. The backend initializes default Free, Pro, and Premium tier configurations on startup while preserving existing tier settings. To seed them separately, run `npm run seed:tiers` from the backend package.

The backend route groups are mounted under `/api`: health, authentication, therapist profiles, scheduling, clients, notes, public intake, payments, chat/notifications, analytics, and subscriptions. The health endpoint is `/api/health`.

## Tests and production build

Run the frontend unit and function tests from `unfazed-frontend`:

```bash
npm test
npm run build
```

Run the backend tests from `unfazed-backend`:

```bash
npm test
```

The frontend test command uses Node's test runner and includes utility tests and the Vercel profile function tests. The backend suite covers areas including payment safety/webhooks, chat and shared notes, frontend-origin validation, subscription analytics, and session notes. The production frontend build is generated in `unfazed-frontend/dist/`.

## Production deployment

| Component | Deployment |
| --- | --- |
| Frontend | [https://unfazed-flame-zeta.vercel.app](https://unfazed-flame-zeta.vercel.app) |
| Backend API | [https://unfazed-backend-yj6w.onrender.com](https://unfazed-backend-yj6w.onrender.com) |
| Source repository | [https://github.com/vishnu22858/UNFAZED](https://github.com/vishnu22858/UNFAZED) |

The frontend is deployed on Vercel using [vercel.json](unfazed-frontend/vercel.json). It builds the Vite app and includes `dist/index.html` with the profile metadata function. The profile rewrite routes eligible one-segment therapist slugs to `/api/profile?slug=...` before the SPA fallback. Configure `UNFAZED_API_BASE_URL` in the Vercel project.

The backend is deployed on Render. Set `NODE_ENV=production`, `FRONTEND_URL` to the public frontend origin, and the required database/JWT settings in Render's environment configuration. Production CORS configuration rejects localhost origins. Payment environment settings are needed only when enabling Razorpay test-mode checkout. See [unfazed-backend/DEPLOYMENT.md](unfazed-backend/DEPLOYMENT.md) for the origin requirements.

## Security and privacy

- Backend routes use JWT authentication and therapist/client ownership checks where applicable; chat access uses scoped tokens and verifies conversation membership.
- Password hashes, intake token hashes, and chat renewal token hashes are stored as hashes or excluded from normal model selection/serialization.
- Public profile metadata uses an explicit field allowlist. HTML metadata values are escaped, and profile image URLs are restricted to safe HTTPS URLs.
- Clinical notes are associated with the therapist and client; notes are private by default, with sharing represented explicitly and gated by tier entitlement.
- Intake links expire, and payment webhook/signature checks protect payment state transitions. Payment amounts are calculated by the server and stored as integer paise.
- CORS origins are explicitly configured; production requires a public HTTPS frontend origin.
- Do not use real client or clinical information in development, tests, issue reports, or shared logs. Do not commit `.env` files. Treat deployment environment values and database backups as sensitive.
- The repository does not claim a healthcare privacy/regulatory certification. Operators remain responsible for assessing applicable law, consent, retention, access, encryption, hosting, and incident-response requirements before using real clinical data.

## Limitations and future enhancements

### Current limitations

- Razorpay checkout is restricted to test mode. Platform-fee splitting, automatic refunds/cancellations, and GST calculation are not implemented.
- WhatsApp notifications use a local stub that records/logs intent; delivery through WhatsApp or another external messaging provider is not configured.
- Subscription tiers enforce feature and usage entitlements, but recurring subscription billing is not implemented.
- Paid package entitlements require MongoDB transaction support for atomic updates.

### Potential future enhancements

- Integrate a production-ready messaging provider with delivery tracking and configurable templates.
- Add subscription purchase, renewal, cancellation, and billing lifecycle management.
- Add production payment settlement/refund support and complete tax calculation/invoice workflows where legally appropriate.
- Expand operational observability, accessibility review, and privacy/security assurance as the product matures.

These items are future work and are not presented as existing functionality.

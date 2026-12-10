# Marhaba API

Express + TypeScript API backed by Prisma 7 and SQLite. All routes are under `/api/v1` except `/health`.

## Local setup

1. Copy `.env.example` to `.env`.
2. Run `npm install`.
3. Run `npm run db:generate`.
4. Run `npm run db:migrate` to apply the checked-in SQL migrations to the local SQLite file.
5. Run `npm run db:seed`.
6. Run `npm run dev`.

The API listens on port 4000. Configure `VITE_API_URL` in the frontend if the API runs elsewhere.

## Demo accounts

All accounts use the demo-only password `MarhabaDemo2026!`:

| Role | Email |
| --- | --- |
| Admin | `admin@marhaba.demo` |
| Owner | `owner@marhaba.demo` |
| Reception | `reception@marhaba.demo` |
| F&B | `fnb@marhaba.demo` |
| Guest | `guest@marhaba.demo` |

These accounts and credentials are for local demonstrations only. Replace or disable them before deployment. New guest email verification returns a development OTP only while `MOCK_DELIVERY=true`. Payment routes create a clearly identified mock sandbox payment; no card data is accepted or stored.

## Main routes

- `POST /api/v1/auth/login`, `POST /api/v1/guest/register`, `POST /api/v1/guest/verify`
- `GET /api/v1/lounges`, `GET /api/v1/availability?loungeId=...&startAt=...&guests=...`
- `POST /api/v1/reservations`, `POST /api/v1/reservations/:id/pay`
- Staff: `GET /api/v1/reservations`, `POST /api/v1/reservations/:id/approve|check-in|check-out`
- Staff: `GET /api/v1/tables`, `POST /api/v1/tables/:id/status`, `POST /api/v1/service-requests/:id/status`

`Owner` and `F&B` API access is restricted to their assigned lounge. Reservation approval requires paid status; staff check-in and check-out transitions are validated and audited. Provider integrations, production secrets, real OTP delivery, tax/refund rules, and production database operations still need deployment decisions.

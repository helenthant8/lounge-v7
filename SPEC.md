# LoungeV7 — Product Specification

## 1. Product summary

LoungeV7 manages lounge discovery, guest registration, access packages, reservations, payments, table assignments, and lounge service across Dubai International Airport Terminals 1, 2, and 3. Guests can open a lounge page from a scan code, register, and request or make a reservation. Staff use the portal to manage availability and the guest visit from arrival through table reset.

The initial delivery is a responsive web application. The mobile project folder is reserved for a later phase.

## 2. Goals

- Show lounge and table availability by terminal and time.
- Let guests register from a lounge QR/scan code, verify contact details, view package details, and reserve access.
- Give reception a live view of reservations, payments, check-ins, and table assignments.
- Let F&B staff track service requests and mark tables as needing cleaning or ready for the next guest.
- Give administrators and owners tools to manage locations, packages, staff access, and operational settings.
- Send email and SMS notifications, with one-time passcode (OTP) verification for guest contact details.

## 3. Project layout and stack

Keep three separate top-level project folders:

    frontend/   React + Vite + TypeScript; shadcn/ui using preset b44ZgXi0O
    backend/    API and data layer (stack decision below)
    mobile/     Reserved for a later mobile application; no mobile app in the initial release

### Backend stack decision (open)

The requested combination “Python, Express, SQLite, Prisma ORM 7” needs a decision: Express and Prisma are part of the JavaScript/TypeScript ecosystem, while Prisma 7 does not provide a Python ORM client. Recommended initial stack: **Node.js + TypeScript + Express + Prisma 7 + SQLite**. Python can be introduced later as a separate service if there is a defined use case. Confirm whether this recommendation is acceptable before implementation.

SQLite is suitable for local development and demo data. Before multi-instance production deployment, review the database choice and operational backup/concurrency requirements.

## 4. Roles and access

Role-based permissions apply to both UI routes and API operations.

| Role | Main capabilities |
|---|---|
| Admin | Manage users and roles, terminals/lounges, packages, pricing, tables, system settings, and view operational reports. |
| Owner | View and manage assigned lounge locations, availability, reservations, packages (subject to admin policy), and operational reports. |
| Reception | Find reservations and guests, confirm payment, check guests in/out, assign or change tables, and manage walk-in bookings. |
| F&B | View assigned tables, record service requests/status, and mark tables as awaiting cleaning or ready. No access to payment or account administration. |
| Guest | Register/sign in, browse lounges and availability, reserve, pay, view booking details, and request available services. |

Seed accounts must be provided for **Admin, Owner, and Guest**. Reception and F&B demo accounts are also recommended because those workflows cannot otherwise be demonstrated. Use clearly documented demo-only credentials, force no real personal data into seeds, and require credentials to be changed or disabled for production.

## 5. Locations and availability

- Support Terminal 1, Terminal 2, and Terminal 3 in Dubai as distinct locations.
- Each terminal can contain one or more lounges. A lounge has a name, description, images (optional), operating hours, capacity, amenities, and status (open/closed/temporarily unavailable).
- Track reservable tables or seating units per lounge. Each has an identifier, seating capacity, status, and optional zone/accessibility metadata.
- Availability is calculated for the requested time window using active reservations and the package duration. Do not offer tables that overlap an active reservation or are unavailable for cleaning/maintenance.
- Reception can create walk-in and reserved bookings, record/confirm payment status, assign a table, and update guest arrival/departure.
- A QR/scan code can identify a terminal, lounge, or campaign entry point. The code opens the relevant public lounge page; it does not itself grant access or confirm payment.

## 6. Package and pricing

Initial package:

- **Four-hour lounge access package**
- **AED 200 per package** (working assumption: per guest, for the full four-hour package; the phrase “200 AED per package” needs confirmation on whether this is per guest or per booking)
- Includes shower access, sleeping-bed access, and VIP room access, subject to capacity and availability.

The package record should support configurable duration, price, currency, included amenities, and availability by lounge. Track actual access start/end times. Define extension, child, tax, cancellation, refund, and VIP-room allocation rules before production launch; these are not specified yet. Avoid promising simultaneous access to capacity-limited amenities when they are unavailable.

## 7. Guest journey

1. Guest scans a lounge QR code and lands on the matching public lounge page.
2. Guest browses terminals/lounges, amenities, package details, price, and available booking windows.
3. Guest registers with name, email, and mobile number, accepts the privacy/booking terms, and verifies email and/or mobile by OTP.
4. Guest selects the package, date/time, number of guests, and submits a reservation.
5. Guest completes payment through the configured payment provider. Booking status reflects payment confirmation; never store raw card details.
6. Guest receives a booking confirmation and reservation reference/QR code. The guest can view booking status and instructions.
7. Reception verifies the booking/payment on arrival, assigns or confirms a table, checks the guest in, and records check-out.

The initial release may use a payment-provider sandbox or an explicitly labelled manual payment confirmation flow. Production payment processing requires a provider integration decision.

## 8. Staff workflows

### Reception

- View reservations by terminal, lounge, date, and status.
- Search by reservation reference, guest name, email, or mobile.
- Create a walk-in/reserved booking, record payment method/reference and status, and assign an available table.
- Change table assignments while preserving an audit trail.
- Check guests in and out; show package access expiry.
- See unavailable, occupied, reserved, needs-cleaning, and ready tables distinctly.

### F&B and table turnover

- View assigned lounge tables and current occupancy.
- Record/advance service requests (for example, received, in progress, served, cancelled).
- Mark a table “needs cleaning” after departure and “ready” when cleaning is complete.
- A table marked occupied, reserved, cleaning, or maintenance is excluded from availability as appropriate.
- Record who changed table/service status and when.

## 9. Notifications and OTP

- Support email and SMS notifications through provider adapters so vendors can be configured without changing booking logic.
- Send OTPs for contact verification and relevant account security actions. OTPs expire, are single-use, rate-limited, and stored only as a secure hash where practical.
- Send reservation-created, payment-confirmed, booking-changed/cancelled, and visit reminder notifications as configured.
- Record delivery status and provider error details without logging OTP values or sensitive payment data.
- Provide a development mode that logs delivery to a local mock inbox/outbox instead of sending real messages.
- “Approved” is interpreted as the guest’s contact/booking being verified and eligible to proceed. If it means staff approval before a reservation is confirmed, define that as a configurable booking approval step.

## 10. Core data entities

- User, Role, GuestProfile, ContactVerification
- Terminal, Lounge, Amenity, Package
- Table (or seating unit), TableStatusHistory
- Reservation, ReservationGuest, TableAssignment, CheckIn/CheckOut
- Payment, PaymentEvent (provider references and status only; no card data)
- ServiceRequest, Notification, AuditLog

Use stable IDs, timestamps, explicit status enums, and soft-delete/archive behavior for operational records where appropriate. Enforce non-overlapping active table assignments transactionally.

## 11. Suggested statuses

- Reservation: draft, pending_verification, pending_payment, confirmed, checked_in, completed, cancelled, no_show, payment_failed.
- Payment: unpaid, pending, paid, failed, refunded, partially_refunded.
- Table: available, reserved, occupied, needs_cleaning, cleaning, maintenance.
- Service request: received, in_progress, served, cancelled.

Status transitions should be validated server-side and logged with actor and timestamp.

## 12. Initial screens

### Public/guest frontend

- Public terminal and lounge directory, with QR entry context
- Lounge details, amenities, package and availability selection
- Registration/sign-in, OTP verification, booking and payment flow
- Booking confirmation and guest booking history/details

### Staff frontend

- Role-aware dashboard and terminal/lounge selector
- Reservation list and reservation detail
- Table availability/assignment board
- Guest check-in/check-out workflow
- F&B service request and cleaning/ready workflow
- Admin/owner management for terminals, lounges, packages, users, and reports

Build responsive layouts, accessible forms and status indicators, and clear loading, empty, and error states. Use the specified shadcn/ui preset as the styling baseline.

## 13. API and non-functional requirements

- Provide a versioned REST API (for example, /api/v1) with request validation and consistent error responses.
- Authenticate users securely; authorize every protected operation by role and assigned location.
- Use secure password hashing, session/token expiry, OTP throttling, and audit logs for payment, reservation, table, and role changes.
- Store times consistently (UTC) and render in the lounge’s local timezone.
- Keep secrets in environment configuration, provide .env.example, and never commit real credentials.
- Include schema migrations, deterministic seed data, and setup instructions.
- Keep guest-facing pages usable on mobile browsers even though a dedicated mobile project is deferred.
- Do not expose another guest’s personal or booking information through public QR routes.

## 14. Seed/demo data

Seed a small, repeatable demo dataset:

- Three terminals (T1, T2, T3) and at least one lounge per terminal.
- Several tables per lounge across available, reserved, occupied, needs-cleaning, and maintenance states.
- The four-hour AED 200 package and included amenities.
- Sample bookings covering pending payment, confirmed, checked-in, and completed states.
- Demo users for Admin, Owner, Guest, Reception, and F&B, with assigned locations and documented demo-only passwords.
- Sample service requests and table status history so staff screens are populated on first launch.

Seed data must be safe to rerun (upsert or resettable development seed) and clearly separated from production data.

## 15. Acceptance criteria for initial web release

- A guest can scan/open a lounge QR URL, register, complete OTP verification in development mode, see package details, and create a booking.
- Availability responds to booking duration, guest count, existing reservations, and table operational status.
- Reception can find a booking, record/confirm payment state, assign a table, and check a guest in/out.
- F&B can update a service request and move a departed table through cleaning to ready; the availability view reflects each change.
- Admin and Owner views enforce their access scopes; Guest cannot access staff operations.
- Demo accounts and useful seed records make all primary role flows inspectable locally.
- The frontend and backend have setup instructions and can be started independently from their project folders.

## 16. Decisions to confirm before implementation

1. Backend: approve **Express + TypeScript + Prisma 7 + SQLite**, or specify how Python should participate.
2. Price: is AED 200 per guest for four hours, or AED 200 for an entire booking/package regardless of guest count?
3. Booking approval: is a paid, OTP-verified reservation automatically confirmed, or must reception/owner approve it?
4. Access to shower, sleeping beds, and VIP rooms: included subject to availability, or guaranteed/reserved resources that need their own inventory and scheduling?
5. Payment provider and SMS/email vendors: choose before production integration; development should use mock adapters.

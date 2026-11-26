# Flexxd Technical Assessment — Pay-Per-Visit Booking API

A lightweight Node.js + Express pay-per-visit fitness booking service using an in-memory store.

See [ASSUMPTIONS.md](./ASSUMPTIONS.md) for the Part 1 assumptions and design choices.

## Quick Start

```bash
npm install
npm start
```

Server starts on `http://localhost:3000` (override with `PORT`).

Run the automated test suite or the end-to-end demo script:

```bash
npm test
npm run demo
```

## Seeded Data

### Users
| ID | Name | Initial Visit Credits |
| --- | --- | --- |
| `user-1` | Alex Rivera | `3` |
| `user-2` | Samira Patel | `0` |

### Venues
| ID | Name | Price Per Visit | Daily Capacity |
| --- | --- | --- | --- |
| `venue-1` | IronPulse Gym | `15` | `10` |
| `venue-2` | ZenFlow Studio | `22` | `2` |

## API Endpoints

### `POST /bookings`
Creates a booking, deducts 1 visit credit from the user, enforces venue daily capacity, and generates a redemption code valid for 10 minutes.

```bash
curl -X POST http://localhost:3000/bookings \
  -H "Content-Type: application/json" \
  -d '{"userId":"user-1","venueId":"venue-1"}'
```

**Responses:**
- `201 Created`: Booking object (`id`, `userId`, `venueId`, `redemptionCode`, `status`, `bookingDate`, `createdAt`, `expiresAt`, `redeemedAt`).
- `400 Bad Request`: Missing/invalid `userId` or `venueId`.
- `404 Not Found`: Unknown user or venue.
- `409 Conflict`: `INSUFFICIENT_CREDITS` or `VENUE_CAPACITY_REACHED`.

### `POST /bookings/redeem`
Marks a booking as redeemed if the code exists, has not been redeemed yet, and has not expired (10-minute TTL).

```bash
curl -X POST http://localhost:3000/bookings/redeem \
  -H "Content-Type: application/json" \
  -d '{"redemptionCode":"FLX-XXXXXX"}'
```

**Responses:**
- `200 OK`: Updated booking with `status: "REDEEMED"` and `redeemedAt` timestamp.
- `400 Bad Request`: Missing/invalid `redemptionCode`.
- `404 Not Found`: Unknown code.
- `409 Conflict`: `ALREADY_REDEEMED`.
- `410 Gone`: `CODE_EXPIRED`.

### `GET /users/:id`
Returns the user's profile, remaining `visitCredits`, and all of their bookings.

```bash
curl http://localhost:3000/users/user-1
```

**Responses:**
- `200 OK`: User object with `bookings` array.
- `404 Not Found`: Unknown user.

---

## Part 3 Walkthrough Notes (For Recording)

### 1. What was built, skipped, and what comes next
- **Built:** All three required endpoints (`POST /bookings`, `POST /bookings/redeem`, `GET /users/:id`), seeded users and venues, daily capacity enforcement, 10-minute redemption code expiry, structured error codes, automated HTTP tests (`node --test`), and an executable demo script.
- **Skipped for scope:** Database persistence, authentication/authorization, booking cancellation with credit refunds, and venue-facing lookup endpoints.
- **Next:** Move storage to PostgreSQL with row-level transactions, add JWT auth separating member accounts from venue staff accounts, add a cancellation/expiry-refund policy, and add request logging with correlation IDs.

### 2. Investigating the 6 PM "Redeemed but No Walk-In" Scenario
- **Using only what was built today:**
  - Look up the user via `GET /users/:id` (if we know the user) or inspect the booking in our in-memory store to check `createdAt`, `expiresAt`, `redeemedAt`, `venueId`, and `userId`.
  - Because `POST /bookings/redeem` currently requires **only** the `redemptionCode` and has **no authentication or venue-staff verification**, anyone who knew or guessed the code—including the user themselves testing or accidentally hitting redeem from their phone, or an automated script/staff click at another desk—could call `POST /bookings/redeem` remotely without walking into the gym.
  - Also check if `redeemedAt` happened within seconds of `createdAt` (suggesting accidental self-redemption right after booking) vs. near 6 PM, and confirm `venueId` matches the complaining gym (maybe the user redeemed at the wrong branch or had multiple bookings).
- **What to add so it can't happen again:**
  1. **Venue-scoped authentication & authorization:** Only an authenticated staff/check-in terminal account tied to `booking.venueId` can call `POST /bookings/redeem` (rejecting members from redeeming their own codes and rejecting other gyms from redeeming another gym's code).
  2. **Audit log on every redemption:** Record `redeemedByStaffId`, `terminalId` / `ipAddress`, `userAgent`, and `venueConfirmed: true` so every check-in has a verifiable trail.
  3. **In-person check-in verification:** Generate a short-lived QR code scanned by the front desk tablet (or require the front desk to enter/confirm a rotating venue PIN or geofence/BLE check-in) rather than a raw API call with only a code string.

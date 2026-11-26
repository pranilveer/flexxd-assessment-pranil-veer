const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createApp } = require("../src/app");
const { createStore } = require("../src/store");
const { REDEMPTION_TTL_MS } = require("../src/services/bookingService");

async function withServer(options, fn) {
  const store = createStore(options);
  const app = createApp({ store });
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function request(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  try {
    await fn({ request, store, baseUrl });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("Flexxd Pay-Per-Visit Booking API", () => {
  it("creates a booking, deducts 1 credit, and returns booking with 10-min expiry", async () => {
    const fixedNow = Date.parse("2026-11-26T18:00:00.000Z");

    await withServer({ now: () => fixedNow }, async ({ request }) => {
      const { status, data } = await request("POST", "/bookings", {
        userId: "user-1",
        venueId: "venue-1",
      });

      assert.equal(status, 201);
      assert.equal(data.userId, "user-1");
      assert.equal(data.venueId, "venue-1");
      assert.equal(data.status, "BOOKED");
      assert.match(data.redemptionCode, /^FLX-[A-Z2-9]{6}$/);
      assert.equal(data.createdAt, "2026-11-26T18:00:00.000Z");
      assert.equal(data.expiresAt, "2026-11-26T18:10:00.000Z");
      assert.equal(data.redeemedAt, null);

      const userRes = await request("GET", "/users/user-1");
      assert.equal(userRes.status, 200);
      assert.equal(userRes.data.visitCredits, 2);
      assert.equal(userRes.data.bookings.length, 1);
      assert.equal(userRes.data.bookings[0].id, data.id);
    });
  });

  it("rejects booking when user has no credits", async () => {
    await withServer({}, async ({ request }) => {
      const { status, data } = await request("POST", "/bookings", {
        userId: "user-2",
        venueId: "venue-1",
      });

      assert.equal(status, 409);
      assert.equal(data.error, "INSUFFICIENT_CREDITS");
    });
  });

  it("returns 404 for unknown user or venue and 400 for missing fields", async () => {
    await withServer({}, async ({ request }) => {
      const missingFields = await request("POST", "/bookings", { userId: "user-1" });
      assert.equal(missingFields.status, 400);
      assert.equal(missingFields.data.error, "INVALID_VENUE_ID");

      const unknownUser = await request("POST", "/bookings", {
        userId: "user-999",
        venueId: "venue-1",
      });
      assert.equal(unknownUser.status, 404);
      assert.equal(unknownUser.data.error, "USER_NOT_FOUND");

      const unknownVenue = await request("POST", "/bookings", {
        userId: "user-1",
        venueId: "venue-999",
      });
      assert.equal(unknownVenue.status, 404);
      assert.equal(unknownVenue.data.error, "VENUE_NOT_FOUND");
    });
  });

  it("enforces venue daily capacity without deducting credits on rejection", async () => {
    await withServer({}, async ({ request }) => {
      // venue-2 has dailyCapacity: 2; user-1 starts with 3 credits
      const b1 = await request("POST", "/bookings", { userId: "user-1", venueId: "venue-2" });
      const b2 = await request("POST", "/bookings", { userId: "user-1", venueId: "venue-2" });
      const b3 = await request("POST", "/bookings", { userId: "user-1", venueId: "venue-2" });

      assert.equal(b1.status, 201);
      assert.equal(b2.status, 201);
      assert.equal(b3.status, 409);
      assert.equal(b3.data.error, "VENUE_CAPACITY_REACHED");

      const userRes = await request("GET", "/users/user-1");
      assert.equal(userRes.data.visitCredits, 1);
    });
  });

  it("redeems a valid code once and rejects duplicate or unknown codes", async () => {
    await withServer({}, async ({ request }) => {
      const bookingRes = await request("POST", "/bookings", {
        userId: "user-1",
        venueId: "venue-1",
      });
      const code = bookingRes.data.redemptionCode;

      const redeemRes = await request("POST", "/bookings/redeem", {
        redemptionCode: ` ${code.toLowerCase()} `,
      });
      assert.equal(redeemRes.status, 200);
      assert.equal(redeemRes.data.status, "REDEEMED");
      assert.ok(redeemRes.data.redeemedAt);

      const secondRedeem = await request("POST", "/bookings/redeem", {
        redemptionCode: code,
      });
      assert.equal(secondRedeem.status, 409);
      assert.equal(secondRedeem.data.error, "ALREADY_REDEEMED");

      const unknownRedeem = await request("POST", "/bookings/redeem", {
        redemptionCode: "FLX-000000",
      });
      assert.equal(unknownRedeem.status, 404);
      assert.equal(unknownRedeem.data.error, "BOOKING_NOT_FOUND");
    });
  });

  it("rejects redemption codes older than 10 minutes", async () => {
    let currentTime = Date.parse("2026-11-26T18:00:00.000Z");

    await withServer({ now: () => currentTime }, async ({ request }) => {
      const bookingRes = await request("POST", "/bookings", {
        userId: "user-1",
        venueId: "venue-2",
      });
      assert.equal(bookingRes.status, 201);

      // Advance clock past the 10-minute window
      currentTime += REDEMPTION_TTL_MS + 1000;

      const redeemRes = await request("POST", "/bookings/redeem", {
        redemptionCode: bookingRes.data.redemptionCode,
      });
      assert.equal(redeemRes.status, 410);
      assert.equal(redeemRes.data.error, "CODE_EXPIRED");
    });
  });

  it("returns 404 when fetching a non-existent user", async () => {
    await withServer({}, async ({ request }) => {
      const res = await request("GET", "/users/missing-user");
      assert.equal(res.status, 404);
      assert.equal(res.data.error, "USER_NOT_FOUND");
    });
  });
});

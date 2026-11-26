const crypto = require("node:crypto");
const { AppError } = require("../errors");

const REDEMPTION_TTL_MS = 10 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function toUtcDateString(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function generateBookingId() {
  return `bkg_${crypto.randomUUID().slice(0, 8)}`;
}

function generateRedemptionCode(bookingsByCode) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let suffix = "";
    for (let i = 0; i < 6; i += 1) {
      suffix += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    const code = `FLX-${suffix}`;
    if (!bookingsByCode.has(code)) {
      return code;
    }
  }
  throw new AppError(500, "CODE_GENERATION_FAILED", "Could not generate unique redemption code.");
}

function formatBooking(booking) {
  return {
    id: booking.id,
    userId: booking.userId,
    venueId: booking.venueId,
    redemptionCode: booking.redemptionCode,
    status: booking.status,
    bookingDate: booking.bookingDate,
    createdAt: booking.createdAt,
    expiresAt: booking.expiresAt,
    redeemedAt: booking.redeemedAt,
  };
}

function countActiveBookingsForVenueOnDate(store, venueId, dateStr, nowMs) {
  let count = 0;
  for (const booking of store.bookings.values()) {
    if (booking.venueId !== venueId || booking.bookingDate !== dateStr) {
      continue;
    }
    const isStillValid =
      booking.status === "REDEEMED" ||
      (booking.status === "BOOKED" && nowMs <= booking.expiresAtMs);
    if (isStillValid) {
      count += 1;
    }
  }
  return count;
}

function createBookingService(store) {
  function createBooking({ userId, venueId }) {
    if (typeof userId !== "string" || !userId.trim()) {
      throw new AppError(400, "INVALID_USER_ID", "userId is required and must be a non-empty string.");
    }
    if (typeof venueId !== "string" || !venueId.trim()) {
      throw new AppError(400, "INVALID_VENUE_ID", "venueId is required and must be a non-empty string.");
    }

    const user = store.users.get(userId.trim());
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", `User '${userId.trim()}' does not exist.`);
    }

    const venue = store.venues.get(venueId.trim());
    if (!venue) {
      throw new AppError(404, "VENUE_NOT_FOUND", `Venue '${venueId.trim()}' does not exist.`);
    }

    if (user.visitCredits < 1) {
      throw new AppError(
        409,
        "INSUFFICIENT_CREDITS",
        `User '${user.id}' has 0 visit credits remaining.`
      );
    }

    const nowMs = store.now();
    const bookingDate = toUtcDateString(nowMs);
    const activeToday = countActiveBookingsForVenueOnDate(store, venue.id, bookingDate, nowMs);
    if (activeToday >= venue.dailyCapacity) {
      throw new AppError(
        409,
        "VENUE_CAPACITY_REACHED",
        `Venue '${venue.id}' has reached its daily capacity of ${venue.dailyCapacity} for ${bookingDate}.`
      );
    }

    // Deduct credit and persist booking synchronously to keep in-memory state consistent.
    user.visitCredits -= 1;

    const expiresAtMs = nowMs + REDEMPTION_TTL_MS;
    const booking = {
      id: generateBookingId(),
      userId: user.id,
      venueId: venue.id,
      redemptionCode: generateRedemptionCode(store.bookingsByCode),
      status: "BOOKED",
      bookingDate,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      redeemedAt: null,
    };

    store.bookings.set(booking.id, booking);
    store.bookingsByCode.set(booking.redemptionCode, booking);

    return formatBooking(booking);
  }

  function redeemBooking({ redemptionCode }) {
    if (typeof redemptionCode !== "string" || !redemptionCode.trim()) {
      throw new AppError(
        400,
        "INVALID_REDEMPTION_CODE",
        "redemptionCode is required and must be a non-empty string."
      );
    }

    const normalizedCode = redemptionCode.trim().toUpperCase();
    const booking = store.bookingsByCode.get(normalizedCode);
    if (!booking) {
      throw new AppError(
        404,
        "BOOKING_NOT_FOUND",
        `Redemption code '${normalizedCode}' does not exist.`
      );
    }

    if (booking.status === "REDEEMED") {
      throw new AppError(
        409,
        "ALREADY_REDEEMED",
        `Redemption code '${normalizedCode}' was already redeemed at ${booking.redeemedAt}.`
      );
    }

    const nowMs = store.now();
    if (nowMs > booking.expiresAtMs) {
      throw new AppError(
        410,
        "CODE_EXPIRED",
        `Redemption code '${normalizedCode}' expired at ${booking.expiresAt}.`
      );
    }

    booking.status = "REDEEMED";
    booking.redeemedAt = new Date(nowMs).toISOString();

    return formatBooking(booking);
  }

  function getUserWithBookings(userId) {
    if (typeof userId !== "string" || !userId.trim()) {
      throw new AppError(400, "INVALID_USER_ID", "userId is required.");
    }

    const user = store.users.get(userId.trim());
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", `User '${userId.trim()}' does not exist.`);
    }

    const bookings = [];
    for (const booking of store.bookings.values()) {
      if (booking.userId === user.id) {
        bookings.push(formatBooking(booking));
      }
    }

    return {
      id: user.id,
      name: user.name,
      visitCredits: user.visitCredits,
      bookings,
    };
  }

  return {
    createBooking,
    redeemBooking,
    getUserWithBookings,
  };
}

module.exports = {
  REDEMPTION_TTL_MS,
  createBookingService,
};

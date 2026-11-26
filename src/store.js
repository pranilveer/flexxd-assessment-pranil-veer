/**
 * Creates a fresh in-memory store pre-seeded with two users and two venues.
 * Accepts an injectable clock (`now`) so expiry logic can be tested deterministically.
 */
function createStore({ now = () => Date.now() } = {}) {
  const users = new Map([
    ["user-1", { id: "user-1", name: "Alex Rivera", visitCredits: 3 }],
    ["user-2", { id: "user-2", name: "Samira Patel", visitCredits: 0 }],
  ]);

  const venues = new Map([
    [
      "venue-1",
      {
        id: "venue-1",
        name: "IronPulse Gym",
        pricePerVisit: 15,
        dailyCapacity: 10,
      },
    ],
    [
      "venue-2",
      {
        id: "venue-2",
        name: "ZenFlow Studio",
        pricePerVisit: 22,
        dailyCapacity: 2,
      },
    ],
  ]);

  const bookings = new Map();
  const bookingsByCode = new Map();

  return {
    now,
    users,
    venues,
    bookings,
    bookingsByCode,
  };
}

module.exports = { createStore };

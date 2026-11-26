const express = require("express");
const { AppError } = require("./errors");
const { createStore } = require("./store");
const { createBookingService } = require("./services/bookingService");

function createApp({ store = createStore() } = {}) {
  const app = express();
  const bookingService = createBookingService(store);

  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/bookings", (req, res, next) => {
    try {
      const { userId, venueId } = req.body || {};
      const booking = bookingService.createBooking({ userId, venueId });
      res.status(201).json(booking);
    } catch (err) {
      next(err);
    }
  });

  app.post("/bookings/redeem", (req, res, next) => {
    try {
      const { redemptionCode } = req.body || {};
      const booking = bookingService.redeemBooking({ redemptionCode });
      res.status(200).json(booking);
    } catch (err) {
      next(err);
    }
  });

  app.get("/users/:id", (req, res, next) => {
    try {
      const user = bookingService.getUserWithBookings(req.params.id);
      res.status(200).json(user);
    } catch (err) {
      next(err);
    }
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({
        error: "INVALID_JSON",
        message: "Request body contains malformed JSON.",
      });
    }

    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
    }

    console.error("Unexpected error:", err);
    return res.status(500).json({
      error: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    });
  });

  return app;
}

module.exports = { createApp };

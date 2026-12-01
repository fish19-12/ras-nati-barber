const express = require("express");
const router = express.Router();
const {
  createBooking,
  getBookings,
  uploadBookingPhoto,
  deleteBooking, // ← add this
  confirmBookingEmailAction,
} = require("../controllers/bookingController");

// Confirm an email action on GET, and apply it only after the form is submitted.
router.get("/email-action", confirmBookingEmailAction);
router.post("/email-action", confirmBookingEmailAction);

// POST booking with photo upload
router.post("/", uploadBookingPhoto, createBooking);

// GET all bookings
router.get("/", getBookings);

// DELETE booking by ID
router.delete("/:id", deleteBooking);

module.exports = router;

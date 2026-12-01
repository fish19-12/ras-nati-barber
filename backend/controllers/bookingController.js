const Booking = require("../models/Booking");
const multer = require("multer");
const { storage, cloudinary } = require("../config/cloudinary");
const {
  sendBookingNotification,
  verifyBookingActionToken,
} = require("../services/bookingEmail");
const UnavailableSlot = require("../models/UnavailableSlot");

// ========================================
// 🔔 STORE LAST NOTIFIED BOOKINGS
// ========================================
global.latestBookings = global.latestBookings || [];

// ========================================
// MULTER SETUP
// ========================================
const upload = multer({
  storage,

  limits: {
    fileSize: 2 * 1024 * 1024,
  },

  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image files are allowed!"));
    }

    cb(null, true);
  },
});

// ========================================
// UPLOAD MIDDLEWARE
// ========================================
exports.uploadBookingPhoto = upload.single("paymentPhoto");

async function deleteBookingPhoto(booking) {
  if (
    !booking.paymentPhotoUrl ||
    !booking.paymentPhotoUrl.includes("res.cloudinary.com")
  ) {
    return;
  }

  const imagePath = new URL(booking.paymentPhotoUrl).pathname;
  const uploadIndex = imagePath.indexOf("/upload/");

  if (uploadIndex === -1) {
    return;
  }

  const pathParts = imagePath.slice(uploadIndex + "/upload/".length).split("/");
  const versionIndex = pathParts.findIndex((part) => /^v\d+$/.test(part));
  const publicIdParts =
    versionIndex === -1 ? pathParts : pathParts.slice(versionIndex + 1);
  const lastPart = publicIdParts.pop();

  if (!lastPart) {
    return;
  }

  publicIdParts.push(lastPart.replace(/\.[^.]+$/, ""));

  try {
    await cloudinary.uploader.destroy(publicIdParts.join("/"));
  } catch (error) {
    console.error("Cloudinary deletion failed:", error.message);
  }
}

// ========================================
// CREATE BOOKING
// ========================================
exports.createBooking = async (req, res) => {
  try {
    let photoUrl = "";

    // ========================================
    // HANDLE IMAGE
    // ========================================
    if (req.file && req.file.path) {
      photoUrl = req.file.path;
    }

    // ========================================
    // HANDLE SERVICES
    // ========================================
    if (!req.body.name || !req.body.phone || !req.body.date || !req.body.time) {
      return res.status(400).json({
        success: false,
        message: "Please fill all required fields.",
      });
    }
    let services = [];

    if (req.body.service) {
      if (Array.isArray(req.body.service)) {
        services = req.body.service;
      } else {
        services = req.body.service.split(",").map((s) => s.trim());
      }
    }

    // ========================================
    // FORMAT DATE
    // ========================================
    const bookingDate = new Date(req.body.date);

    bookingDate.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (bookingDate < today) {
      return res.status(400).json({
        success: false,
        message: "You cannot book a past date.",
      });
    }

    const outdoorBooking = services.includes("Outdoor");
    const cityToCityBooking = services.includes("City To City");
    const minimumBookingDays = outdoorBooking ? 4 : cityToCityBooking ? 7 : 0;
    const earliestBookingDate = new Date(today);
    earliestBookingDate.setDate(
      earliestBookingDate.getDate() + minimumBookingDays,
    );

    if (bookingDate < earliestBookingDate) {
      return res.status(400).json({
        success: false,
        message: outdoorBooking
          ? "Outdoor appointments must be booked at least 4 days in advance."
          : "City-to-city appointments must be booked at least 1 week in advance.",
      });
    }

    if (cityToCityBooking) {
      const cityNeedDate = new Date(`${req.body.cityNeedDate}T00:00:00`);
      cityNeedDate.setHours(0, 0, 0, 0);
      const earliestCityDate = new Date(today);
      earliestCityDate.setDate(earliestCityDate.getDate() + 7);

      if (
        !req.body.cityNeedDate ||
        Number.isNaN(cityNeedDate.getTime()) ||
        cityNeedDate < earliestCityDate
      ) {
        return res.status(400).json({
          success: false,
          message:
            "City-to-city service dates must be at least 1 week in advance.",
        });
      }
    }

    // ========================================
    // CHECK BLOCKED SLOT
    // ========================================
    const blockedSlot = await UnavailableSlot.findOne({
      date: bookingDate,
      time: req.body.time,
    }).lean();

    if (blockedSlot) {
      return res.status(400).json({
        success: false,
        message: "This time is unavailable. Please choose another time.",
      });
    }
    // ========================================
    // CHECK EXISTING BOOKING
    // ========================================
    const existingBooking = await Booking.findOne({
      date: bookingDate,

      time: req.body.time,
    }).lean();

    if (existingBooking) {
      return res.status(400).json({
        success: false,

        message: "This date and time is already taken by another customer.",
      });
    }

    // ========================================
    // CREATE BOOKING
    // ========================================
    const booking = await Booking.create({
      name: req.body.name,

      phone: req.body.phone,

      services,

      date: bookingDate,

      time: req.body.time,

      paymentPhotoUrl: photoUrl,

      message: req.body.message || "",

      outdoorAddress: req.body.outdoorAddress || "",

      cityLocation: req.body.cityLocation || "",

      cityNeedDate: req.body.cityNeedDate || "",

      timePeriod: req.body.timePeriod || "",
    });

    // ========================================
    // 🔔 SAVE LIVE NOTIFICATIONS
    // ========================================
    global.latestBookings.unshift({
      _id: booking._id,

      name: booking.name,

      services: booking.services,

      createdAt: booking.createdAt,
    });

    // KEEP ONLY LAST 20
    global.latestBookings = global.latestBookings.slice(0, 20);

    // ========================================
    // 🚀 SEND RESPONSE IMMEDIATELY
    // ========================================
    res.status(201).json({
      success: true,

      message: "Booking created successfully",

      booking,
    });

    // ========================================
    // 📧 SEND EMAIL IN BACKGROUND
    // ========================================
    setImmediate(async () => {
      try {
        const info = await sendBookingNotification(booking);
        console.log("Booking email sent successfully:", info.id);
      } catch (emailError) {
        console.error("Booking email send failed:", emailError.message);
      }
    });
  } catch (error) {
    console.error("❌ Create booking error:", error.message);

    // ========================================
    // DUPLICATE ERROR
    // ========================================
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,

        message: "This booking time is already reserved.",
      });
    }

    res.status(500).json({
      success: false,

      message: error.message || "Server error while creating booking",
    });
  }
};

// ========================================
// GET BOOKINGS
// ========================================
exports.getBookings = async (req, res) => {
  try {
    const bookings = await Booking.find()
      .sort({
        createdAt: -1,
      })
      .lean();

    res.status(200).json(bookings);
  } catch (error) {
    console.error("Get bookings error:", error.message);

    res.status(500).json({
      message: error.message,
    });
  }
};

// ========================================
// 🔔 GET LATEST BOOKINGS
// ========================================
exports.getLatestBookings = async (req, res) => {
  try {
    res.status(200).json(global.latestBookings || []);
  } catch (error) {
    console.error("Latest booking error:", error.message);

    res.status(500).json({
      success: false,

      message: "Failed to get latest bookings",
    });
  }
};

// ========================================
// DELETE BOOKING
// ========================================
exports.deleteBooking = async (req, res) => {
  try {
    const { id } = req.params;

    // ========================================
    // VALIDATE ID
    // ========================================
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({
        message: "Invalid booking ID",
      });
    }

    // ========================================
    // FIND BOOKING
    // ========================================
    const booking = await Booking.findById(id);

    if (!booking) {
      return res.status(404).json({
        message: "Booking not found",
      });
    }

    await deleteBookingPhoto(booking);

    // ========================================
    // DELETE BOOKING
    // ========================================
    await Booking.deleteOne({
      _id: id,
    });

    // ========================================
    // REMOVE FROM LIVE CACHE
    // ========================================
    global.latestBookings = global.latestBookings.filter(
      (booking) => booking._id.toString() !== id,
    );

    // ========================================
    // RESPONSE
    // ========================================
    res.json({
      success: true,

      message: "Booking deleted successfully",
    });
  } catch (error) {
    console.error("Delete booking error:", error.message);

    res.status(500).json({
      success: false,

      message: "Server failed to delete booking",
    });
  }
};

function renderEmailActionPage(res, { heading, message, token, action }) {
  const confirmation = token
    ? `
      <form method="post" action="/api/bookings/email-action">
        <input type="hidden" name="token" value="${token}">
        <button type="submit" style="padding:13px 20px;border:0;border-radius:9px;background:#171714;color:#fff;font-size:15px;font-weight:700;cursor:pointer">
          Confirm ${action}
        </button>
      </form>`
    : "";

  res.type("html").send(`<!doctype html>
    <html lang="en">
      <head><meta name="viewport" content="width=device-width, initial-scale=1"><title>${heading} | Nhatty The Barber</title></head>
      <body style="margin:0;padding:40px 16px;background:#f3f1ec;font-family:Arial,Helvetica,sans-serif;color:#24221f">
        <main style="max-width:520px;margin:8vh auto;padding:32px;background:#fff;border:1px solid #e8e3d9;border-radius:16px;text-align:center">
          <p style="margin:0 0 10px;color:#805f1c;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Nhatty The Barber</p>
          <h1 style="margin:0 0 14px;font-size:25px">${heading}</h1>
          <p style="margin:0 0 24px;color:#625d54;line-height:1.6">${message}</p>
          ${confirmation}
        </main>
      </body>
    </html>`);
}

exports.confirmBookingEmailAction = async (req, res) => {
  let token;
  let actionPayload;

  try {
    token = req.method === "GET" ? req.query.token : req.body.token;
    actionPayload = verifyBookingActionToken(token);
  } catch (error) {
    console.error("Invalid booking email action token:", error.message);
    return res.status(400).send("This booking action link is invalid or expired.");
  }

  try {
    const actionLabels = {
      approve: "approve this booking",
      reject: "reject this booking",
      delete: "permanently delete this booking",
    };

    if (req.method === "GET") {
      return renderEmailActionPage(res, {
        heading: "Confirm booking action",
        message: `Select the button below to ${actionLabels[actionPayload.action]}.`,
        token,
        action: actionPayload.action,
      });
    }

    const booking = await Booking.findById(actionPayload.bookingId);

    if (!booking) {
      return res.status(404).send("This booking no longer exists.");
    }

    if (actionPayload.action === "delete") {
      await deleteBookingPhoto(booking);
      await Booking.deleteOne({ _id: booking._id });
      global.latestBookings = (global.latestBookings || []).filter(
        (latestBooking) =>
          latestBooking._id.toString() !== booking._id.toString(),
      );

      return renderEmailActionPage(res, {
        heading: "Booking deleted",
        message: "The booking has been removed.",
      });
    }

    booking.status =
      actionPayload.action === "approve" ? "approved" : "rejected";
    await booking.save();

    return renderEmailActionPage(res, {
      heading: `Booking ${booking.status}`,
      message: `The booking has been ${booking.status}.`,
    });
  } catch (error) {
    console.error("Booking email action failed:", error.message);
    return res.status(500).send("Unable to complete this booking action.");
  }
};

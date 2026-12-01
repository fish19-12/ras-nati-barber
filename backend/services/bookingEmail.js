const jwt = require("jsonwebtoken");

const ADMIN_EMAIL = "fisehalidetu21@gmail.com";
const ACTION_AUDIENCE = "booking-email-action";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

function getActionUrl(bookingId, action) {
  const backendUrl = process.env.BACKEND_URL || process.env.RENDER_EXTERNAL_URL;
  const jwtSecret = process.env.JWT_SECRET;

  if (!backendUrl || !jwtSecret) {
    throw new Error(
      "BACKEND_URL (or RENDER_EXTERNAL_URL) and JWT_SECRET are required for booking email actions",
    );
  }

  const token = jwt.sign(
    { bookingId: bookingId.toString(), action },
    jwtSecret,
    { expiresIn: "7d", audience: ACTION_AUDIENCE },
  );

  return `${backendUrl.replace(/\/+$/, "")}/api/bookings/email-action?token=${encodeURIComponent(token)}`;
}

function createBookingEmailHtml(booking) {
  const actions = [
    { action: "approve", label: "Approve booking", color: "#16864b" },
    { action: "reject", label: "Reject booking", color: "#bd3434" },
    { action: "delete", label: "Delete booking", color: "#30343b" },
  ];
  const actionButtons = actions
    .map(
      ({ action, label, color }) => `
        <a href="${escapeHtml(getActionUrl(booking._id, action))}"
          style="display:inline-block;margin:6px;padding:13px 18px;border-radius:10px;background:${color};color:#fff;font-size:14px;font-weight:700;text-decoration:none">
          ${label}
        </a>`,
    )
    .join("");
  const paymentPhotoUrl = booking.paymentPhotoUrl
    ? escapeHtml(booking.paymentPhotoUrl)
    : "";
  const dashboardUrl = "https://nhatty.vercel.app/admin/dashboard";
  const details = [
    ["Customer", booking.name],
    ["Phone", booking.phone],
    ["Service", booking.services.join(", ") || "Not specified"],
    ["Date", booking.date.toDateString()],
    ["Time", booking.time],
    ["Status", booking.status || "pending"],
    ["Time period", booking.timePeriod || "Not specified"],
    ["Outdoor address", booking.outdoorAddress || "Not applicable"],
    ["City location", booking.cityLocation || "Not applicable"],
    ["City service date", booking.cityNeedDate || "Not applicable"],
    ["Customer message", booking.message || "None"],
  ];
  const detailRows = details
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:11px 12px;border-bottom:1px solid #ece8df;color:#776f62;font-size:13px;width:38%;vertical-align:top">${escapeHtml(label)}</td>
          <td style="padding:11px 12px;border-bottom:1px solid #ece8df;color:#24221f;font-size:14px;font-weight:600;vertical-align:top">${escapeHtml(value)}</td>
        </tr>`,
    )
    .join("");

  return `
    <!doctype html>
    <html lang="en">
      <body style="margin:0;padding:24px 12px;background:#f3f1ec;font-family:Arial,Helvetica,sans-serif;color:#24221f">
        <div style="max-width:680px;margin:0 auto;background:#fff;border:1px solid #e8e3d9;border-radius:18px;overflow:hidden">
          <div style="padding:32px 28px;background:#171714;color:#fff">
            <p style="margin:0 0 10px;color:#d7b66a;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Nhatty The Barber</p>
            <h1 style="margin:0;font-size:27px;line-height:1.25">New booking received</h1>
            <p style="margin:10px 0 0;color:#d4d0c7;font-size:14px">A customer has submitted a booking request. Review the details below.</p>
          </div>
          <div style="padding:26px 28px">
            <h2 style="margin:0 0 14px;font-size:17px">Booking details</h2>
            <table role="presentation" style="width:100%;border-collapse:collapse;background:#fbfaf7;border:1px solid #ece8df;border-radius:12px">
              <tbody>${detailRows}</tbody>
            </table>
            <h2 style="margin:26px 0 12px;font-size:17px">Payment screenshot</h2>
            ${
              paymentPhotoUrl
                ? `<a href="${paymentPhotoUrl}" style="color:#805f1c;font-size:14px;font-weight:700">Open full-size payment screenshot</a>
                  <a href="${paymentPhotoUrl}" style="display:block;margin-top:12px">
                    <img src="${paymentPhotoUrl}" alt="Customer payment screenshot" style="display:block;width:100%;max-width:560px;height:auto;border:1px solid #e8e3d9;border-radius:12px">
                  </a>`
                : `<p style="margin:0;color:#776f62;font-size:14px">No payment screenshot was uploaded.</p>`
            }
            <h2 style="margin:28px 0 8px;font-size:17px">Review this booking</h2>
            <p style="margin:0 0 12px;color:#776f62;font-size:13px;line-height:1.6">Each action opens a confirmation page. The booking will not change until you confirm.</p>
            <div style="margin:0 -6px 12px">${actionButtons}</div>
            <p style="margin:18px 0 0">
              <a href="${escapeHtml(dashboardUrl)}" style="color:#805f1c;font-size:14px;font-weight:700">Open admin dashboard</a>
            </p>
          </div>
          <div style="padding:18px 28px;background:#fbfaf7;border-top:1px solid #ece8df;color:#776f62;font-size:12px;line-height:1.6">
            This notification was sent automatically from the Nhatty The Barber booking website.
          </div>
        </div>
      </body>
    </html>`;
}

function verifyBookingActionToken(token) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is required to verify booking email actions");
  }

  const payload = jwt.verify(token, process.env.JWT_SECRET, {
    audience: ACTION_AUDIENCE,
  });

  if (
    !payload.bookingId ||
    !["approve", "reject", "delete"].includes(payload.action)
  ) {
    throw new Error("Invalid booking email action");
  }

  return payload;
}

async function sendBookingNotification(booking) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !from) {
    throw new Error("RESEND_API_KEY and RESEND_FROM_EMAIL must be configured");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [ADMIN_EMAIL],
      subject: `New booking request - ${booking.name}`,
      html: createBookingEmailHtml(booking),
    }),
  });

  if (!response.ok) {
    const errorDetails = await response.text();
    throw new Error(
      `Resend rejected booking email (${response.status}): ${errorDetails}`,
    );
  }

  return response.json();
}

module.exports = {
  sendBookingNotification,
  verifyBookingActionToken,
};

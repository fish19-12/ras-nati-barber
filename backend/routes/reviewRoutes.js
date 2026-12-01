const express = require("express");
const router = express.Router();
const multer = require("multer");
const { reviewStorage } = require("../config/cloudinary");

const upload = multer({ storage: reviewStorage });

const {
  addReview,
  getReviews,
  updateReview,
  deleteReview,
} = require("../controllers/reviewController");

router.post("/", upload.single("photo"), addReview);
router.get("/", getReviews);
router.put("/:id", upload.single("photo"), updateReview);
router.delete("/:id", deleteReview);

module.exports = router;

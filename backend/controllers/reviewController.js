const Review = require("../models/Review");
const { cloudinary } = require("../config/cloudinary");

async function removeReviewPhoto(publicId, description) {
  if (!publicId) return;

  try {
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error(`${description} cleanup failed:`, error.message);
  }
}

// Add a review
exports.addReview = async (req, res) => {
  try {
    let photoUrl = "";
    let publicId = "";

    if (req.file) {
      photoUrl = req.file.path; // Cloudinary URL
      publicId = req.file.filename; // Cloudinary public_id
    }

    const review = await Review.create({
      name: req.body.name,
      role: req.body.role,
      comment: req.body.comment || req.body.message,
      rating: req.body.rating || 5,
      photoUrl,
      publicId,
    });

    res.status(201).json(review);
  } catch (error) {
    console.error("Add review error:", error.message);
    res.status(400).json({ message: error.message });
  }
};

// Get reviews
exports.getReviews = async (req, res) => {
  try {
    const reviews = await Review.find().sort({ createdAt: -1 });
    res.status(200).json(reviews);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update a review and optionally replace its photo
exports.updateReview = async (req, res) => {
  let uploadedPublicId;

  try {
    const { id } = req.params;

    if (req.file) {
      uploadedPublicId = req.file.filename;
    }

    if (!/^[0-9a-fA-F]{24}$/.test(id)) {
      await removeReviewPhoto(uploadedPublicId, "New review photo");
      return res.status(400).json({ message: "Invalid ID" });
    }

    const review = await Review.findById(id);

    if (!review) {
      await removeReviewPhoto(uploadedPublicId, "New review photo");
      return res.status(404).json({ message: "Review not found" });
    }

    const { name, role, comment, rating } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof role !== "string" ||
      !role.trim() ||
      typeof comment !== "string" ||
      !comment.trim()
    ) {
      await removeReviewPhoto(uploadedPublicId, "New review photo");
      return res.status(400).json({
        message: "Name, role, and review message are required",
      });
    }

    const numericRating = Number(rating);

    if (
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      await removeReviewPhoto(uploadedPublicId, "New review photo");
      return res.status(400).json({ message: "Rating must be from 1 to 5" });
    }

    const previousPublicId = review.publicId;

    review.name = name.trim();
    review.role = role.trim();
    review.comment = comment.trim();
    review.rating = numericRating;

    if (req.file) {
      review.photoUrl = req.file.path;
      review.publicId = req.file.filename;
    }

    await review.save();

    if (req.file) {
      await removeReviewPhoto(previousPublicId, "Old review photo");
    }

    return res.status(200).json(review);
  } catch (error) {
    await removeReviewPhoto(uploadedPublicId, "New review photo");
    console.error("Update review error:", error.message);
    return res.status(500).json({ message: "Failed to update review" });
  }
};

// Delete review
exports.deleteReview = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id.match(/^[0-9a-fA-F]{24}$/))
      return res.status(400).json({ message: "Invalid ID" });

    const review = await Review.findById(id);
    if (!review) return res.status(404).json({ message: "Review not found" });

    if (review.publicId) {
      await cloudinary.uploader.destroy(review.publicId);
    }

    await Review.deleteOne({ _id: id });

    res.json({ message: "Review deleted successfully" });
  } catch (error) {
    console.error("Delete review error:", error);
    res.status(500).json({ message: "Server failed to delete review" });
  }
};

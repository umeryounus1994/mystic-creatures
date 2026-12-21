const path = require("path");

const STATION_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "video/mp4",
]);
const STATION_EXT = new Set([".jpg", ".jpeg", ".png", ".mp4"]);
const IMAGE_MIME = new Set(["image/jpeg", "image/jpg", "image/png"]);
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png"]);
const PDF_MIME = new Set(["application/pdf"]);
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_GROUP_IMAGE_BYTES = 2 * 1024 * 1024;

function extOf(file) {
  return path.extname(file?.originalname || "").toLowerCase();
}

function fileTypeFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  const clean = url.split("?")[0].toLowerCase();
  if (clean.endsWith(".mp4") || clean.endsWith(".mov") || clean.endsWith(".webm")) {
    return "video";
  }
  if (
    clean.endsWith(".jpg") ||
    clean.endsWith(".jpeg") ||
    clean.endsWith(".png") ||
    clean.endsWith(".webp") ||
    clean.endsWith(".gif")
  ) {
    return "image";
  }
  return "image";
}

function isStationMedia(file) {
  const mime = String(file?.mimetype || "").toLowerCase();
  const ext = extOf(file);
  return STATION_MIME.has(mime) || STATION_EXT.has(ext);
}

function isJpegOrPng(file) {
  const mime = String(file?.mimetype || "").toLowerCase();
  const ext = extOf(file);
  return IMAGE_MIME.has(mime) || IMAGE_EXT.has(ext);
}

function isPdf(file) {
  const mime = String(file?.mimetype || "").toLowerCase();
  return PDF_MIME.has(mime) || extOf(file) === ".pdf";
}

function huntMissionFileFilter(req, file, cb) {
  const name = file.fieldname || "";
  if (name === "reward") {
    if (!isPdf(file)) {
      return cb(new Error("Reward file must be a PDF"));
    }
    return cb(null, true);
  }
  if (name === "reward_preview") {
    if (!isJpegOrPng(file)) {
      return cb(new Error("Reward preview must be JPG or PNG"));
    }
    return cb(null, true);
  }
  if (
    name === "treasure_hunt_image" ||
    name === "mission_image" ||
    name === "image"
  ) {
    if (!isJpegOrPng(file)) {
      return cb(new Error("List image must be JPG or PNG"));
    }
    return cb(null, true);
  }
  // Station uploads (option1… used as quiz_file in this codebase)
  if (!isStationMedia(file)) {
    return cb(new Error("Station files must be JPG, PNG or MP4"));
  }
  if (
    String(file.mimetype || "").startsWith("video/") &&
    file.size > MAX_VIDEO_BYTES
  ) {
    return cb(new Error("Video must be at most 100 MB"));
  }
  return cb(null, true);
}

function questFileFilter(req, file, cb) {
  const name = file.fieldname || "";
  if (name === "reward" || name === "reward_file") {
    if (!isPdf(file)) {
      return cb(new Error("Reward file must be a PDF"));
    }
    return cb(null, true);
  }
  if (name === "reward_preview") {
    if (!isJpegOrPng(file)) {
      return cb(new Error("Reward preview must be JPG or PNG"));
    }
    return cb(null, true);
  }
  if (name === "image") {
    if (!isJpegOrPng(file)) {
      return cb(new Error("Group image must be JPG or PNG"));
    }
    return cb(null, true);
  }
  if (!isStationMedia(file) && !isJpegOrPng(file)) {
    return cb(new Error("Quest files must be JPG, PNG or MP4"));
  }
  return cb(null, true);
}

module.exports = {
  fileTypeFromUrl,
  huntMissionFileFilter,
  questFileFilter,
  MAX_VIDEO_BYTES,
  MAX_GROUP_IMAGE_BYTES,
};

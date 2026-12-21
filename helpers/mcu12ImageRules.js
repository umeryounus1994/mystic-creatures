const axios = require("axios");

const MIN_STATION_WIDTH = 1200;
const MIN_GROUP_WIDTH = 1200;
const MIN_GROUP_HEIGHT = 630;
const MAX_FETCH_BYTES = 8 * 1024 * 1024;

function pngSize(buf) {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    return null;
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const size = buf.readUInt16BE(offset + 2);
    if (size < 2) return null;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      return {
        height: buf.readUInt16BE(offset + 5),
        width: buf.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + size;
  }
  return null;
}

function imageSizeFromBuffer(buf) {
  if (!buf || !buf.length) return null;
  return pngSize(buf) || jpegSize(buf);
}

function looksLikeImage(fileOrUrl) {
  if (!fileOrUrl) return false;
  if (typeof fileOrUrl === "string") {
    const clean = fileOrUrl.split("?")[0].toLowerCase();
    return /\.(jpe?g|png)$/.test(clean);
  }
  const mime = String(fileOrUrl.mimetype || "").toLowerCase();
  const name = String(fileOrUrl.originalname || "").toLowerCase();
  return (
    mime === "image/jpeg" ||
    mime === "image/jpg" ||
    mime === "image/png" ||
    /\.(jpe?g|png)$/.test(name)
  );
}

async function fetchBuffer(url) {
  const response = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 15000,
    maxContentLength: MAX_FETCH_BYTES,
    maxBodyLength: MAX_FETCH_BYTES,
    validateStatus: (status) => status >= 200 && status < 300,
  });
  return Buffer.from(response.data);
}

async function dimensionsForUrl(url) {
  const buf = await fetchBuffer(url);
  const size = imageSizeFromBuffer(buf);
  if (!size) {
    const err = new Error("Could not read image size");
    err.statusCode = 400;
    throw err;
  }
  return size;
}

async function assertMinWidthUrl(url, minWidth = MIN_STATION_WIDTH) {
  if (!url || !looksLikeImage(url)) return;
  const size = await dimensionsForUrl(url);
  if (size.width < minWidth) {
    const err = new Error(`Picture must be at least ${minWidth} px wide`);
    err.statusCode = 400;
    throw err;
  }
}

async function assertGroupImageUrl(url) {
  if (!url) return;
  const size = await dimensionsForUrl(url);
  if (size.width < MIN_GROUP_WIDTH || size.height < MIN_GROUP_HEIGHT) {
    const err = new Error(
      `Group image must be at least ${MIN_GROUP_WIDTH} × ${MIN_GROUP_HEIGHT} px`
    );
    err.statusCode = 400;
    throw err;
  }
}

async function assertUploadedStationImages(req) {
  const files = req.files || {};
  const entries = Array.isArray(files)
    ? files.map((file) => [file.fieldname, file])
    : Object.entries(files).flatMap(([field, list]) =>
        (list || []).map((file) => [field, file])
      );
  for (const [field, file] of entries) {
    if (!/^option\d+$/.test(field) && field !== "quest_file") continue;
    if (!looksLikeImage(file) || !file.location) continue;
    await assertMinWidthUrl(file.location);
  }
}

function imageRuleError(res, apiResponse, err) {
  return apiResponse.ErrorResponse(
    res,
    err?.message || "Image does not meet the size rules"
  );
}

module.exports = {
  MIN_STATION_WIDTH,
  MIN_GROUP_WIDTH,
  MIN_GROUP_HEIGHT,
  looksLikeImage,
  imageSizeFromBuffer,
  assertMinWidthUrl,
  assertGroupImageUrl,
  assertUploadedStationImages,
  imageRuleError,
};

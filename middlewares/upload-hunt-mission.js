const aws = require("aws-sdk");
const { v4: uuidv4 } = require("uuid");
const multer = require("multer");
const multerS3 = require("multer-s3");
const { randomNumber } = require("../utils/randomNumber");
const path = require("path");
const handleUploadError = require("./handleUploadError");
const {
  huntMissionFileFilter,
  MAX_VIDEO_BYTES,
} = require("../helpers/mcu12Media");

const spacesEndpoint = new aws.Endpoint(process.env.AWS_END_POINT);
const s3 = new aws.S3({
  endpoint: spacesEndpoint,
});

const upload = multer({
  fileFilter: huntMissionFileFilter,
  limits: { fileSize: MAX_VIDEO_BYTES },
  storage: multerS3({
    s3,
    bucket: "mysticcrts",
    acl: "public-read",
    contentType: multerS3.AUTO_CONTENT_TYPE,
    metadata(req, file, cb) {
      cb(null, { fieldName: file.fieldname });
    },
    key(req, file, cb) {
      const fileExtension = path.extname(file.originalname);
      const fileName = `${uuidv4()}_${randomNumber(6)}${fileExtension}`;
      cb(null, `_${Date.now()}_${fileName}`);
    },
  }),
});

function withUploadErrorHandling(uploadMiddleware) {
  return (req, res, next) => {
    uploadMiddleware(req, res, (err) => {
      if (err) {
        return handleUploadError(err, req, res, next);
      }
      return next();
    });
  };
}

module.exports = {
  upload,
  fields: (fields) => withUploadErrorHandling(upload.fields(fields)),
};

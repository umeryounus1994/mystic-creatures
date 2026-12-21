const express = require("express");
const router = express.Router();
const userController = require("../controllers/user.controller");
const { checkUserAuth } = require("../../../middlewares/authMiddleware");

router.get("/", checkUserAuth, userController.getUserV3);
router.get("/magic_book", checkUserAuth, userController.getMagicBookV3);

module.exports = router;

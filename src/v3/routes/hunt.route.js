const express = require("express");
const router = express.Router();
const huntController = require("../controllers/hunt.controller");
const { checkUserAuth } = require("../../../middlewares/authMiddleware");
const {
  checkAuthOrigins,
} = require("../../../middlewares/authMiddlewareGenericAll");

router.post("/get_all", checkAuthOrigins, huntController.getHuntsV3);
router.post("/start/:id", checkUserAuth, huntController.startHuntV3);
router.get("/start/:id", checkUserAuth, huntController.startHuntV3);
router.post("/unlock_hunt", checkUserAuth, huntController.unlockHuntByQrV3);
router.post("/purchase/:id", checkUserAuth, huntController.purchaseHuntV3);
router.get("/purchase/:id", checkUserAuth, huntController.purchaseHuntV3);
router.get("/detail/:id", checkUserAuth, huntController.getHuntDetailV3);
router.post("/submit/:id", checkUserAuth, huntController.submitHuntAnswerV3);

module.exports = router;

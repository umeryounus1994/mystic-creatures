const express = require("express");
const router = express.Router();
const questController = require("../controllers/quest.controller");
const { checkUserAuth } = require("../../../middlewares/authMiddleware");

router.post("/scan", checkUserAuth, questController.scanQuestV3);
router.post("/check_password", checkUserAuth, questController.checkPasswordV3);
router.post("/unlock", checkUserAuth, questController.unlockQuestV3);
router.post("/complete/:id", checkUserAuth, questController.completeQuestV3);
router.get("/group/:id", checkUserAuth, questController.getGroupV3);
router.post("/group/:id/start", checkUserAuth, questController.startGroupV3);
router.post("/purchase_group", checkUserAuth, questController.purchaseGroupV3);
router.post(
  "/purchase_group/:id",
  checkUserAuth,
  questController.purchaseGroupV3
);

module.exports = router;

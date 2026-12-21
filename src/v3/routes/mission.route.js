const express = require("express");
const router = express.Router();
const missionController = require("../controllers/mission.controller");
const { checkUserAuth } = require("../../../middlewares/authMiddleware");
const {
  checkAuthOrigins,
} = require("../../../middlewares/authMiddlewareGenericAll");

router.post("/get_all", checkAuthOrigins, missionController.getMissionsV3);
router.post("/start/:id", checkUserAuth, missionController.startMissionV3);
router.get("/start/:id", checkUserAuth, missionController.startMissionV3);
router.get("/detail/:id", checkUserAuth, missionController.getMissionDetailV3);
router.post("/submit/:id", checkUserAuth, missionController.submitMissionAnswerV3);

module.exports = router;

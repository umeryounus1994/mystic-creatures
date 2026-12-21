const express = require("express");
const router = express.Router();
const adventureController = require("../controllers/adventure.controller");
const { checkUserAuth } = require("../../../middlewares/authMiddleware");
const {
  checkAuthOrigins,
} = require("../../../middlewares/authMiddlewareGenericAll");

router.get("/meta", checkAuthOrigins, adventureController.getAdventureMeta);

router.post("/map_hunt", checkUserAuth, adventureController.getMapHuntList);

router.get(
  "/stations/:type/:id",
  checkUserAuth,
  adventureController.getStationsV3
);

router.get(
  "/active_group",
  checkUserAuth,
  adventureController.getActiveGroupV3
);

module.exports = router;

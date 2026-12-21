const mongoose = require("mongoose");
const apiResponse = require("../../../helpers/apiResponse");
const logger = require("../../../middlewares/logger");
const UserModel = require("../../v1/models/user.model");
const TransactionModel = require("../../v1/models/transactions.model");
const LevelModel = require("../../v1/models/level.model");
const { listMagicBook } = require("../../../helpers/mcu12MagicBook");

const getUserV3 = async (req, res, next) => {
  try {
    const userId = req.user.id;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return apiResponse.validationErrorWithData(res, "Validation Error");
    }
    const user = await UserModel.findById(userId).select("-password");
    if (!user) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }
    user.password = undefined;
    user.access_token = undefined;
    user.blocked_users = undefined;

    const populateQuery = [
      { path: "quest_id", select: "no_of_xp" },
      { path: "mission_id", select: "no_of_xp" },
      { path: "hunt_id", select: "no_of_xp" },
      { path: "drop_id", select: "no_of_xp" },
      { path: "picture_mystery_id", select: "no_of_xp" },
    ];
    const transactions = await TransactionModel.find({ user_id: userId }).populate(
      populateQuery
    );
    const lastLevel = await LevelModel.findOne({ user_id: userId }).sort({
      created_at: -1,
    });

    const stats = {
      QuestsCompleted: 0,
      HuntsCompleted: 0,
      MissionsCompleted: 0,
      DropsCompleted: 0,
      PictureMysteryCompleted: 0,
      total_xp: 0,
      current_xp: 0,
      current_level: lastLevel?.level || 1,
      xp_needed: 0,
      crypes: user.crypes || 0,
    };
    let dummyTotalXp = 0;
    transactions.forEach((element) => {
      if (element?.quest_id) {
        stats.QuestsCompleted += 1;
        dummyTotalXp += parseInt(element?.quest_id?.no_of_xp, 10) || 0;
      }
      if (element?.mission_id) {
        stats.MissionsCompleted += 1;
        dummyTotalXp += parseInt(element?.mission_id?.no_of_xp, 10) || 0;
      }
      if (element?.hunt_id) {
        stats.HuntsCompleted += 1;
        dummyTotalXp += parseInt(element?.hunt_id?.no_of_xp, 10) || 0;
      }
      if (element?.drop_id) {
        stats.DropsCompleted += 1;
        dummyTotalXp += parseInt(element?.drop_id?.no_of_xp, 10) || 0;
      }
      if (element?.picture_mystery_id) {
        stats.PictureMysteryCompleted += 1;
        dummyTotalXp += parseInt(element?.picture_mystery_id?.no_of_xp, 10) || 0;
      }
    });

    const xpForLevel = (level) => 120 + (level - 1) * 20;
    let computedLevel = 1;
    let remainingXp = dummyTotalXp;
    let xpThreshold = xpForLevel(computedLevel);
    while (remainingXp >= xpThreshold) {
      remainingXp -= xpThreshold;
      computedLevel += 1;
      xpThreshold = xpForLevel(computedLevel);
    }
    const levelBonus = parseInt(user.level_bonus, 10) || 0;
    computedLevel += levelBonus;
    stats.current_level = computedLevel;
    stats.current_xp = remainingXp;
    stats.xp_needed = xpThreshold;
    stats.total_xp = dummyTotalXp;
    stats.level_bonus = levelBonus;
    user.current_level = computedLevel;
    user.current_xp = remainingXp;
    user.crypes = user.crypes || 0;
    user.level_bonus = levelBonus;

    return apiResponse.successResponseWithDataStats(
      res,
      "User Details Fetched",
      user,
      stats
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getMagicBookV3 = async (req, res, next) => {
  try {
    const pages = await listMagicBook(req.user.id);
    return apiResponse.successResponseWithData(res, "Magic book", {
      pages,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

module.exports = {
  getUserV3,
  getMagicBookV3,
};

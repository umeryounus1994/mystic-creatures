const { ObjectId } = require("mongodb");
const apiResponse = require("../../../helpers/apiResponse");
const TreasureHuntModel = require("../../v1/models/treasure.model");
const TreasureHuntQuizModel = require("../../v1/models/treasurequiz.model");
const TreasureHuntQuizOptionModel = require("../../v1/models/treasurequizoption.model");
const UserTreasureHuntModel = require("../../v1/models/usertreasurehunt.model");
const HuntPurchaseModel = require("../../v1/models/huntpurchases.model");
const logger = require("../../../middlewares/logger");
const {
  normalizeLanguage,
  normalizePriceLevel,
  storeProductIdForPriceLevel,
} = require("../../../helpers/mcu10Constants");
const {
  buildHuntMapEntry,
  pauseInProgressAdventures,
} = require("../../../helpers/mcu10MapHunt");
const {
  getHuntStationsWithProgress,
  mythicaFieldsFromCreature,
} = require("../../../helpers/mcu11Stations");
const { enrichMapEntry } = require("./adventure.controller");
const {
  loadHuntQuizzes,
  previousStationsDone,
  huntAllCorrect,
  finalizeAdventureIfReady,
} = require("../../../helpers/mcu12AdventurePlay");

const getHuntsV3 = async (req, res, next) => {
  try {
    if (req.body.latitude === undefined || req.body.longitude === undefined) {
      return apiResponse.ErrorResponse(res, "Lat, Long is required");
    }
    const latitude = Number(req.body.latitude);
    const longitude = Number(req.body.longitude);
    const language = normalizeLanguage(req.body.language || "german");
    const userId = req.user.id;

    const hunts = await TreasureHuntModel.find({ status: "active" }).populate(
      "mythica_ID"
    );
    const items = [];
    for (const hunt of hunts) {
      if (normalizeLanguage(hunt.language) !== language) continue;
      const entry = await buildHuntMapEntry(hunt, userId, latitude, longitude);
      if (entry) items.push(await enrichMapEntry(entry, hunt, "hunt"));
    }
    items.sort((a, b) => a.distance_km - b.distance_km);
    return apiResponse.successResponseWithData(res, "Data Found", {
      count: items.length,
      items,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

async function startPayload(hunt, userId, paused) {
  const stations = await getHuntStationsWithProgress(hunt._id, userId);
  const mythica = mythicaFieldsFromCreature(hunt.mythica_ID);
  return {
    hunt_id: hunt._id,
    type: "treasure_hunt",
    user_status: "inprogress",
    paused,
    paused_hint:
      paused.length > 0
        ? { type: paused[0].type, id: paused[0].id, name: paused[0].name }
        : null,
    stations,
    stations_total: stations.length,
    stations_completed: stations.filter((s) => s.done).length,
    mythica_ID: mythica.mythica_ID,
    creature_name: mythica.creature_name,
    no_of_xp: hunt.no_of_xp || 0,
    no_of_crypes: hunt.no_of_crypes || 0,
  };
}

const startHuntV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const hunt = await TreasureHuntModel.findOne({ _id: new ObjectId(id) }).populate(
      "mythica_ID"
    );
    if (!hunt) {
      return apiResponse.notFoundResponse(res, "Hunt Not found with this ID!");
    }

    if (hunt.premium_hunt) {
      const purchase = await HuntPurchaseModel.findOne({
        user_id: new ObjectId(req.user.id),
        hunt_id: new ObjectId(id),
      });
      if (!purchase) {
        return apiResponse.ErrorResponse(
          res,
          "Purchase required to start this treasure hunt"
        );
      }
    }

    const paused = await pauseInProgressAdventures(req.user.id, {
      exceptHuntId: id,
    });

    let userHunt = await UserTreasureHuntModel.findOne({
      user_id: new ObjectId(req.user.id),
      treasure_hunt_id: new ObjectId(id),
    });

    if (userHunt) {
      if (userHunt.status === "claimed") {
        return apiResponse.ErrorResponse(
          res,
          "This treasure hunt is already completed"
        );
      }
      userHunt.status = "inprogress";
      await userHunt.save();
    } else {
      userHunt = await UserTreasureHuntModel.create({
        user_id: req.user._id || req.user.id,
        treasure_hunt_id: id,
        status: "inprogress",
        quiz_answers: [],
      });
    }

    return apiResponse.successResponseWithData(
      res,
      "Started successfully",
      await startPayload(hunt, req.user.id, paused)
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const purchaseHuntV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const hunt = await TreasureHuntModel.findOne({ _id: new ObjectId(id) });
    if (!hunt) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }
    if (!hunt.premium_hunt) {
      return apiResponse.ErrorResponse(res, "This is not a premium hunt");
    }
    const priceLevel = normalizePriceLevel(hunt.price_level);
    if (!priceLevel) {
      return apiResponse.ErrorResponse(
        res,
        "Hunt has no valid price_level configured"
      );
    }
    const expectedProductId = storeProductIdForPriceLevel(priceLevel);
    const clientProductId = req.body?.store_product_id;
    if (clientProductId && clientProductId !== expectedProductId) {
      return apiResponse.ErrorResponse(
        res,
        "store_product_id does not match hunt price level"
      );
    }

    const existing = await HuntPurchaseModel.findOne({
      user_id: new ObjectId(req.user.id),
      hunt_id: new ObjectId(id),
    });
    if (existing) {
      return apiResponse.successResponseWithData(res, "Already purchased", {
        hunt_id: id,
        already_purchased: true,
        price_level: existing.price_level || priceLevel,
        store_product_id: existing.store_product_id || expectedProductId,
        list_state: "unlocked",
        badge: "unlocked",
        button: "start",
      });
    }

    const created = await HuntPurchaseModel.create({
      user_id: req.user.id,
      hunt_id: id,
      package: hunt.hunt_package || "Bronze",
      price_level: priceLevel,
      store_product_id: expectedProductId,
      purchase_token: req.body?.purchase_token || undefined,
      status: "active",
    });

    const userHunt = await UserTreasureHuntModel.findOne({
      user_id: new ObjectId(req.user.id),
      treasure_hunt_id: new ObjectId(id),
    });
    if (!userHunt) {
      await UserTreasureHuntModel.create({
        user_id: req.user._id || req.user.id,
        treasure_hunt_id: id,
        status: "purchased",
        quiz_answers: [],
      });
    } else if (userHunt.status === "open") {
      userHunt.status = "purchased";
      await userHunt.save();
    }

    return apiResponse.successResponseWithData(res, "Hunt purchased", {
      hunt_id: id,
      already_purchased: false,
      purchase_id: created._id,
      price_level: priceLevel,
      store_product_id: expectedProductId,
      list_state: "unlocked",
      badge: "unlocked",
      button: "start",
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const unlockHuntByQrV3 = async (req, res, next) => {
  try {
    const qr_code = req.body.qr_code;
    if (!qr_code) {
      return apiResponse.notFoundResponse(res, "QR Code Not found!");
    }
    const hunt = await TreasureHuntModel.findOne({ qr_code }).populate("mythica_ID");
    if (!hunt) {
      return apiResponse.notFoundResponse(
        res,
        "Hunt Not found with this QR Code!"
      );
    }
    req.params.id = String(hunt._id);
    return startHuntV3(req, res, next);
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getHuntDetailV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const hunt = await TreasureHuntModel.findOne({ _id: new ObjectId(id) }).populate(
      "mythica_ID"
    );
    if (!hunt) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }
    const quizzes = await loadHuntQuizzes(id);
    const stations = await getHuntStationsWithProgress(id, req.user.id);
    const mythica = mythicaFieldsFromCreature(hunt.mythica_ID);
    return apiResponse.successResponseWithData(res, "Hunt found", {
      id: hunt._id,
      name: hunt.treasure_hunt_title,
      no_of_xp: hunt.no_of_xp,
      no_of_crypes: hunt.no_of_crypes,
      reward_file: hunt.reward_file || null,
      mythica_ID: mythica.mythica_ID,
      creature_name: mythica.creature_name,
      quizzes,
      stations,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const submitHuntAnswerV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const treasure_hunt_quiz_id =
      req.body.treasure_hunt_quiz_id || req.body.station_id;
    const treasure_hunt_quiz_option_id =
      req.body.treasure_hunt_quiz_option_id || req.body.option_id;
    if (!treasure_hunt_quiz_id || !treasure_hunt_quiz_option_id) {
      return apiResponse.ErrorResponse(
        res,
        "Quiz and selected option is required"
      );
    }

    const hunt = await TreasureHuntModel.findOne({
      _id: new ObjectId(id),
    }).populate("mythica_ID");
    if (!hunt) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }

    const userHunt = await UserTreasureHuntModel.findOne({
      user_id: new ObjectId(req.user.id),
      treasure_hunt_id: new ObjectId(id),
    });
    if (!userHunt) {
      return apiResponse.ErrorResponse(
        res,
        "You have to unlock this treasure hunt first"
      );
    }
    if (userHunt.status === "claimed") {
      return apiResponse.ErrorResponse(res, "Treasure hunt already completed");
    }

    const quizzes = await loadHuntQuizzes(id);
    const quiz = await TreasureHuntQuizModel.findOne({
      treasure_hunt_id: new ObjectId(id),
      _id: new ObjectId(treasure_hunt_quiz_id),
    });
    if (!quiz) {
      return apiResponse.ErrorResponse(
        res,
        "No quiz found in this treasure hunt with given id"
      );
    }
    const option = await TreasureHuntQuizOptionModel.findOne({
      treasure_hunt_quiz_id: new ObjectId(treasure_hunt_quiz_id),
      _id: new ObjectId(treasure_hunt_quiz_option_id),
    });
    if (!option) {
      return apiResponse.ErrorResponse(
        res,
        "No Option found in this Quiz with given id"
      );
    }

    const answeredIds = new Set(
      (userHunt.quiz_answers || [])
        .filter((a) => a?.treasure_hunt_quiz_id)
        .map((a) => String(a.treasure_hunt_quiz_id))
    );
    if (!previousStationsDone(quizzes, answeredIds, treasure_hunt_quiz_id)) {
      return apiResponse.ErrorResponse(
        res,
        "Complete the previous station first"
      );
    }

    if (userHunt.status !== "inprogress") {
      userHunt.status = "inprogress";
    }
    await userHunt.updateUserAnswer(
      treasure_hunt_quiz_id,
      treasure_hunt_quiz_option_id
    );

    const refreshed = await UserTreasureHuntModel.findById(userHunt._id);
    const answered = new Set(
      (refreshed.quiz_answers || [])
        .filter((a) => a?.treasure_hunt_quiz_id)
        .map((a) => String(a.treasure_hunt_quiz_id))
    );
    const allCorrect = await huntAllCorrect(refreshed, quizzes);
    const finish = await finalizeAdventureIfReady({
      userId: req.user.id,
      content: hunt,
      kind: "hunt",
      userRecord: refreshed,
      quizzes,
      answeredIds: answered,
      allCorrect,
    });

    const stations = await getHuntStationsWithProgress(id, req.user.id);
    return apiResponse.successResponseWithData(
      res,
      finish.completed ? "Treasure Hunt Completed" : "Treasure Hunt submitted",
      {
        correct: !!option.correct_option,
        stations,
        stations_total: stations.length,
        stations_completed: stations.filter((s) => s.done).length,
        ...finish,
      }
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

module.exports = {
  getHuntsV3,
  startHuntV3,
  purchaseHuntV3,
  unlockHuntByQrV3,
  getHuntDetailV3,
  submitHuntAnswerV3,
};

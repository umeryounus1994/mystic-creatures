const { ObjectId } = require("mongodb");
const apiResponse = require("../../../helpers/apiResponse");
const MissionModel = require("../../v1/models/mission.model");
const MissionQuizModel = require("../../v1/models/missionquiz.model");
const MissionQuizOptionModel = require("../../v1/models/missionquizoption.model");
const UserMissionModel = require("../../v1/models/usermission.model");
const logger = require("../../../middlewares/logger");
const { normalizeLanguage } = require("../../../helpers/mcu10Constants");
const {
  buildMissionMapEntry,
  pauseInProgressAdventures,
} = require("../../../helpers/mcu10MapHunt");
const {
  getMissionStationsWithProgress,
  mythicaFieldsFromCreature,
} = require("../../../helpers/mcu11Stations");
const { enrichMapEntry } = require("./adventure.controller");
const {
  loadMissionQuizzes,
  previousStationsDone,
  missionAllCorrect,
  finalizeAdventureIfReady,
} = require("../../../helpers/mcu12AdventurePlay");

const getMissionsV3 = async (req, res, next) => {
  try {
    if (req.body.latitude === undefined || req.body.longitude === undefined) {
      return apiResponse.ErrorResponse(res, "Lat, Long is required");
    }
    const latitude = Number(req.body.latitude);
    const longitude = Number(req.body.longitude);
    const language = normalizeLanguage(req.body.language || "german");
    const userId = req.user.id;

    const missions = await MissionModel.find({ status: "active" }).populate(
      "mythica_ID"
    );
    const items = [];
    for (const mission of missions) {
      if (normalizeLanguage(mission.language) !== language) continue;
      const entry = await buildMissionMapEntry(
        mission,
        userId,
        latitude,
        longitude
      );
      if (entry) items.push(await enrichMapEntry(entry, mission, "mission"));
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

const startMissionV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const mission = await MissionModel.findOne({
      _id: new ObjectId(id),
    }).populate("mythica_ID");
    if (!mission) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }

    const paused = await pauseInProgressAdventures(req.user.id, {
      exceptMissionId: id,
    });

    let userMission = await UserMissionModel.findOne({
      user_id: new ObjectId(req.user.id),
      mission_id: new ObjectId(id),
    });

    if (userMission) {
      if (userMission.status === "claimed") {
        return apiResponse.ErrorResponse(res, "This mission is already completed");
      }
      userMission.status = "inprogress";
      await userMission.save();
    } else {
      userMission = await UserMissionModel.create({
        user_id: req.user._id || req.user.id,
        mission_id: id,
        status: "inprogress",
        quiz_answers: [],
      });
    }

    const stations = await getMissionStationsWithProgress(id, req.user.id);
    const mythica = mythicaFieldsFromCreature(mission.mythica_ID);
    return apiResponse.successResponseWithData(res, "Started successfully", {
      mission_id: id,
      type: "mission",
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
      no_of_xp: mission.no_of_xp || 0,
      no_of_crypes: mission.no_of_crypes || 0,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getMissionDetailV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const mission = await MissionModel.findOne({
      _id: new ObjectId(id),
    }).populate("mythica_ID");
    if (!mission) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }
    const quizzes = await loadMissionQuizzes(id);
    const stations = await getMissionStationsWithProgress(id, req.user.id);
    const mythica = mythicaFieldsFromCreature(mission.mythica_ID);
    return apiResponse.successResponseWithData(res, "Mission found", {
      id: mission._id,
      name: mission.mission_title,
      no_of_xp: mission.no_of_xp,
      no_of_crypes: mission.no_of_crypes,
      reward_file: mission.reward_file || null,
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

const submitMissionAnswerV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    const mission_quiz_id = req.body.mission_quiz_id || req.body.station_id;
    const mission_quiz_option_id =
      req.body.mission_quiz_option_id || req.body.option_id;
    if (!mission_quiz_id || !mission_quiz_option_id) {
      return apiResponse.ErrorResponse(
        res,
        "Quiz and selected option is required"
      );
    }

    const mission = await MissionModel.findOne({
      _id: new ObjectId(id),
    }).populate("mythica_ID");
    if (!mission) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }

    const userMission = await UserMissionModel.findOne({
      user_id: new ObjectId(req.user.id),
      mission_id: new ObjectId(id),
    });
    if (!userMission) {
      return apiResponse.ErrorResponse(
        res,
        "You have to unlock this mission first"
      );
    }
    if (userMission.status === "claimed") {
      return apiResponse.ErrorResponse(res, "Mission already completed");
    }

    const quizzes = await loadMissionQuizzes(id);
    const quiz = await MissionQuizModel.findOne({
      mission_id: new ObjectId(id),
      _id: new ObjectId(mission_quiz_id),
    });
    if (!quiz) {
      return apiResponse.ErrorResponse(
        res,
        "No quiz found in this mission with given id"
      );
    }
    const option = await MissionQuizOptionModel.findOne({
      mission_quiz_id: new ObjectId(mission_quiz_id),
      _id: new ObjectId(mission_quiz_option_id),
    });
    if (!option) {
      return apiResponse.ErrorResponse(
        res,
        "No Option found in this Quiz with given id"
      );
    }

    const answeredIds = new Set(
      (userMission.quiz_answers || [])
        .filter((a) => a?.mission_quiz_id)
        .map((a) => String(a.mission_quiz_id))
    );
    if (!previousStationsDone(quizzes, answeredIds, mission_quiz_id)) {
      return apiResponse.ErrorResponse(
        res,
        "Complete the previous station first"
      );
    }

    if (userMission.status !== "inprogress") {
      userMission.status = "inprogress";
    }
    await userMission.updateUserAnswer(mission_quiz_id, mission_quiz_option_id);

    const refreshed = await UserMissionModel.findById(userMission._id);
    const answered = new Set(
      (refreshed.quiz_answers || [])
        .filter((a) => a?.mission_quiz_id)
        .map((a) => String(a.mission_quiz_id))
    );
    const allCorrect = await missionAllCorrect(refreshed, quizzes);
    const finish = await finalizeAdventureIfReady({
      userId: req.user.id,
      content: mission,
      kind: "mission",
      userRecord: refreshed,
      quizzes,
      answeredIds: answered,
      allCorrect,
    });

    const stations = await getMissionStationsWithProgress(id, req.user.id);
    return apiResponse.successResponseWithData(
      res,
      finish.completed ? "Mission Completed" : "Mission option submitted",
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
  getMissionsV3,
  startMissionV3,
  getMissionDetailV3,
  submitMissionAnswerV3,
};

/**
 * MCU-11 — stations ordered by quiz_sort + progress flags for map / start flows.
 */
const ObjectID = require("mongodb").ObjectId;
const TreasureHuntQuizModel = require("../src/v1/models/treasurequiz.model");
const MissionQuizModel = require("../src/v1/models/missionquiz.model");
const UserTreasureHuntModel = require("../src/v1/models/usertreasurehunt.model");
const UserMissionModel = require("../src/v1/models/usermission.model");
const { fileTypeFromUrl } = require("./mcu12Media");

function sortByQuizSort(a, b) {
  const as = Number(a.quiz_sort);
  const bs = Number(b.quiz_sort);
  const aValid = Number.isFinite(as);
  const bValid = Number.isFinite(bs);
  if (aValid && bValid && as !== bs) return as - bs;
  if (aValid && !bValid) return -1;
  if (!aValid && bValid) return 1;
  return String(a._id).localeCompare(String(b._id));
}

function coordsFromLocation(location) {
  const c = location?.coordinates;
  if (!c || c.length < 2) {
    return { latitude: null, longitude: null };
  }
  return {
    latitude: Number(c[0]),
    longitude: Number(c[1]),
  };
}

function mythicaFieldsFromCreature(creature) {
  if (!creature) {
    return {
      mythica_ID: null,
      creature_name: null,
      mythica_mongo_id: null,
    };
  }
  return {
    mythica_ID: creature.creature_id || null,
    creature_name: creature.creature_name || null,
    mythica_mongo_id: creature._id || null,
  };
}

async function getFirstStationLocation(kind, contentId) {
  const Model =
    kind === "mission" ? MissionQuizModel : TreasureHuntQuizModel;
  const filter =
    kind === "mission"
      ? { mission_id: new ObjectID(contentId) }
      : { treasure_hunt_id: new ObjectID(contentId) };
  const quizzes = await Model.find(filter).lean();
  if (!quizzes.length) return { latitude: null, longitude: null };
  quizzes.sort(sortByQuizSort);
  return coordsFromLocation(quizzes[0].location);
}

async function getHuntStationsWithProgress(huntId, userId) {
  const quizzes = await TreasureHuntQuizModel.find({
    treasure_hunt_id: new ObjectID(huntId),
  })
    .populate({
      path: "mythica",
      select: {
        creature_name: 1,
        creature_id: 1,
      },
    })
    .lean();

  quizzes.sort(sortByQuizSort);

  const userHunt = userId
    ? await UserTreasureHuntModel.findOne({
        user_id: new ObjectID(userId),
        treasure_hunt_id: new ObjectID(huntId),
      }).lean()
    : null;

  const answered = new Set(
    (userHunt?.quiz_answers || [])
      .filter((a) => a?.treasure_hunt_quiz_id)
      .map((a) => String(a.treasure_hunt_quiz_id))
  );

  return quizzes.map((q, index) => {
    const coords = coordsFromLocation(q.location);
    const mythica = mythicaFieldsFromCreature(q.mythica);
    return {
      station_id: q._id,
      quiz_sort: q.quiz_sort ?? index + 1,
      title: q.treasure_hunt_title || null,
      quiz_file: q.quiz_file || null,
      file_type: fileTypeFromUrl(q.quiz_file),
      latitude: coords.latitude,
      longitude: coords.longitude,
      done: answered.has(String(q._id)),
      mythica_ID: mythica.mythica_ID,
      creature_name: mythica.creature_name,
    };
  });
}

async function getMissionStationsWithProgress(missionId, userId) {
  const quizzes = await MissionQuizModel.find({
    mission_id: new ObjectID(missionId),
  })
    .populate({
      path: "mythica",
      select: {
        creature_name: 1,
        creature_id: 1,
      },
    })
    .lean();

  quizzes.sort(sortByQuizSort);

  const userMission = userId
    ? await UserMissionModel.findOne({
        user_id: new ObjectID(userId),
        mission_id: new ObjectID(missionId),
      }).lean()
    : null;

  const answered = new Set(
    (userMission?.quiz_answers || [])
      .filter((a) => a?.mission_quiz_id)
      .map((a) => String(a.mission_quiz_id))
  );

  return quizzes.map((q, index) => {
    const coords = coordsFromLocation(q.location);
    const mythica = mythicaFieldsFromCreature(q.mythica);
    return {
      station_id: q._id,
      quiz_sort: q.quiz_sort ?? index + 1,
      title: q.quiz_title || null,
      quiz_file: q.quiz_file || null,
      file_type: fileTypeFromUrl(q.quiz_file),
      latitude: coords.latitude,
      longitude: coords.longitude,
      done: answered.has(String(q._id)),
      mythica_ID: mythica.mythica_ID,
      creature_name: mythica.creature_name,
    };
  });
}

module.exports = {
  sortByQuizSort,
  coordsFromLocation,
  mythicaFieldsFromCreature,
  getFirstStationLocation,
  getHuntStationsWithProgress,
  getMissionStationsWithProgress,
};

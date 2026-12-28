const { ObjectId } = require("mongodb");
const apiResponse = require("../../../helpers/apiResponse");
const TreasureHuntModel = require("../../v1/models/treasure.model");
const MissionModel = require("../../v1/models/mission.model");
const UserQuestGroupModel = require("../../v1/models/userquestgroup.model");
const QuestGroupModel = require("../../v1/models/questgroup.model");
const logger = require("../../../middlewares/logger");
const {
  normalizeLanguage,
  PRICE_LEVEL_PRODUCT_IDS,
  DEFAULT_IMAGES,
  LANGUAGES,
  PRICE_LEVELS,
} = require("../../../helpers/mcu10Constants");
const {
  MAP_HUNT_RADIUS_KM,
  buildHuntMapEntry,
  buildMissionMapEntry,
} = require("../../../helpers/mcu10MapHunt");
const {
  getHuntStationsWithProgress,
  getMissionStationsWithProgress,
  getFirstStationLocation,
  mythicaFieldsFromCreature,
} = require("../../../helpers/mcu11Stations");
const {
  getGroupProgress,
  hoursLeft,
  isPaidGroup,
  groupPriceLevel,
  groupStoreProductId,
  ensureActiveGroupAccess,
} = require("../../../helpers/mcu13Quest");
const { getValidQuestGroupPurchase } = require("../../../helpers/questGroupPurchase");

async function enrichMapEntry(entry, content, kind) {
  const station1 = await getFirstStationLocation(
    kind === "mission" ? "mission" : "hunt",
    entry.id
  );
  const mythica = mythicaFieldsFromCreature(content?.mythica_ID);
  return {
    ...entry,
    mythica_ID: mythica.mythica_ID,
    creature_name: mythica.creature_name,
    station1_latitude: station1.latitude,
    station1_longitude: station1.longitude,
    start_latitude: station1.latitude ?? entry.start_latitude,
    start_longitude: station1.longitude ?? entry.start_longitude,
  };
}

const getMapHuntList = async (req, res, next) => {
  try {
    if (req.body.latitude === undefined || req.body.longitude === undefined) {
      return apiResponse.ErrorResponse(res, "Lat, Long is required");
    }
    const latitude = Number(req.body.latitude);
    const longitude = Number(req.body.longitude);
    if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
      return apiResponse.ErrorResponse(res, "Invalid latitude or longitude");
    }

    const language = normalizeLanguage(
      req.body.language || req.headers["accept-language"] || "german"
    );
    const userId = req.user.id;

    const [hunts, missions] = await Promise.all([
      TreasureHuntModel.find({ status: "active", language }).populate("mythica_ID"),
      MissionModel.find({ status: "active", language }).populate("mythica_ID"),
    ]);

    let huntPool = hunts;
    let missionPool = missions;
    if (language === "german") {
      const [huntsNoLang, missionsNoLang] = await Promise.all([
        TreasureHuntModel.find({
          status: "active",
          $or: [{ language: { $exists: false } }, { language: null }],
        }).populate("mythica_ID"),
        MissionModel.find({
          status: "active",
          $or: [{ language: { $exists: false } }, { language: null }],
        }).populate("mythica_ID"),
      ]);
      const huntIds = new Set(huntPool.map((h) => String(h._id)));
      const missionIds = new Set(missionPool.map((m) => String(m._id)));
      huntPool = huntPool.concat(
        huntsNoLang.filter((h) => !huntIds.has(String(h._id)))
      );
      missionPool = missionPool.concat(
        missionsNoLang.filter((m) => !missionIds.has(String(m._id)))
      );
    }

    const entries = [];
    for (const hunt of huntPool) {
      const entry = await buildHuntMapEntry(hunt, userId, latitude, longitude);
      if (entry) entries.push(await enrichMapEntry(entry, hunt, "hunt"));
    }
    for (const mission of missionPool) {
      const entry = await buildMissionMapEntry(
        mission,
        userId,
        latitude,
        longitude
      );
      if (entry) entries.push(await enrichMapEntry(entry, mission, "mission"));
    }

    entries.sort((a, b) => a.distance_km - b.distance_km);

    return apiResponse.successResponseWithData(res, "Data Found", {
      count: entries.length,
      radius_km: MAP_HUNT_RADIUS_KM,
      language,
      items: entries,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getAdventureMeta = async (req, res, next) => {
  try {
    return apiResponse.successResponseWithData(res, "OK", {
      languages: LANGUAGES,
      default_images: DEFAULT_IMAGES,
      price_levels: [
        { price_level: "Free", store_product_id: null },
        ...PRICE_LEVELS.map((level) => ({
          price_level: level,
          store_product_id: PRICE_LEVEL_PRODUCT_IDS[level],
        })),
      ],
      radius_km: MAP_HUNT_RADIUS_KM,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getStationsV3 = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    if (!ObjectId.isValid(id)) {
      return apiResponse.ErrorResponse(res, "Invalid id");
    }

    let stations;
    if (type === "treasure_hunt" || type === "hunt") {
      stations = await getHuntStationsWithProgress(id, req.user.id);
    } else if (type === "mission") {
      stations = await getMissionStationsWithProgress(id, req.user.id);
    } else {
      return apiResponse.ErrorResponse(
        res,
        "type must be treasure_hunt or mission"
      );
    }

    return apiResponse.successResponseWithData(res, "Stations", {
      type: type === "hunt" ? "treasure_hunt" : type,
      id,
      stations,
      stations_total: stations.length,
      stations_completed: stations.filter((s) => s.done).length,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getActiveGroupV3 = async (req, res, next) => {
  try {
    const records = await UserQuestGroupModel.find({
      user_id: new ObjectId(req.user.id),
      status: "inprogress",
    }).sort({ last_played_at: -1, updated_at: -1 });

    for (const record of records) {
      const group = await QuestGroupModel.findById(record.quest_group_id);
      if (!group || group.status !== "active") continue;

      if (isPaidGroup(group)) {
        const access = await ensureActiveGroupAccess(req.user.id, group);
        if (!access.ok) continue;
      }

      const progress = await getGroupProgress(req.user.id, group._id);
      if (
        progress.stations_total === 0 ||
        progress.stations_completed >= progress.stations_total
      ) {
        continue;
      }

      let expiresAt = null;
      if (isPaidGroup(group)) {
        const valid = await getValidQuestGroupPurchase(req.user.id, group._id);
        expiresAt = valid?.expiresAt || null;
      }

      return apiResponse.successResponseWithData(res, "OK", {
        active_group: {
          quest_group_id: group._id,
          name: group.quest_group_name,
          image: group.image || null,
          description: group.description || "",
          price_level: groupPriceLevel(group),
          store_product_id: groupStoreProductId(group),
          stations_completed: progress.stations_completed,
          stations_total: progress.stations_total,
          hours_left: hoursLeft(expiresAt),
          expires_at: expiresAt,
          last_played_at: record.last_played_at || record.updated_at,
        },
      });
    }

    return apiResponse.successResponseWithData(res, "OK", {
      active_group: null,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

module.exports = {
  getMapHuntList,
  getAdventureMeta,
  getStationsV3,
  getActiveGroupV3,
  enrichMapEntry,
};

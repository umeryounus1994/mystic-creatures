const { ObjectId } = require("mongodb");
const apiResponse = require("../../../helpers/apiResponse");
const logger = require("../../../middlewares/logger");
const QuestModel = require("../../v1/models/quest.model");
const QuestGroupModel = require("../../v1/models/questgroup.model");
const QuestQuizModel = require("../../v1/models/questquiz.model");
const UserQuestModel = require("../../v1/models/userquest.model");
const UserQuestGroupModel = require("../../v1/models/userquestgroup.model");
const QuestPurchaseModel = require("../../v1/models/questpurchases.model");
const TransactionModel = require("../../v1/models/transactions.model");
const { awardAdventureRewards } = require("../../../helpers/mcu12Rewards");
const { saveMagicBookPage } = require("../../../helpers/mcu12MagicBook");
const { fileTypeFromUrl } = require("../../../helpers/mcu12Media");
const {
  parseQuestScanInput,
  passwordsMatch,
  questDeepLink,
  listGroupQuests,
  serializeQuestStation,
  getGroupProgress,
  ensureActiveGroupAccess,
  isPaidGroup,
  groupPriceLevel,
  groupStoreProductId,
  hoursLeft,
} = require("../../../helpers/mcu13Quest");
const {
  getValidQuestGroupPurchase,
  purchaseExpiry,
  ensureUserQuestGroupProgress,
} = require("../../../helpers/questGroupPurchase");

async function findQuestFromScan(raw) {
  const parsed = parseQuestScanInput(raw);
  if (!parsed) return { error: "QR code data is required" };
  if (parsed.quest_id) {
    const quest = await QuestModel.findOne({
      _id: new ObjectId(parsed.quest_id),
      status: "active",
    }).populate("mythica_ID");
    if (quest) return { quest, parsed };
  }
  if (parsed.qr_code) {
    const quest = await QuestModel.findOne({
      qr_code: parsed.qr_code,
      status: "active",
    }).populate("mythica_ID");
    if (quest) return { quest, parsed };
  }
  return { parsed, quest: null };
}

async function touchGroupPlay(userId, groupId) {
  const progress = await ensureUserQuestGroupProgress(userId, groupId);
  progress.last_played_at = new Date();
  if (!progress.started_at) progress.started_at = new Date();
  if (progress.status !== "completed" && progress.status !== "claimed") {
    progress.status = "inprogress";
  }
  await progress.save();
  return progress;
}

function stationLocked(progress, questId) {
  const stations = progress.stations;
  if (stations.length < 2) return false;
  const last = stations[stations.length - 1];
  if (String(last.id) !== String(questId)) return false;
  return stations.slice(0, -1).some((s) => !s.done);
}

async function requireGroupPlayAccess(req, res, quest) {
  if (!quest?.quest_group_id) return { ok: true, group: null };
  const group = await QuestGroupModel.findById(quest.quest_group_id);
  if (!group || group.status !== "active") {
    apiResponse.ErrorResponse(res, "Quest group is not available");
    return { ok: false };
  }
  const access = await ensureActiveGroupAccess(req.user.id, group);
  if (!access.ok) {
    apiResponse.paymentRequiredResponse(
      res,
      "This quest belongs to a paid quest group. Complete the group payment first.",
      {
        scan_type: "quest_group_payment",
        needs_purchase: true,
        quest_group_id: group._id,
        quest_group_name: group.quest_group_name,
        price_level: groupPriceLevel(group),
        store_product_id: groupStoreProductId(group),
        qr_code: group.qr_code,
        quest_id: quest._id,
      }
    );
    return { ok: false };
  }
  return { ok: true, group, access };
}

const scanQuestV3 = async (req, res, next) => {
  try {
    const raw = req.body.qr_code || req.body.scan || req.body.url;
    const parsed = parseQuestScanInput(raw);
    if (!parsed) {
      return apiResponse.validationErrorWithData(res, "QR code data is required");
    }

    if (parsed.qr_code) {
      const group = await QuestGroupModel.findOne({
        qr_code: parsed.qr_code,
        status: "active",
      });
      if (group) {
        const access = await ensureActiveGroupAccess(req.user.id, group);
        const progress = await getGroupProgress(req.user.id, group._id);
        return apiResponse.successResponseWithData(res, "Quest group scanned", {
          scan_type: "quest_group",
          needs_purchase: isPaidGroup(group) && !access.ok,
          already_purchased: isPaidGroup(group) ? access.ok : true,
          quest_group_id: group._id,
          quest_group_name: group.quest_group_name,
          image: group.image || null,
          description: group.description || "",
          price_level: groupPriceLevel(group),
          store_product_id: groupStoreProductId(group),
          qr_code: group.qr_code,
          expires_at: access.expiresAt || null,
          hours_left: hoursLeft(access.expiresAt),
          stations: progress.stations,
          stations_total: progress.stations_total,
          stations_completed: progress.stations_completed,
        });
      }
    }

    const found = await findQuestFromScan(raw);
    if (!found.quest) {
      return apiResponse.notFoundResponse(res, "No quest found with this QR code");
    }
    const quest = found.quest;
    const gate = await requireGroupPlayAccess(req, res, quest);
    if (!gate.ok) return;

    if (quest.quest_group_id) {
      const progress = await getGroupProgress(req.user.id, quest.quest_group_id);
      if (stationLocked(progress, quest._id)) {
        return apiResponse.ErrorResponse(
          res,
          "Complete the other stations before the last station"
        );
      }
    }

    const userQuest = await UserQuestModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: quest._id,
    }).select("status");

    return apiResponse.successResponseWithData(res, "QR code scanned successfully", {
      scan_type: quest.quest_group_id ? "grouped_quest" : "quest",
      needs_purchase: false,
      quest_id: quest._id,
      quest_group_id: quest.quest_group_id || null,
      has_password: !!(quest.quest_password && String(quest.quest_password).trim()),
      already_unlocked: !!userQuest,
      user_quest_status: userQuest?.status ?? null,
      qr_url: questDeepLink(quest._id),
      title: quest.quest_title,
      description: quest.description || "",
      picture: quest.quest_image || null,
      file_type: fileTypeFromUrl(quest.quest_image),
      mythica_ID: quest.mythica_ID?.creature_id || null,
      creature_name: quest.mythica_ID?.creature_name || null,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const checkPasswordV3 = async (req, res, next) => {
  try {
    const raw = req.body.qr_code || req.body.quest_id || req.body.scan;
    const password = req.body.quest_password ?? req.body.password;
    const found = await findQuestFromScan(raw);
    let quest = found.quest;
    if (!quest && req.body.quest_id && ObjectId.isValid(req.body.quest_id)) {
      quest = await QuestModel.findOne({
        _id: new ObjectId(req.body.quest_id),
        status: "active",
      });
    }
    if (!quest) {
      return apiResponse.notFoundResponse(res, "No quest found");
    }
    if (!passwordsMatch(quest.quest_password, password)) {
      return apiResponse.badRequestResponse(res, "Incorrect password");
    }
    return apiResponse.successResponseWithData(res, "Password accepted", {
      quest_id: quest._id,
      has_password: !!(quest.quest_password && String(quest.quest_password).trim()),
      matched: true,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const unlockQuestV3 = async (req, res, next) => {
  try {
    const raw = req.body.qr_code || req.body.quest_id || req.body.scan;
    const found = await findQuestFromScan(raw);
    let quest = found.quest;
    if (!quest && req.body.quest_id && ObjectId.isValid(req.body.quest_id)) {
      quest = await QuestModel.findOne({
        _id: new ObjectId(req.body.quest_id),
        status: "active",
      }).populate("mythica_ID");
    }
    if (!quest) {
      return apiResponse.notFoundResponse(res, "Not found!");
    }

    if (quest.quest_password && String(quest.quest_password).trim()) {
      if (!passwordsMatch(quest.quest_password, req.body.quest_password)) {
        return apiResponse.ErrorResponse(
          res,
          req.body.quest_password ? "Incorrect password" : "Password required for this quest"
        );
      }
    }

    const gate = await requireGroupPlayAccess(req, res, quest);
    if (!gate.ok) return;

    if (quest.quest_group_id) {
      await touchGroupPlay(req.user.id, quest.quest_group_id);
      const progress = await getGroupProgress(req.user.id, quest.quest_group_id);
      if (stationLocked(progress, quest._id)) {
        return apiResponse.ErrorResponse(
          res,
          "Complete the other stations before the last station"
        );
      }
    }

    const questQuiz = await QuestQuizModel.find({
      quest_id: new ObjectId(quest._id),
    });
    let userQuest = await UserQuestModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: new ObjectId(quest._id),
    });
    if (!userQuest) {
      userQuest = await UserQuestModel.create({
        user_id: req.user.id,
        quest_id: quest._id,
        quest_group_id: quest.quest_group_id || undefined,
        status: "unlocked",
      });
    }

    const hasMystic =
      quest.has_mystic !== undefined && quest.has_mystic !== null
        ? Boolean(quest.has_mystic)
        : Boolean(quest.mythica_ID);

    return apiResponse.successResponseWithData(res, "Quest unlocked", {
      quest: {
        _id: quest._id,
        quest_question: quest.quest_question,
        quest_title: quest.quest_title,
        description: quest.description || "",
        position: quest.position || null,
        qr_url: questDeepLink(quest._id),
        no_of_xp: quest.no_of_xp,
        no_of_crypes: quest.no_of_crypes,
        reward_file: quest.quest_group_id ? null : quest.reward_file || null,
        mythica_ID: quest.mythica_ID?.creature_id || null,
        creature_name: quest.mythica_ID?.creature_name || null,
        has_mystic: hasMystic,
        has_password: !!(quest.quest_password && String(quest.quest_password).trim()),
        quest_image: quest.quest_image,
        file_type: fileTypeFromUrl(quest.quest_image),
        quest_type: quest.quest_type,
        quest_group_id: quest.quest_group_id || null,
      },
      data: questQuiz,
      already_unlocked: true,
      user_quest_status: userQuest.status,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const completeQuestV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return apiResponse.badRequestResponse(res, "Quest not found");
    }
    const quest = await QuestModel.findOne({
      _id: new ObjectId(id),
      status: "active",
    }).populate("mythica_ID");
    if (!quest) {
      return apiResponse.ErrorResponse(res, "Quest not found");
    }

    const gate = await requireGroupPlayAccess(req, res, quest);
    if (!gate.ok) return;

    if (quest.quest_group_id) {
      const progress = await getGroupProgress(req.user.id, quest.quest_group_id);
      if (stationLocked(progress, quest._id)) {
        return apiResponse.ErrorResponse(
          res,
          "Complete the other stations before the last station"
        );
      }
    }

    let userQuest = await UserQuestModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: new ObjectId(id),
    });
    if (!userQuest) {
      return apiResponse.ErrorResponse(res, "Please add quest to user first");
    }

    const alreadyDone =
      userQuest.status === "completed" || userQuest.status === "claimed";

    const hasMystic =
      quest.has_mystic !== undefined && quest.has_mystic !== null
        ? Boolean(quest.has_mystic)
        : Boolean(quest.mythica_ID);

    if (!alreadyDone) {
      const rawAnswer = req.body.user_answer;
      const answerText =
        rawAnswer === undefined || rawAnswer === null
          ? ""
          : String(rawAnswer).trim();
      userQuest.submitted_answer = answerText || null;
      userQuest.status = "claimed";
      await userQuest.save();
    }

    let stationRewards = null;
    let magicBook = null;
    const priorTx = await TransactionModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: new ObjectId(quest._id),
    });
    if (!alreadyDone && !priorTx) {
      const isGrouped = !!quest.quest_group_id;
      let awardMythica = hasMystic;
      if (isGrouped) {
        const quests = await listGroupQuests(quest.quest_group_id);
        const last = quests[quests.length - 1];
        awardMythica = hasMystic && last && String(last._id) === String(quest._id);
      }
      stationRewards = await awardAdventureRewards({
        userId: req.user.id,
        content: quest,
        kind: "quest",
        awardMythica,
        awardLevel: !isGrouped,
      });
      if (!isGrouped) {
        magicBook = await saveMagicBookPage({
          userId: req.user.id,
          sourceType: "quest",
          sourceId: quest._id,
          title: quest.quest_title,
          fileUrl: quest.reward_file,
          content: quest,
        });
      }
    }

    let groupResult = null;
    if (quest.quest_group_id) {
      const group = gate.group;
      await touchGroupPlay(req.user.id, group._id);
      const progress = await getGroupProgress(req.user.id, group._id);
      const userGroup = await UserQuestGroupModel.findOne({
        user_id: new ObjectId(req.user.id),
        quest_group_id: new ObjectId(group._id),
      });
      const groupDone =
        progress.stations_total > 0 &&
        progress.stations_completed >= progress.stations_total;
      let groupRewards = null;
      let groupMagic = null;
      if (groupDone && userGroup && userGroup.status !== "claimed") {
        groupRewards = await awardAdventureRewards({
          userId: req.user.id,
          content: group,
          kind: "quest_group",
          awardMythica: false,
        });
        groupMagic = await saveMagicBookPage({
          userId: req.user.id,
          sourceType: "quest_group",
          sourceId: group._id,
          title: group.quest_group_name,
          fileUrl: group.reward_file,
          content: group,
        });
        userGroup.status = "claimed";
        userGroup.completed_quest_ids = progress.stations
          .filter((s) => s.done)
          .map((s) => s.id);
        await userGroup.save();
      } else if (userGroup) {
        userGroup.completed_quest_ids = progress.stations
          .filter((s) => s.done)
          .map((s) => s.id);
        await userGroup.save();
      }
      groupResult = {
        quest_group_id: group._id,
        stations_completed: progress.stations_completed,
        stations_total: progress.stations_total,
        group_completed: groupDone,
        group_rewards: groupRewards,
        magic_book: groupMagic,
        stations: progress.stations,
      };
      if (groupMagic) magicBook = groupMagic;
    }

    return apiResponse.successResponseWithData(res, "Quest completed", {
      already_completed: alreadyDone,
      rewards_awarded: !alreadyDone && !priorTx,
      has_mystic: hasMystic,
      rewards: stationRewards,
      magic_book: magicBook,
      group: groupResult,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getGroupV3 = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return apiResponse.ErrorResponse(res, "Invalid quest group id");
    }
    const group = await QuestGroupModel.findById(id);
    if (!group || group.status !== "active") {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }
    const access = await ensureActiveGroupAccess(req.user.id, group);
    const progress = await getGroupProgress(req.user.id, group._id);
    return apiResponse.successResponseWithData(res, "Quest group found", {
      quest_group_id: group._id,
      quest_group_name: group.quest_group_name,
      image: group.image || null,
      description: group.description || "",
      price_level: groupPriceLevel(group),
      store_product_id: groupStoreProductId(group),
      no_of_crypes: group.no_of_crypes || 0,
      needs_purchase: isPaidGroup(group) && !access.ok,
      expires_at: access.expiresAt || null,
      hours_left: hoursLeft(access.expiresAt),
      stations: progress.stations,
      stations_total: progress.stations_total,
      stations_completed: progress.stations_completed,
      last_locked: progress.last_locked,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const startGroupV3 = async (req, res, next) => {
  try {
    req.params.id = req.params.id;
    const id = req.params.id;
    const group = await QuestGroupModel.findById(id);
    if (!group || group.status !== "active") {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }
    const access = await ensureActiveGroupAccess(req.user.id, group);
    if (!access.ok) {
      return apiResponse.paymentRequiredResponse(
        res,
        "Purchase required to start this quest group",
        {
          needs_purchase: true,
          quest_group_id: group._id,
          price_level: groupPriceLevel(group),
          store_product_id: groupStoreProductId(group),
        }
      );
    }
    await touchGroupPlay(req.user.id, group._id);
    return getGroupV3(req, res, next);
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const purchaseGroupV3 = async (req, res, next) => {
  try {
    const groupId = req.body.quest_group_id || req.params.id;
    const qr = req.body.qr_code;
    let group = null;
    if (groupId && ObjectId.isValid(groupId)) {
      group = await QuestGroupModel.findOne({ _id: groupId, status: "active" });
    } else if (qr) {
      group = await QuestGroupModel.findOne({ qr_code: qr, status: "active" });
    }
    if (!group) {
      return apiResponse.notFoundResponse(res, "No Group found");
    }
    if (!isPaidGroup(group)) {
      return apiResponse.successResponseWithData(res, "Group is free", {
        needs_purchase: false,
        already_purchased: true,
        quest_group_id: group._id,
        price_level: "Free",
      });
    }

    const expected = groupStoreProductId(group);
    if (req.body.store_product_id && req.body.store_product_id !== expected) {
      return apiResponse.ErrorResponse(
        res,
        "store_product_id does not match group price level"
      );
    }

    const valid = await getValidQuestGroupPurchase(req.user.id, group._id);
    if (valid) {
      return apiResponse.successResponseWithData(res, "Quest group already purchased", {
        needs_purchase: false,
        already_purchased: true,
        quest_group_id: group._id,
        price_level: groupPriceLevel(group),
        store_product_id: expected,
        expires_at: valid.expiresAt,
        hours_left: hoursLeft(valid.expiresAt),
      });
    }

    const expiresAt = purchaseExpiry();
    const existingExpired = await QuestPurchaseModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_group_id: new ObjectId(group._id),
    }).sort({ created_at: -1 });

    if (existingExpired) {
      existingExpired.package = group.group_package || "Bronze";
      existingExpired.status = "active";
      existingExpired.purchased_at = new Date();
      existingExpired.expires_at = expiresAt;
      existingExpired.receipt = req.body.receipt || req.body.purchase_token || "";
      existingExpired.apple_transaction_id =
        req.body.apple_transaction_id || req.body.transaction_id || "";
      await existingExpired.save();
    } else {
      await QuestPurchaseModel.create({
        purchase_id: `${req.user.id}-${group._id}-${Date.now()}`,
        user_id: req.user.id,
        quest_group_id: group._id,
        package: group.group_package || "Bronze",
        purchased_at: new Date(),
        expires_at: expiresAt,
        receipt: req.body.receipt || req.body.purchase_token || "",
        apple_transaction_id:
          req.body.apple_transaction_id || req.body.transaction_id || "",
        status: "active",
      });
    }

    await touchGroupPlay(req.user.id, group._id);
    return apiResponse.successResponseWithData(res, "Quest group purchased", {
      needs_purchase: false,
      already_purchased: false,
      quest_group_id: group._id,
      price_level: groupPriceLevel(group),
      store_product_id: expected,
      expires_at: expiresAt,
      hours_left: hoursLeft(expiresAt),
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

module.exports = {
  scanQuestV3,
  checkPasswordV3,
  unlockQuestV3,
  completeQuestV3,
  getGroupV3,
  startGroupV3,
  purchaseGroupV3,
};

const { ObjectId } = require("mongodb");
const QuestModel = require("../src/v1/models/quest.model");
const QuestGroupModel = require("../src/v1/models/questgroup.model");
const UserQuestModel = require("../src/v1/models/userquest.model");
const UserQuestGroupModel = require("../src/v1/models/userquestgroup.model");
const QuestPurchaseModel = require("../src/v1/models/questpurchases.model");
const {
  getValidQuestGroupPurchase,
  purchaseExpiry,
} = require("./questGroupPurchase");
const { fileTypeFromUrl } = require("./mcu12Media");
const {
  storeProductIdForPriceLevel,
  normalizePriceLevel,
} = require("./mcu10Constants");

function publicBaseUrl() {
  return (
    process.env.PUBLIC_WEB_URL ||
    process.env.QR_BASE_URL ||
    "https://mycrebooking.com"
  ).replace(/\/$/, "");
}

function questDeepLink(questId) {
  return `${publicBaseUrl()}/z/${questId}`;
}

function parseQuestScanInput(raw) {
  if (!raw || String(raw).trim() === "") return null;
  let value = String(raw).trim();
  try {
    const parsed = JSON.parse(value);
    if (parsed?.qr_code) value = String(parsed.qr_code).trim();
  } catch (e) {
    // raw
  }
  const urlMatch = value.match(/\/z\/([a-fA-F0-9]{24})\/?$/);
  if (urlMatch) {
    return { quest_id: urlMatch[1], qr_code: null };
  }
  if (/^[a-fA-F0-9]{24}$/.test(value)) {
    return { quest_id: value, qr_code: value };
  }
  return { quest_id: null, qr_code: value };
}

function passwordsMatch(stored, given) {
  if (!stored) return true;
  if (given === undefined || given === null) return false;
  return String(stored).trim().toLowerCase() === String(given).trim().toLowerCase();
}

function groupPriceLevel(group) {
  const level = group?.price_level || "Free";
  if (level === "Free" || !level) return "Free";
  return normalizePriceLevel(level) || "Free";
}

function isPaidGroup(group) {
  return groupPriceLevel(group) !== "Free";
}

function groupStoreProductId(group) {
  const level = groupPriceLevel(group);
  if (level === "Free") return null;
  return storeProductIdForPriceLevel(level);
}

async function listGroupQuests(groupId) {
  const quests = await QuestModel.find({
    quest_group_id: new ObjectId(groupId),
    status: "active",
  })
    .populate("mythica_ID")
    .lean();
  quests.sort((a, b) => {
    const ap = Number(a.position);
    const bp = Number(b.position);
    const aOk = Number.isFinite(ap);
    const bOk = Number.isFinite(bp);
    if (aOk && bOk && ap !== bp) return ap - bp;
    if (aOk && !bOk) return -1;
    if (!aOk && bOk) return 1;
    return new Date(a.created_at) - new Date(b.created_at);
  });
  return quests;
}

function serializeQuestStation(quest, index, extras = {}) {
  return {
    id: quest._id,
    position: quest.position || index + 1,
    title: quest.quest_title || "",
    description: quest.description || "",
    picture: quest.quest_image || null,
    file_type: fileTypeFromUrl(quest.quest_image),
    has_password: !!(quest.quest_password && String(quest.quest_password).trim()),
    no_of_xp: quest.no_of_xp || 0,
    no_of_crypes: quest.no_of_crypes || 0,
    mythica_ID: quest.mythica_ID?.creature_id || null,
    creature_name: quest.mythica_ID?.creature_name || null,
    mythica_model: quest.mythica_ID?.creature_model || null,
    qr_code: quest.qr_code || null,
    qr_url: questDeepLink(quest._id),
    ...extras,
  };
}

async function resetGroupProgress(userId, groupId) {
  await UserQuestModel.updateMany(
    {
      user_id: new ObjectId(userId),
      quest_group_id: new ObjectId(groupId),
    },
    {
      $set: { status: "unlocked", submitted_answer: null },
    }
  );
  await UserQuestGroupModel.findOneAndUpdate(
    {
      user_id: new ObjectId(userId),
      quest_group_id: new ObjectId(groupId),
    },
    {
      $set: {
        status: "inprogress",
        completed_quest_ids: [],
        started_at: new Date(),
        last_played_at: new Date(),
      },
    }
  );
}

async function ensureActiveGroupAccess(userId, group) {
  if (!isPaidGroup(group)) {
    return { ok: true, purchase: null, expiresAt: null };
  }
  const valid = await getValidQuestGroupPurchase(userId, group._id);
  if (valid) {
    return { ok: true, purchase: valid.purchase, expiresAt: valid.expiresAt };
  }
  const last = await QuestPurchaseModel.findOne({
    user_id: new ObjectId(userId),
    quest_group_id: new ObjectId(group._id),
  }).sort({ created_at: -1 });
  if (last) {
    await resetGroupProgress(userId, group._id);
  }
  return { ok: false, purchase: null, expiresAt: null };
}

async function getGroupProgress(userId, groupId) {
  const quests = await listGroupQuests(groupId);
  const userQuests = await UserQuestModel.find({
    user_id: new ObjectId(userId),
    quest_id: { $in: quests.map((q) => q._id) },
  }).lean();
  const doneIds = new Set(
    userQuests
      .filter((uq) => uq.status === "completed" || uq.status === "claimed")
      .map((uq) => String(uq.quest_id))
  );
  const stations = quests.map((q, i) =>
    serializeQuestStation(q, i, { done: doneIds.has(String(q._id)) })
  );
  const completed = stations.filter((s) => s.done).length;
  return {
    stations,
    stations_total: stations.length,
    stations_completed: completed,
    last_locked:
      stations.length > 1 &&
      stations.slice(0, -1).some((s) => !s.done),
  };
}

function hoursLeft(expiresAt) {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 0;
  return Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
}

module.exports = {
  publicBaseUrl,
  questDeepLink,
  parseQuestScanInput,
  passwordsMatch,
  groupPriceLevel,
  isPaidGroup,
  groupStoreProductId,
  listGroupQuests,
  serializeQuestStation,
  resetGroupProgress,
  ensureActiveGroupAccess,
  getGroupProgress,
  hoursLeft,
  purchaseExpiry,
};

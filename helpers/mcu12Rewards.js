/**
 * MCU-12 — credit XP (via Transaction), Crypes, trail Mycre, and level_increase.
 */
const userModel = require("../src/v1/models/user.model");
const TransactionModel = require("../src/v1/models/transactions.model");

function generateUniqueID() {
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const length = 6;
  let uniqueID = "";
  for (let i = 0; i < length; i++) {
    uniqueID += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return uniqueID;
}

/**
 * Award adventure rewards once. Caller must enforce "already claimed" beforehand.
 *
 * @param {object} opts
 * @param {string} opts.userId
 * @param {object} opts.content - hunt / mission / quest / quest group doc
 * @param {"hunt"|"mission"|"quest"|"quest_group"} opts.kind
 * @param {boolean} [opts.awardMythica=true] - create collection entry when content has mythica_ID
 * @param {boolean} [opts.awardLevel=true] - apply content.level_increase. Group stations pass false.
 * @returns {Promise<{xp:number,crypes:number,mythica_awarded:boolean,mythica_distinguisher:string|null,crypes_balance:number,transaction_id:string|null}>}
 */
async function awardAdventureRewards({
  userId,
  content,
  kind,
  awardMythica = true,
  awardLevel = true,
}) {
  const xp = parseInt(content?.no_of_xp, 10) || 0;
  const crypes = parseInt(content?.no_of_crypes, 10) || 0;
  const levelIncrease = awardLevel ? parseInt(content?.level_increase, 10) || 0 : 0;
  const hasMythica = awardMythica && !!content?.mythica_ID;

  const txPayload = { user_id: userId };
  if (kind === "hunt") txPayload.hunt_id = content._id;
  if (kind === "mission") txPayload.mission_id = content._id;
  if (kind === "quest") txPayload.quest_id = content._id;

  let mythicaDistinguisher = null;
  if (hasMythica) {
    mythicaDistinguisher = generateUniqueID();
    txPayload.mythica_distinguisher = mythicaDistinguisher;
  }

  // Always create a transaction so profile XP (computed from transactions) updates.
  const created = await TransactionModel.create(txPayload);

  let crypesBalance = 0;
  const userUpdate = {};
  if (crypes > 0) userUpdate.$inc = { ...(userUpdate.$inc || {}), crypes };
  if (levelIncrease > 0) {
    userUpdate.$inc = { ...(userUpdate.$inc || {}), level_bonus: levelIncrease };
  }
  if (userUpdate.$inc) {
    const updated = await userModel.findByIdAndUpdate(userId, userUpdate, {
      new: true,
      select: "crypes level_bonus current_level",
    });
    crypesBalance = updated?.crypes ?? crypes;
  } else {
    const user = await userModel.findById(userId).select("crypes");
    crypesBalance = user?.crypes ?? 0;
  }

  return {
    xp,
    crypes,
    level_increase: levelIncrease,
    mythica_awarded: !!mythicaDistinguisher,
    mythica_distinguisher: mythicaDistinguisher,
    crypes_balance: crypesBalance,
    transaction_id: created?._id ? String(created._id) : null,
  };
}

module.exports = {
  awardAdventureRewards,
  generateUniqueID,
};

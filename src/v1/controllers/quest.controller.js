/* eslint-disable no-param-reassign */
/* eslint-disable no-restricted-syntax */
const { ObjectId } = require("mongodb");
const { validationResult } = require("express-validator");
const apiResponse = require("../../../helpers/apiResponse");
const ActivityModel = require("../models/activity.model");
const QuestModel = require("../models/quest.model");
const QuestGroupModel = require("../models/questgroup.model");
const TransactionModel = require("../models/transactions.model");
const QuestQuizModel = require("../models/questquiz.model");
const UserQuestModel = require("../models/userquest.model");
const UserQuestGroupModel = require("../models/userquestgroup.model");
const QuestPurchaseModel = require("../models/questpurchases.model");
var questHelper = require("../../../helpers/quest");
const {
  buildQuestFileDisplayName,
  enrichQuestWithFileNames,
  enrichQuestQuizWithFileNames,
  getQuestTitleFromQuest,
} = require("../../../helpers/questFileNames");
const userModel = require("../models/user.model");
const {
  softDelete,
} = require("../../../helpers/commonApis");
const logger = require('../../../middlewares/logger');
const {
  ALLOWED_FIELD_TYPES,
  buildQuestFileKey,
  createPresignedUploadUrl,
} = require("../../../helpers/spacesStorage");
const { resolveQuestMediaUrl } = require("../../../helpers/questMedia");
const {
  rewardTitleFromReq,
} = require("../../../helpers/mcu12RewardFields");
const {
  assertMinWidthUrl,
  assertUploadedStationImages,
  assertGroupImageUrl,
  imageRuleError,
} = require("../../../helpers/mcu12ImageRules");
const {
  purchaseExpiry,
  getValidQuestGroupPurchase,
  groupPayload,
  requireQuestGroupPurchase,
  ensureUserQuestGroupProgress,
} = require("../../../helpers/questGroupPurchase");
const { sendEmail } = require("../../../utils/sendEmail");
const { parseQuestScanInput } = require("../../../helpers/mcu13Quest");

/** Build quiz rows: answer text is optional; image uploads always persist even without a matching questions[] entry. */
function buildQuestQuizRowsFromQuestions(questions, files, questId) {
  const quizes = [];
  for (let i = 0; i < 5; i += 1) {
    const field = `option${i + 1}`;
    const q = questions[i];
    const fileList = files?.[field];
    if (fileList && fileList.length > 0) {
      quizes.push({
        answer: q?.answer ?? "",
        answer_image: fileList[0].location,
        correct_option:
          q?.correct_option === "true" || q?.correct_option === true,
        quest_id: questId,
      });
    } else if (q != null) {
      quizes.push({
        answer: q?.answer ?? "",
        answer_image: q?.answer_image ?? "",
        correct_option:
          q?.correct_option === "true" || q?.correct_option === true,
        quest_id: questId,
      });
    }
  }
  return quizes;
}

function generateQuestGroupPaymentQr() {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e8).toString(36)}`;
}

async function ensureQuestGroupPaymentQr(group) {
  if (!group || group.qr_code) {
    return group;
  }
  group.qr_code = generateQuestGroupPaymentQr();
  await group.save();
  return group;
}

function parseQuestQrCodeInput(qrCodeInput) {
  if (!qrCodeInput || String(qrCodeInput).trim() === "") {
    return null;
  }
  let questPassword = null;
  let raw = qrCodeInput;
  try {
    const parsed = JSON.parse(qrCodeInput);
    if (parsed?.qr_code) {
      raw = parsed.qr_code;
      questPassword = parsed.quest_password ?? null;
    }
  } catch (parseError) {
    // fall through to raw string
  }
  const scan = parseQuestScanInput(raw);
  if (!scan) return null;
  return {
    qr_code: scan.qr_code || scan.quest_id,
    quest_id: scan.quest_id,
    quest_password: questPassword,
  };
}

async function findActiveQuestFromScan(parsedData, populateMythica) {
  if (!parsedData) return null;
  let quest = null;
  if (parsedData.quest_id && ObjectId.isValid(parsedData.quest_id)) {
    const query = QuestModel.findOne({
      _id: new ObjectId(parsedData.quest_id),
      status: "active",
    });
    quest = populateMythica ? await query.populate(populateMythica) : await query;
  }
  if (!quest && parsedData.qr_code) {
    const query = QuestModel.findOne({
      qr_code: parsedData.qr_code,
      status: "active",
    });
    quest = populateMythica ? await query.populate(populateMythica) : await query;
  }
  return quest;
}

function questionsFromBody(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }
  return [];
}

function parseHasMystic(value, mythicaId) {
  if (value === undefined || value === null || value === "") {
    // Default: mystic required only when a creature is linked
    return Boolean(mythicaId);
  }
  if (value === false || value === 0 || value === "0") {
    return false;
  }
  const normalized = String(value).toLowerCase();
  if (["false", "no", "0"].includes(normalized)) {
    return false;
  }
  if (value === true || value === 1 || value === "1") {
    return true;
  }
  if (["true", "yes", "1"].includes(normalized)) {
    return true;
  }
  return Boolean(mythicaId);
}

function buildUnlockQuestResponse(quest, questQuiz, userQuest = null) {
  const hasMystic =
    quest?.has_mystic !== undefined && quest?.has_mystic !== null
      ? Boolean(quest.has_mystic)
      : Boolean(quest?.mythica_ID);
  const questd = {
    _id: quest?._id,
    quest_question: quest?.quest_question,
    quest_title: quest?.quest_title,
    qr_code: quest?.qr_code,
    no_of_xp: quest?.no_of_xp,
    no_of_crypes: quest?.no_of_crypes,
    reward_file: quest?.reward_file,
    mythica_ID: quest?.mythica_ID?.creature_id,
    has_mystic: hasMystic,
    quest_image: quest?.quest_image,
    status: quest?.status,
    deleted: quest?.deleted,
    created_at: quest?.created_at,
    updated_at: quest?.updated_at,
    quest_type: quest?.quest_type,
  };
  return {
    quest: questd,
    data: questQuiz,
    already_unlocked: !!userQuest,
    user_quest_status: userQuest?.status ?? null,
  };
}

const createQuest = async (req, res, next) => {
  try {
    const quests = await QuestModel.find({created_by: new ObjectId(req.user.id), status: 'active'}).sort({ created_at: -1 })
    
    const { ...itemDetails } = req.body;
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return apiResponse.ErrorResponse(
        res,
        "Invalid Data"
      );
    }
    
    itemDetails.reward_file = resolveQuestMediaUrl(req, "reward", "reward_file_url");
    itemDetails.reward_preview = resolveQuestMediaUrl(
      req,
      "reward_preview",
      "reward_preview_url"
    );
    itemDetails.reward_title = rewardTitleFromReq(req);
    itemDetails.quest_image = resolveQuestMediaUrl(req, "quest_file", "quest_image_url");
    try {
      await assertUploadedStationImages(req);
      if (itemDetails.quest_image) {
        await assertMinWidthUrl(itemDetails.quest_image);
      }
      for (const question of questionsFromBody(req.body.questions)) {
        if (question?.answer_image) {
          await assertMinWidthUrl(question.answer_image);
        }
      }
    } catch (ruleErr) {
      return imageRuleError(res, apiResponse, ruleErr);
    }

    if (["image", "video"].includes(itemDetails.quest_type) && !itemDetails.quest_image) {
      return apiResponse.ErrorResponse(
        res,
        "Quest file is required for image and video quests. The file may be too large or the upload failed."
      );
    }
    
    itemDetails.created_by = req.user.id;
    
    // Handle activity linking
    if (itemDetails.activity_id) {
      itemDetails.quest_context = "activity_linked";
      
      // Verify activity exists and belongs to partner (if user is partner)
      if (req.user.user_type === 'partner') {

        const activity = await ActivityModel.findOne({
          _id: itemDetails.activity_id,
          partner_id: req.user.id
        });
        
        if (!activity) {
          return apiResponse.ErrorResponse(
            res,
            "Activity not found or you don't have permission"
          );
        }
      }
    } else {
      itemDetails.quest_context = "standalone";
    }

    itemDetails.has_mystic = parseHasMystic(
      req.body.has_mystic ?? req.body.hasMystic,
      itemDetails.mythica_ID
    );
    if (!itemDetails.has_mystic) {
      itemDetails.mythica_ID = null;
    }
    
    // Safely parse questions with error handling
    var questions = [];
    if (req.body.questions) {
      try {
        // If it's already an object/array, use it directly
        if (typeof req.body.questions === 'string') {
          questions = JSON.parse(req.body.questions);
        } else if (Array.isArray(req.body.questions)) {
          questions = req.body.questions;
        } else {
          questions = [];
        }
      } catch (parseError) {
        logger.error('Error parsing questions:', parseError);
        return apiResponse.ErrorResponse(
          res,
          "Invalid questions format. Please provide valid JSON array."
        );
      }
    }
 
    const createdItem = new QuestModel(itemDetails);

    createdItem.save(async (err) => {
      if (err) {
        return apiResponse.ErrorResponse(
          res,
          "System went wrong, Kindly try again later"
        );
      }
      
      const quizes = buildQuestQuizRowsFromQuestions(
        questions,
        req.files,
        createdItem._id
      );

      QuestQuizModel.insertMany(quizes)
        .then(function () {
          return apiResponse.successResponseWithData(
            res,
            "Quest created successfully",
            {
              quest: createdItem,
              quest_context: createdItem.quest_context,
              activity_linked: createdItem.activity_id ? true : false
            }
          );
        });
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const updateQuestData = async (req, res, next) => {
  try {
    const { ...itemDetails } = req.body;
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return apiResponse.ErrorResponse(
        res,
        "Invalid Data"
      );
    }

    const existingQuest = await QuestModel.findById(req.params.id);
    if (!existingQuest) {
      return apiResponse.ErrorResponse(
        res,
        "Quest not found"
      );
    }

    itemDetails.reward_file = resolveQuestMediaUrl(
      req,
      "reward",
      "reward_file_url",
      existingQuest.reward_file || ""
    );
    itemDetails.reward_preview = resolveQuestMediaUrl(
      req,
      "reward_preview",
      "reward_preview_url",
      existingQuest.reward_preview || ""
    );
    itemDetails.reward_title = rewardTitleFromReq(
      req,
      existingQuest.reward_title || ""
    );
    itemDetails.quest_image = resolveQuestMediaUrl(
      req,
      "quest_file",
      "quest_image_url",
      existingQuest.quest_image || ""
    );
    delete itemDetails.questions;
    delete itemDetails.quest_image_url;
    delete itemDetails.reward_file_url;
    delete itemDetails.reward_preview_url;
    if (itemDetails.mythica_ID === "" || itemDetails.mythica_ID === "null") {
      itemDetails.mythica_ID = existingQuest.mythica_ID || null;
    } else if (
      itemDetails.mythica_ID &&
      !ObjectId.isValid(itemDetails.mythica_ID)
    ) {
      return apiResponse.badRequestResponse(res, "Invalid Mythica");
    }
    if (itemDetails.activity_id === "" || itemDetails.activity_id === "null") {
      itemDetails.activity_id = null;
    }
    if (itemDetails.level_increase === "" || itemDetails.level_increase == null) {
      itemDetails.level_increase = existingQuest.level_increase || 0;
    }
    if (itemDetails.description !== undefined) {
      itemDetails.description = String(itemDetails.description || "").slice(0, 200);
    }
    try {
      await assertUploadedStationImages(req);
      const newQuestImage =
        req.files?.quest_file?.[0]?.location || req.body?.quest_image_url;
      if (newQuestImage) {
        await assertMinWidthUrl(newQuestImage);
      }
      const existingQuizzes = await QuestQuizModel.find({
        quest_id: req.params.id,
      }).select("answer_image");
      const existingImages = new Set(
        existingQuizzes.map((q) => q.answer_image).filter(Boolean)
      );
      for (const question of questionsFromBody(req.body.questions)) {
        if (
          question?.answer_image &&
          !existingImages.has(question.answer_image)
        ) {
          await assertMinWidthUrl(question.answer_image);
        }
      }
    } catch (ruleErr) {
      return imageRuleError(res, apiResponse, ruleErr);
    }

    const questType = itemDetails.quest_type || existingQuest.quest_type;
    if (["image", "video"].includes(questType) && !itemDetails.quest_image) {
      return apiResponse.ErrorResponse(
        res,
        "Quest file is required for image and video quests. The file may be too large or the upload failed."
      );
    }

    if (req.body.has_mystic !== undefined || req.body.hasMystic !== undefined) {
      itemDetails.has_mystic = parseHasMystic(
        req.body.has_mystic ?? req.body.hasMystic,
        itemDetails.mythica_ID !== undefined
          ? itemDetails.mythica_ID
          : existingQuest.mythica_ID
      );
      if (!itemDetails.has_mystic) {
        itemDetails.mythica_ID = null;
      }
    }
    
    // Safely parse questions with error handling
    var questions = [];
    if (req.body.questions) {
      try {
        // If it's already an object/array, use it directly
        if (typeof req.body.questions === 'string') {
          questions = JSON.parse(req.body.questions);
        } else if (Array.isArray(req.body.questions)) {
          questions = req.body.questions;
        } else {
          questions = [];
        }
      } catch (parseError) {
        logger.error('Error parsing questions:', parseError);
        return apiResponse.ErrorResponse(
          res,
          "Invalid questions format. Please provide valid JSON array."
        );
      }
    }
    
    const updatedAdmin = await QuestModel.findByIdAndUpdate(
      req.params.id,
      itemDetails,
      {
        new: true,
      }
    );
       // Something went wrong kindly try again later
       if (!updatedAdmin) {
        return apiResponse.ErrorResponse(
          res,
          "Something went wrong, Kindly try again later"
        );
      }
  
  
      await QuestQuizModel.deleteMany({quest_id: new ObjectId(req.params.id)});
      const quizes = buildQuestQuizRowsFromQuestions(
        questions,
        req.files,
        req.params.id
      );
    QuestQuizModel.insertMany(quizes)
      .then(function () {

        return apiResponse.successResponseWithData(
          res,
          "updated successfully"
        );
      });
      // return apiResponse.successResponseWithData(
      //   res,
      //   "Created successfully",
      //   createdItem
      // );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const createQuestQuiz = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return apiResponse.ErrorResponse(
        res,
        "Invalid Data"
      );
    }
    const quizes = [];
    if(req?.files?.option1 && req.files.option1.length > 0){
      let d = {
        answer_image: req.files.option1[0].location,
          correct_option: req.body.correct == 'option1' ? true : false,
          quest_id: req.body?.quest_id
      }
      quizes.push(d);
    }
    if(req?.files?.option2 && req.files.option2.length > 0){
      let d = {
        answer_image: req.files.option2[0].location,
          correct_option: req.body.correct == 'option2' ? true : false,
          quest_id: req.body?.quest_id
      }
      quizes.push(d);
    }
    if(req?.files?.option3 && req.files.option3.length > 0){
      let d = {
        answer_image: req.files.option3[0].location,
          correct_option: req.body.correct == 'option3' ? true : false,
          quest_id: req.body?.quest_id
      }
      quizes.push(d);
    }
    if(req?.files?.option4 && req.files.option4.length > 0){
      let d = {
        answer_image: req.files.option4[0].location,
          correct_option: req.body.correct == 'option4' ? true : false,
          quest_id: req.body?.quest_id
      }
      quizes.push(d);
    }
    if(req?.files?.option5 && req.files.option5.length > 0){
      let d = {
        answer_image: req.files.option5[0].location,
          correct_option: req.body.correct == 'option5' ? true : false,
          quest_id: req.body?.quest_id
      }
      quizes.push(d);
    }
    QuestQuizModel.insertMany(quizes)
      .then(function () {

        return apiResponse.successResponseWithData(
          res,
          "Created successfully"
        );
      });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const updateQuestQuiz = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return apiResponse.ErrorResponse(
        res,
        "Invalid Data"
      );
    }
   
    QuestQuizModel.insertMany(req.body)
      .then(function () {
        return apiResponse.successResponseWithData(
          res,
          "Update successfully"
        );
      });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getQuests = async (req, res, next) => {
  try {
    const { activity_id, quest_context } = req.query;
    
    let filter = { status: 'active' };
    
    // Filter by activity if provided
    if (activity_id) {
      filter.activity_id = new ObjectId(activity_id);
    }
    
    // Filter by quest context if provided
    if (quest_context) {
      filter.quest_context = quest_context;
    }
    
    // Handle user type filtering
    if (req.user) {
      if (req.user.user_type === 'partner') {
        // Partners see: their own quests + quests linked to their activities
    
        const partnerActivities = await ActivityModel.find({ 
          partner_id: req.user.id 
        }).select('_id');
        
        const partnerActivityIds = partnerActivities.map(activity => activity._id);
        
        filter.$or = [
          { created_by: new ObjectId(req.user.id) }, // Their own quests
          { activity_id: { $in: partnerActivityIds } } // Quests linked to their activities
        ];
      }
      // Admin sees all quests (no additional filter needed)
      // Family users see all quests (no additional filter needed)
    }
    
    const quests = await QuestModel.find(filter).sort({ created_at: -1 })
    .populate([
      {
          path: 'mythica_ID'
      },
      {
          path: 'quest_group_id', select: { quest_group_name: 1, group_package: 1, qr_code: 1 }
      },
      {
          path: 'activity_id', 
          select: { title: 1, partner_id: 1 },
          populate: {
            path: 'partner_id',
            select: 'first_name last_name partner_profile.business_name'
          }
      },
      {
          path: 'created_by',
          select: 'first_name last_name partner_profile.business_name'
      }
    ]);
    
    return res.json({
      status: true,
      message: "Data Found",
      data: await questHelper.getAllQuests(quests)
    })
  } catch (err) {
    logger.error(err);
    next(err);
  }
};
const getQuestsSubAdmin = async (req, res, next) => {
  try {
    
    const quests = await QuestModel.find({created_by: new ObjectId(req.user.id), status: 'active'}).sort({ created_at: -1 })
    .populate('mythica_ID');


    return res.json({
      status: true,
      message: "Data Found",
      data: await questHelper.getAllQuests(quests)
    })
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const unlockQuestForUser = async (req, res, next) => {
  try {
    const parsedQr = parseQuestQrCodeInput(req.body.qr_code);
    if (!parsedQr?.qr_code) {
      return apiResponse.ErrorResponse(res, "QR code data is required");
    }

    const quest_password = req.body.quest_password ?? parsedQr.quest_password;

    const quest = await findActiveQuestFromScan(parsedQr, [
      {
          path: 'mythica_ID', select: {
              creature_id: 1
          }
      }])
    if (!quest) {
      return apiResponse.notFoundResponse(
        res,
        "Not found!"
      );
    }

    // Check if quest has password protection
    if (quest.quest_password) {
      if (!quest_password) {
        return apiResponse.ErrorResponse(
          res,
          "Password required for this quest"
        );
      }
      if (quest.quest_password !== quest_password) {
        return apiResponse.ErrorResponse(
          res,
          "Incorrect password"
        );
      }
    }

    const paymentBlock = await requireQuestGroupPurchase(req, res, quest);
    if (paymentBlock) {
      return paymentBlock;
    }

    const questQuiz = await QuestQuizModel.find({quest_id: new ObjectId(quest?._id)});
    const userQuest = await UserQuestModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: new ObjectId(quest?._id),
    });

    // Allow re-scanning the same quest QR — return quest data instead of blocking
    if (userQuest) {
      return apiResponse.successResponseWithData(
        res,
        "Quest already unlocked",
        buildUnlockQuestResponse(quest, questQuiz, userQuest)
      );
    }

    // Multiple quests can be unlocked in parallel; no previous-quest completion required
    const itemToAdd = {
      user_id: req.user.id,
      quest_id: quest?._id
    };
    const createdItem = new UserQuestModel(itemToAdd);

    createdItem.save(async (err) => {
      if (err) {
        return apiResponse.ErrorResponse(
          res,
          "System went wrong, Kindly try again later"
        );
      }
      return apiResponse.successResponseWithData(
        res,
        "Created successfully",
        buildUnlockQuestResponse(quest, questQuiz, createdItem)
      );
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};


const getPlayerQuests = async (req, res, next) => {
  try {
    const status = req.params.status;
    const user_id = req.user.id;
    let quests = null;
    if(status == "all"){
      quests = await UserQuestModel.find({user_id: new ObjectId(user_id)}).sort({ created_at: -1 })
    } else {
      quests = await UserQuestModel.find({user_id: new ObjectId(user_id),status: status}).sort({ created_at: -1 })
    }
    return res.json({
      status: true,
      message: "Data Found",
      data: await questHelper.getAllPlayerQuests(quests)
    })
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getQuestById = async (req, res, next) => {
  try {
    const id = req.params.id;

    const quest = await QuestModel.findOne({_id: new ObjectId(id)})
    .populate('mythica_ID');
    const questQuiz = await QuestQuizModel.find({quest_id: new ObjectId(id)});

    if(!quest){
      return apiResponse.ErrorResponse(
        res,
        "Quest not found"
      );
    }

    let groupAccess = {
      quest_group_id: quest.quest_group_id || null,
      needs_purchase: false,
      is_purchased: false,
      expires_at: null,
      group_package: null,
    };
    if (quest.quest_group_id && req.user?.id) {
      const group = await QuestGroupModel.findById(quest.quest_group_id);
      const paidGroup = group?.price_level && group.price_level !== "Free";
      const valid = paidGroup
        ? await getValidQuestGroupPurchase(req.user.id, quest.quest_group_id)
        : { expiresAt: null };
      groupAccess = {
        quest_group_id: quest.quest_group_id,
        needs_purchase: paidGroup ? !valid : false,
        is_purchased: paidGroup ? !!valid : true,
        expires_at: valid?.expiresAt || null,
        group_package: group?.group_package || "Bronze",
        quest_group_name: group?.quest_group_name || null,
        payment_qr_code: group?.qr_code || null,
      };
    }

    return res.json({
      status: true,
      message: "Data Found",
      data: {quest, questQuiz, group_access: groupAccess}
    })
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const completeQuest = async (req, res, next) => {
  try {
    const id = req.params.id;
    const user_answer = req.body.user_answer ?? null;
    // if(!user_answer) {
    //   return apiResponse.ErrorResponse(
    //     res,
    //     "Answer is required"
    //   );
    // }

    const quest = await QuestModel.findOne({_id: new ObjectId(id)});
    if(!quest){
      return apiResponse.ErrorResponse(
        res,
        "Quest not found"
      );
    }
    const paymentBlock = await requireQuestGroupPurchase(req, res, quest);
    if (paymentBlock) {
      return paymentBlock;
    }
    // const questOption = await QuestQuizModel.findOne({_id: new ObjectId(user_answer), quest_id: new ObjectId(id)});
    // if(!questOption){
    //   return apiResponse.ErrorResponse(
    //     res,
    //     "No Option found"
    //   );
    // }
    const userQuest = await UserQuestModel.findOne({user_id: new ObjectId(req.user.id), quest_id: new ObjectId(id)});
    if(!userQuest){
      return apiResponse.ErrorResponse(
        res,
        "Please add quest to user first"
      );
    }
    if(userQuest?.status == 'completed' || userQuest?.status == 'claimed'){
      return apiResponse.ErrorResponse(
        res,
        "Quest already completed"
      );
    }

    // Optional mystic: when has_mystic is false (or no creature linked),
    // complete without requiring creature capture verification.
    const hasMystic =
      quest.has_mystic !== undefined && quest.has_mystic !== null
        ? Boolean(quest.has_mystic)
        : Boolean(quest.mythica_ID);

    if (hasMystic) {
      const creatureCaptured =
        req.body.creature_captured === true ||
        req.body.creature_captured === "true" ||
        req.body.mystic_captured === true ||
        req.body.mystic_captured === "true" ||
        Boolean(req.body.mythica_distinguisher) ||
        Boolean(req.body.creature_id);
      // Soft check: Unity may send capture confirmation; if omitted we still
      // award rewards for backward compatibility with older clients.
      if (
        req.body.require_capture === true ||
        req.body.require_capture === "true"
      ) {
        if (!creatureCaptured) {
          return apiResponse.validationErrorWithData(
            res,
            "Creature capture is required to complete this quest"
          );
        }
      }
    }

    const findCorrectOption = await QuestQuizModel.findOne({ quest_id: new ObjectId(id), correct_option: true });
   // if(findCorrectOption?._id == user_answer){
      await UserQuestModel.findOneAndUpdate(
        { quest_id: id, user_id: req.user.id },
        {
          submitted_answer: user_answer,
          status: 'claimed'
        },
        { upsert: true, new: true }
      );
      const user = await userModel.findOne({_id: new ObjectId(req.user.id)});
      var items = {
        user_id: req.user.id,
        quest_id: quest?._id,
      };
      if (hasMystic) {
        items.mythica_distinguisher = generateUniqueID();
      }
      const createdItem = new TransactionModel(items);
  
      createdItem.save(async (err) => {})
      return apiResponse.successResponseWithData(
        res,
        "Quest completed",
        {
          has_mystic: hasMystic,
          mystic_awarded: hasMystic,
        }
      );
    // } else {
    //   return apiResponse.successResponse(
    //     res,
    //     "You gave wrong answer. Quest Claim not successful"
    //   );
    // }
 

  } catch (err) {
    logger.error(err);
    next(err);
  }
};

function generateUniqueID() {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const length = 6; // You can adjust the length as needed
  let uniqueID = '';
  
  for (let i = 0; i < length; i++) {
    uniqueID += characters.charAt(Math.floor(Math.random() * characters.length));
  }

  return uniqueID;
}

const getQuestAnalytics = async (req, res, next) => {
  try {
    let filter = {};
    let activeFilter = { status: "active", deleted: false };
    let deletedFilter = { status: 'deleted' };

    // Apply user-specific filtering
    if (req.user) {
      if (req.user.user_type === 'partner') {
        // Partners see: their own quests + quests linked to their activities
        const partnerActivities = await ActivityModel.find({ 
          partner_id: req.user.id 
        }).select('_id');
        
        const partnerActivityIds = partnerActivities.map(activity => activity._id);
        
        const partnerFilter = {
          $or: [
            { created_by: new ObjectId(req.user.id) }, // Their own quests
            { activity_id: { $in: partnerActivityIds } } // Quests linked to their activities
          ]
        };

        filter = partnerFilter;
        activeFilter = { ...activeFilter, ...partnerFilter };
        deletedFilter = { ...deletedFilter, ...partnerFilter };
      }
      // Admin sees all quests (no additional filter needed)
    }

    const quests = await QuestModel.find(filter);
    const active = await QuestModel.find(activeFilter);
    const deleted = await QuestModel.find(deletedFilter);

    // Additional analytics for partners/admins
    let additionalData = {};
    
    if (req.user?.user_type === 'partner') {
      // Partner-specific analytics
      const standaloneQuests = await QuestModel.find({
        ...filter,
        quest_context: 'standalone'
      });
      const activityLinkedQuests = await QuestModel.find({
        ...filter,
        quest_context: 'activity_linked'
      });

      additionalData = {
        standalone_quests: standaloneQuests.length,
        activity_linked_quests: activityLinkedQuests.length,
        my_activities_count: (await ActivityModel.find({ partner_id: req.user.id })).length
      };
    } else if (req.user?.user_type === 'admin') {
      // Admin-specific analytics
      const standaloneQuests = await QuestModel.find({ quest_context: 'standalone' });
      const activityLinkedQuests = await QuestModel.find({ quest_context: 'activity_linked' });
      const questsByPartners = await QuestModel.aggregate([
        { $match: { created_by: { $exists: true } } },
        { $group: { _id: "$created_by", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 }
      ]);

      additionalData = {
        standalone_quests: standaloneQuests.length,
        activity_linked_quests: activityLinkedQuests.length,
        top_quest_creators: questsByPartners.length
      };
    }

    return res.json({
      status: true,
      data: {
        quests: quests.length,
        active: active.length,
        deleted: deleted.length
      }
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const deleteQuest = async (req, res, next) => {
  try {
    
    const findDraftQuests = await UserQuestModel.find({quest_id: new ObjectId(req.params.id), status: { $in: ['unlocked', 'inprogress'] } });
    if (findDraftQuests.length > 0) {
      return apiResponse.ErrorResponse(
        res,
        "Quest is currently unlocked/ inprogress and can not be deleted"
      );
    }
    const updatedAdmin = await QuestModel.findByIdAndUpdate(
      req.params.id,
      {status: 'deleted'},
      {
        new: true,
      }
    );
    // Something went wrong kindly try again later
    if (!updatedAdmin) {
      return apiResponse.ErrorResponse(
        res,
        "Something went wrong, Kindly try again later"
      );
    }


    return apiResponse.successResponse(
      res,
      "Quest Deleted"
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const updateQuest = async (req, res, next) => {
  try {
  
    const updatedAdmin = await QuestModel.findByIdAndUpdate(
      req.params.id,
      req.body,
      {
        new: true,
      }
    );
    // Something went wrong kindly try again later
    if (!updatedAdmin) {
      return apiResponse.ErrorResponse(
        res,
        "Something went wrong, Kindly try again later"
      );
    }


    return apiResponse.successResponseWithData(
      res,
      "Quest Updated",
      updatedAdmin
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const top10Players = async (req, res, next) => {
  try {
    const counts = await TransactionModel.aggregate([
      {
        $group: {
          _id: { user_id: "$user_id", mission_id: "$quest_id" },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { count: -1 }
      }
    ]);
    const top10Threshold = counts[9]?.count || 0;
    const topPlayers = await TransactionModel.aggregate([
      {
        $match: {
          quest_id: { $exists: true, $ne: null } // Filter records that have a mission_id
        }
      },
      {
        $group: {
          _id: "$user_id", // Group by user_id only
          count: { $sum: 1 }
        }
      },
      {
        $match: { count: { $gte: top10Threshold } }
      },
      {
        $sort: { count: -1 }
      },
      {
        $lookup: {
          from: 'users', // The collection name for the User model
          let: { userId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: [{ $toString: "$_id" }, { $toString: "$$userId" }]
                }
              }
            },
            {
              $project: {
                username: 1,
                image: 1,
                profile_picture_id: 1,
                avatar_data: 1
              }
            }
          ],
          as: 'user'
        }
      },
      {
        $unwind: "$user"
      },
      {
        $project: {
          _id: 0,
          count: 1,
          username: "$user.username", // Include only the username field from the user,
          icon: "$user.image",
          profile_picture_id: {
            $convert: {
              input: "$user.profile_picture_id",
              to: "int",
              onError: null,
              onNull: null
            }
          },
          avatar_data: "$user.avatar_data"
        }
      },
      {
        $limit: 10 // Ensure we limit to 10 results in case of ties at the threshold
      }
    ]);

    return apiResponse.successResponseWithData(
      res,
      "Data Found",
      topPlayers
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const GROUP_PRICE_LEVELS = ["Free", "1.99", "2.99", "4.99", "6.99", "9.99"];

function normalizeGroupPriceLevel(value) {
  const key = String(value || "Free").trim();
  return GROUP_PRICE_LEVELS.includes(key) ? key : null;
}

const createQuestGroup = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return apiResponse.ErrorResponse(
        res,
        "Invalid Data"
      );
    }
    const priceLevel = normalizeGroupPriceLevel(req.body.price_level);
    if (!priceLevel) {
      return apiResponse.ErrorResponse(res, "Invalid price_level");
    }
    const imageFile = req.files?.image?.[0];
    if (!imageFile?.location) {
      return apiResponse.ErrorResponse(res, "Group image is required");
    }
    if (imageFile.size && imageFile.size > 2 * 1024 * 1024) {
      return apiResponse.ErrorResponse(res, "Group image must be at most 2 MB");
    }
    try {
      await assertGroupImageUrl(imageFile.location);
    } catch (ruleErr) {
      return imageRuleError(res, apiResponse, ruleErr);
    }
    const description = String(req.body.description || "").slice(0, 200);
    const itemDetails = {
      quest_group_name: req.body.quest_group_name,
      no_of_crypes: req.body.no_of_crypes,
      group_package: ["Bronze", "Silver", "Gold"].includes(req.body.group_package)
        ? req.body.group_package
        : "Bronze",
      qr_code: req.body.qr_code,
      price_level: priceLevel,
      description,
      image: imageFile.location,
      reward_file: req.files["reward"] ? req.files["reward"][0].location : "",
      reward_title: rewardTitleFromReq(req),
      reward_preview: resolveQuestMediaUrl(
        req,
        "reward_preview",
        "reward_preview_url"
      ),
      level_increase: parseInt(req.body.level_increase, 10) || 0,
    };
    if (!itemDetails.qr_code) {
      itemDetails.qr_code = generateQuestGroupPaymentQr();
    }
    const createdItem = new QuestGroupModel(itemDetails);

    createdItem.save(async (err) => {
      if (err) {
        return apiResponse.ErrorResponse(
          res,
          "System went wrong, Kindly try again later"
        );
      }
      return apiResponse.successResponseWithData(
        res,
        "Created successfully",
        createdItem
      );
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getAllQuestGroups = async (req, res, next) => {
  try {
    const quests = await QuestGroupModel.find({status: 'active'}).sort({ created_at: -1 });
    for (const group of quests) {
      await ensureQuestGroupPaymentQr(group);
    }
    const isAppPlayer = req.user?.user_type === "user";
    return res.json({
      status: true,
      message: "Data Found",
      data: await questHelper.getAllQuestGroups(quests, {
        userId: isAppPlayer ? req.user.id : null,
        hideUnpurchasedQuests: isAppPlayer,
      })
    })
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const addQuestToGroup = async (req, res, next) => {
  try {
    const quest_id = req.body.quest_id;
    const quest_group_id = req.body.quest_group_id;

    const userQuest = await QuestModel.findOne({_id: new ObjectId(quest_id)});
    if(userQuest && userQuest.quest_group_id != undefined){
      return apiResponse.ErrorResponse(
        res,
        "Quest already added in a group"
      );
    }
    let position = parseInt(req.body.position, 10);
    if (!Number.isFinite(position) || position < 1) {
      const existingCount = await QuestModel.countDocuments({
        quest_group_id: new ObjectId(quest_group_id),
        status: "active",
      });
      position = existingCount + 1;
    }
    const updatedGroup = await QuestModel.findByIdAndUpdate(
      quest_id,
      { quest_group_id: quest_group_id, position },
      {
        new: true,
      }
    );
       // Something went wrong kindly try again later
       if (!updatedGroup) {
        return apiResponse.ErrorResponse(
          res,
          "Something went wrong, Kindly try again later"
        );
      }
      return apiResponse.successResponse(
        res,
        "Quest Added to Group"
      );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const updateQuestPosition = async (req, res, next) => {
  try {
    const questId = req.body.quest_id;
    const position = parseInt(req.body.position, 10);
    if (!questId || !ObjectId.isValid(questId) || !Number.isFinite(position) || position < 1) {
      return apiResponse.ErrorResponse(res, "quest_id and position are required");
    }
    const quest = await QuestModel.findById(questId);
    if (!quest || !quest.quest_group_id) {
      return apiResponse.ErrorResponse(res, "Quest is not assigned to a group");
    }
    quest.position = position;
    await quest.save();
    return apiResponse.successResponseWithData(res, "Position updated", {
      quest_id: quest._id,
      position: quest.position,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const editQuestGroup = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return apiResponse.validationErrorWithData(res, "Invalid quest group id");
    }
    const existing = await QuestGroupModel.findById(id);
    if (!existing || existing.status === "deleted") {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }

    const update = {};
    if (req.body.quest_group_name !== undefined) {
      update.quest_group_name = req.body.quest_group_name;
    }
    if (req.body.no_of_crypes !== undefined) {
      update.no_of_crypes = req.body.no_of_crypes;
    }
    if (req.body.group_package) {
      update.group_package = req.body.group_package;
    }
    if (req.body.qr_code) {
      update.qr_code = req.body.qr_code;
    }
    if (req.body.description !== undefined) {
      update.description = String(req.body.description || "").slice(0, 200);
    }
    if (req.body.price_level !== undefined) {
      const priceLevel = normalizeGroupPriceLevel(req.body.price_level);
      if (!priceLevel) {
        return apiResponse.ErrorResponse(res, "Invalid price_level");
      }
      update.price_level = priceLevel;
    }
    const uploadedReward = req.files?.reward?.[0] || req.files?.reward_file?.[0];
    if (uploadedReward?.location) {
      update.reward_file = uploadedReward.location;
    }
    if (req.body.reward_title !== undefined) {
      update.reward_title = rewardTitleFromReq(req);
    }
    const uploadedPreview = req.files?.reward_preview?.[0];
    if (uploadedPreview?.location) {
      update.reward_preview = uploadedPreview.location;
    } else if (req.body.reward_preview_url) {
      update.reward_preview = String(req.body.reward_preview_url);
    }
    if (req.body.level_increase !== undefined) {
      update.level_increase = parseInt(req.body.level_increase, 10) || 0;
    }
    const uploadedImage = req.files?.image?.[0];
    if (uploadedImage?.location) {
      if (uploadedImage.size && uploadedImage.size > 2 * 1024 * 1024) {
        return apiResponse.ErrorResponse(res, "Group image must be at most 2 MB");
      }
      try {
        await assertGroupImageUrl(uploadedImage.location);
      } catch (ruleErr) {
        return imageRuleError(res, apiResponse, ruleErr);
      }
      update.image = uploadedImage.location;
    }

    const updated = await QuestGroupModel.findByIdAndUpdate(id, update, {
      new: true,
    });
    return apiResponse.successResponseWithData(
      res,
      "Quest group updated successfully",
      updated
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const deleteQuestGroup = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return apiResponse.validationErrorWithData(res, "Invalid quest group id");
    }
    const existing = await QuestGroupModel.findById(id);
    if (!existing) {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }
    await QuestGroupModel.findByIdAndUpdate(id, { status: "deleted" });
    await QuestModel.updateMany(
      { quest_group_id: new ObjectId(id) },
      { $unset: { quest_group_id: 1 } }
    );
    return apiResponse.successResponse(res, "Quest group deleted");
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getQuestGroupById = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return apiResponse.validationErrorWithData(res, "Invalid quest group id");
    }
    const group = await QuestGroupModel.findById(id);
    if (!group || group.status === "deleted") {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }
    await ensureQuestGroupPaymentQr(group);
    return apiResponse.successResponseWithData(res, "Quest group found", group);
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const purchaseQuestGroup = async (req, res, next) => {
  try {
    const qr_code = req.body?.qr_code || req.params.qr_code;
    const packageName = req.body?.package || req.query.package || req.params.group_package;
    const receipt = req.body?.receipt || req.body?.receipt_data || "";
    const appleTransactionId =
      req.body?.apple_transaction_id || req.body?.transaction_id || "";

    if (!qr_code) {
      return apiResponse.validationErrorWithData(res, "QR code is required");
    }

    const questgroup = await QuestGroupModel.findOne({
      qr_code: qr_code,
      status: "active",
    });
    if (!questgroup) {
      return apiResponse.notFoundResponse(
        res,
        "No Group found with this QR Code!"
      );
    }

    const valid = await getValidQuestGroupPurchase(req.user.id, questgroup._id);
    if (valid) {
      return apiResponse.successResponseWithData(
        res,
        "Quest group already purchased",
        {
          needs_purchase: false,
          already_purchased: true,
          quest_group_id: questgroup._id,
          group_package: questgroup.group_package || valid.purchase.package,
          expires_at: valid.expiresAt,
        }
      );
    }

    const chosenPackage = ["Bronze", "Silver", "Gold"].includes(packageName)
      ? packageName
      : questgroup.group_package || "Bronze";
    const expiresAt = purchaseExpiry();

    const existingExpired = await QuestPurchaseModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_group_id: new ObjectId(questgroup._id),
    }).sort({ created_at: -1 });

    let purchase;
    if (existingExpired) {
      if (!existingExpired.purchase_id) {
        existingExpired.purchase_id = `${req.user.id}-${questgroup._id}-${Date.now()}`;
      }
      existingExpired.package = chosenPackage;
      existingExpired.status = "active";
      existingExpired.purchased_at = new Date();
      existingExpired.expires_at = expiresAt;
      existingExpired.receipt = receipt;
      existingExpired.apple_transaction_id = appleTransactionId;
      purchase = await existingExpired.save();
    } else {
      purchase = await QuestPurchaseModel.create({
        purchase_id: `${req.user.id}-${questgroup._id}-${Date.now()}`,
        user_id: req.user.id,
        quest_group_id: questgroup._id,
        package: chosenPackage,
        purchased_at: new Date(),
        expires_at: expiresAt,
        receipt,
        apple_transaction_id: appleTransactionId,
        status: "active",
      });
    }

    await ensureUserQuestGroupProgress(req.user.id, questgroup._id);

    try {
      if (req.user.email) {
        await sendEmail({
          to: req.user.email,
          subject: `Quest group unlocked - ${questgroup.quest_group_name}`,
          template: "quest-purchase",
          useIonos: true,
          data: {
            customerName: req.user.username || req.user.first_name || "there",
            questGroupName: questgroup.quest_group_name,
            packageName: chosenPackage,
            expiresAt: expiresAt.toISOString(),
            transactionId: appleTransactionId,
          },
        });
        purchase.invoice_email_sent = true;
        await purchase.save();
      }
    } catch (emailErr) {
      logger.error(emailErr);
    }

    return apiResponse.successResponseWithData(res, "Quest Group purchased", {
      needs_purchase: false,
      already_purchased: true,
      quest_group_id: questgroup._id,
      group_package: chosenPackage,
      expires_at: expiresAt,
      purchase_id: purchase.purchase_id || purchase._id,
    });
  } catch (err) {
    logger.error(err);
    if (err?.code === 11000) {
      return apiResponse.conflictResponse(
        res,
        "This quest group purchase could not be saved. Please retry."
      );
    }
    return apiResponse.ErrorResponse(
      res,
      err?.message || "Failed to purchase quest group"
    );
  }
};

const getActivityQuests = async (req, res, next) => {
  try {
    const activity_id = req.params.activity_id;
    
    const quests = await QuestModel.find({
      activity_id: new ObjectId(activity_id),
      status: 'active'
    }).sort({ created_at: -1 })
    .populate([
      {
          path: 'mythica_ID'
      },
      {
          path: 'activity_id', select: { title: 1 }
      }
    ]);
    
    return res.json({
      status: true,
      message: "Activity quests found",
      data: await questHelper.getAllQuests(quests)
    })
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

/** All active quests belonging to a quest group (by QuestGroup _id). */
const getQuestsByGroupId = async (req, res, next) => {
  try {
    const { questGroupId } = req.params;
    if (!questGroupId || !ObjectId.isValid(questGroupId)) {
      return apiResponse.ErrorResponse(res, "Valid questGroupId is required");
    }

    const groupExists = await QuestGroupModel.findById(questGroupId).select("_id");
    if (!groupExists) {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }

    const quests = await QuestModel.find({
      quest_group_id: new ObjectId(questGroupId),
      status: "active",
    })
      .sort({ position: 1, created_at: 1 })
      .populate([
        { path: "mythica_ID" },
        { path: "quest_group_id", select: { quest_group_name: 1, group_package: 1, qr_code: 1 } },
        {
          path: "activity_id",
          select: { title: 1, partner_id: 1 },
          populate: {
            path: "partner_id",
            select: "first_name last_name partner_profile.business_name",
          },
        },
        {
          path: "created_by",
          select: "first_name last_name partner_profile.business_name",
        },
      ]);

    return res.json({
      status: true,
      message: quests.length ? "Quests found" : "No quests in this group",
      data: await questHelper.getAllQuests(quests),
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};
const scanQuestQRCode = async (req, res, next) => {
  try {
    const { qr_code } = req.body;

    const parsedData = parseQuestQrCodeInput(qr_code);
    if (!parsedData?.qr_code) {
      return apiResponse.validationErrorWithData(
        res,
        "QR code data is required"
      );
    }

    const questGroup = parsedData.qr_code
      ? await QuestGroupModel.findOne({
          qr_code: parsedData.qr_code,
          status: "active",
        })
      : null;
    if (questGroup) {
      const paidGroup =
        questGroup.price_level && questGroup.price_level !== "Free";
      const valid = paidGroup
        ? await getValidQuestGroupPurchase(req.user.id, questGroup._id)
        : { expiresAt: null };
      if (!valid) {
        return apiResponse.successResponseWithData(
          res,
          "Quest group payment required",
          groupPayload(questGroup, {
            scan_type: "quest_group_payment",
            already_purchased: false,
          })
        );
      }
      const groupedQuests = await QuestModel.find({
        quest_group_id: questGroup._id,
        status: "active",
      }).select("qr_code quest_title _id");
      return apiResponse.successResponseWithData(
        res,
        "Quest group already purchased",
        {
          scan_type: "quest_group_payment",
          needs_purchase: false,
          already_purchased: true,
          quest_group_id: questGroup._id,
          quest_group_name: questGroup.quest_group_name,
          group_package: questGroup.group_package || "Bronze",
          qr_code: questGroup.qr_code,
          expires_at: valid.expiresAt,
          quests: groupedQuests,
        }
      );
    }

    const quest = await findActiveQuestFromScan(parsedData);

    if (!quest) {
      return apiResponse.notFoundResponse(
        res,
        "No quest found with this QR code"
      );
    }

    const paymentBlock = await requireQuestGroupPurchase(req, res, quest);
    if (paymentBlock) {
      return paymentBlock;
    }

    const userQuest = await UserQuestModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: quest._id,
    }).select("status");

    const result = {
      scan_type: "quest",
      needs_purchase: false,
      qr_code: quest.qr_code,
      quest_password: quest.quest_password || null,
      has_password: !!(quest.quest_password && quest.quest_password.trim() !== ""),
      quest_id: quest._id,
      quest_group_id: quest.quest_group_id || null,
      already_unlocked: !!userQuest,
      user_quest_status: userQuest?.status ?? null,
    };

    return apiResponse.successResponseWithData(
      res,
      "QR code scanned successfully",
      result
    );

  } catch (err) {
    logger.error(err);
    next(err);
  }
};
const confirmQuestQRCode = async (req, res, next) => {
  try {
    const { qr_code, quest_password } = req.body;

    const parsedData = parseQuestQrCodeInput(qr_code);
    if (!parsedData?.qr_code) {
      return apiResponse.ErrorResponse(
        res,
        "QR code data is required"
      );
    }

    const password = quest_password ?? parsedData.quest_password;
    if (!password) {
      return apiResponse.ErrorResponse(
        res,
        "Password is required"
      );
    }

    const quest = await findActiveQuestFromScan(parsedData);

    if (!quest || quest.quest_password !== password) {
      return apiResponse.notFoundResponse(
        res,
        "No quest found with this QR code"
      );
    }

    const paymentBlock = await requireQuestGroupPurchase(req, res, quest);
    if (paymentBlock) {
      return paymentBlock;
    }

    const userQuest = await UserQuestModel.findOne({
      user_id: new ObjectId(req.user.id),
      quest_id: quest._id,
    }).select("status");

    return apiResponse.successResponseWithData(
      res,
      "QR code verified successfully",
      {
        quest_id: quest._id,
        already_unlocked: !!userQuest,
        user_quest_status: userQuest?.status ?? null,
      }
    );

  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getPresignedUploadUrl = async (req, res, next) => {
  try {
    const { file_name, content_type, field_type, quest_title } = req.body;

    if (!file_name || !field_type) {
      return apiResponse.ErrorResponse(res, "file_name and field_type are required");
    }

    if (!ALLOWED_FIELD_TYPES.includes(field_type)) {
      return apiResponse.ErrorResponse(res, "Invalid field_type");
    }

    const lowerName = String(file_name).toLowerCase();
    const lowerType = String(content_type || "").toLowerCase();
    const isPdf = lowerName.endsWith(".pdf") || lowerType === "application/pdf";
    const isJpgPng =
      /\.(jpe?g|png)$/.test(lowerName) ||
      ["image/jpeg", "image/jpg", "image/png"].includes(lowerType);
    const isMp4 = lowerName.endsWith(".mp4") || lowerType === "video/mp4";
    if (field_type === "reward" && !isPdf) {
      return apiResponse.ErrorResponse(res, "Reward file must be a PDF");
    }
    if (field_type === "reward_preview" && !isJpgPng) {
      return apiResponse.ErrorResponse(res, "Reward preview must be JPG or PNG");
    }
    if (String(field_type).startsWith("option") && !isJpgPng) {
      return apiResponse.ErrorResponse(res, "Answer picture must be JPG or PNG");
    }
    if (field_type === "quest_file" && !isJpgPng && !isMp4) {
      return apiResponse.ErrorResponse(
        res,
        "Quest file must be JPG, PNG or MP4"
      );
    }

    const key = buildQuestFileKey({
      questTitle: quest_title,
      fieldType: field_type,
      fileName: file_name,
    });

    const presigned = createPresignedUploadUrl({
      key,
      contentType: content_type,
    });

    return apiResponse.successResponseWithData(
      res,
      "Presigned upload URL generated",
      {
        upload_url: presigned.uploadUrl,
        public_url: presigned.publicUrl,
        key: presigned.key,
        expires_in: presigned.expiresIn,
      }
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getQuestGroupPurchaseStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return apiResponse.validationErrorWithData(res, "Invalid quest group id");
    }
    const group = await QuestGroupModel.findById(id);
    if (!group || group.status === "deleted") {
      return apiResponse.notFoundResponse(res, "Quest group not found");
    }
    const paidGroup = group.price_level && group.price_level !== "Free";
    const valid = paidGroup
      ? await getValidQuestGroupPurchase(req.user.id, id)
      : { expiresAt: null };
    return apiResponse.successResponseWithData(res, "Purchase status", {
      quest_group_id: group._id,
      quest_group_name: group.quest_group_name,
      group_package: group.group_package || "Bronze",
      qr_code: group.qr_code,
      needs_purchase: paidGroup ? !valid : false,
      is_purchased: paidGroup ? !!valid : true,
      expires_at: valid?.expiresAt || null,
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getQuestGroupPurchases = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return apiResponse.validationErrorWithData(res, "Invalid quest group id");
    }
    const purchases = await QuestPurchaseModel.find({
      quest_group_id: new ObjectId(id),
    })
      .populate("user_id", "username email")
      .sort({ created_at: -1 });

    return res.json({
      status: true,
      message: purchases.length ? "Purchases found" : "No purchases yet",
      data: purchases.map((p) => ({
        id: p._id,
        username: p.user_id?.username || "",
        email: p.user_id?.email || "",
        package: p.package,
        purchased_at: p.purchased_at || p.created_at,
        expires_at: p.expires_at,
        is_active: p.expires_at ? new Date(p.expires_at).getTime() > Date.now() : false,
        apple_transaction_id: p.apple_transaction_id || "",
        invoice_email_sent: p.invoice_email_sent,
      })),
    });
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

const getMyQuestGroupPurchases = async (req, res, next) => {
  try {
    const purchases = await QuestPurchaseModel.find({
      user_id: new ObjectId(req.user.id),
    })
      .populate("quest_group_id", "quest_group_name group_package qr_code")
      .sort({ created_at: -1 });

    return apiResponse.successResponseWithData(
      res,
      "Your quest group purchases",
      purchases.map((p) => {
        const expiresAt = p.expires_at || null;
        return {
          id: p._id,
          quest_group_id: p.quest_group_id?._id || p.quest_group_id,
          quest_group_name: p.quest_group_id?.quest_group_name,
          group_package: p.package,
          purchased_at: p.purchased_at || p.created_at,
          expires_at: expiresAt,
          is_active: expiresAt ? new Date(expiresAt).getTime() > Date.now() : false,
        };
      })
    );
  } catch (err) {
    logger.error(err);
    next(err);
  }
};

module.exports = {
  createQuest,
  createQuestQuiz,
  getQuests,
  unlockQuestForUser,
  getPlayerQuests,
  getQuestById,
  completeQuest,
  deleteQuest,
  getQuestAnalytics,
  updateQuest,
  top10Players,
  updateQuestData,
  updateQuestQuiz,
  getQuestsSubAdmin,
  createQuestGroup,
  editQuestGroup,
  deleteQuestGroup,
  getQuestGroupById,
  getAllQuestGroups,
  addQuestToGroup,
  updateQuestPosition,
  purchaseQuestGroup,
  getQuestGroupPurchaseStatus,
  getQuestGroupPurchases,
  getMyQuestGroupPurchases,
  getActivityQuests,
  getQuestsByGroupId,
  scanQuestQRCode,
  confirmQuestQRCode,
  getPresignedUploadUrl,
};

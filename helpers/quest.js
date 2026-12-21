const ObjectID = require('mongodb').ObjectId;
var moment = require('moment');
const QuestQuizModel = require("../src/v1/models/questquiz.model");
const QuestModel = require("../src/v1/models/quest.model");
const QuestPurchaseModel = require("../src/v1/models/questpurchases.model");
const {
    buildQuestFileDisplayName,
    enrichQuestQuizWithFileNames,
} = require("./questFileNames");
const { getValidQuestGroupPurchase } = require("./questGroupPurchase");
const { fileTypeFromUrl } = require("./mcu12Media");
const { groupPriceLevel, groupStoreProductId } = require("./mcu13Quest");

module.exports.getAllQuests = async function (data) {
    const promiseArr = [];
    var result = [];
    return new Promise((resolve, reject) => {
        data.forEach(element => {
            promiseArr.push(
                new Promise(async (resolvve, rejectt) => {
                    var findQuestQuiz = await QuestQuizModel.find({quest_id: new ObjectID(element._id)})
                    const questTitle = element.quest_title ? element.quest_title : "";
                    var el = {
                        id: element._id,
                        quest_title: questTitle,
                        quest_question: element.quest_question,
                        qr_code: element.qr_code,
                        quest_password: element?.quest_password ? element?.quest_password : "",
                        quest_image: element.quest_image,
                        quest_image_name: buildQuestFileDisplayName(questTitle, element.quest_image),
                        file_type: fileTypeFromUrl(element.quest_image),
                        description: element.description || "",
                        position: element.position || null,
                        quest_type: element.quest_type,
                        no_of_xp: element.no_of_xp,
                        no_of_crypes: element.no_of_crypes,
                        reward_file: element.reward_file,
                        reward_file_name: buildQuestFileDisplayName(questTitle, element.reward_file, "reward"),
                        mythica: element?.mythica_ID?.creature_name,
                        quest_context: element.quest_context,
                        // Activity details if linked
                        activity_details: element.activity_id ? {
                            id: element.activity_id._id,
                            title: element.activity_id.title,
                            partner_name: element.activity_id.partner_id?.partner_profile?.business_name || 
                                         `${element.activity_id.partner_id?.first_name} ${element.activity_id.partner_id?.last_name}` ||
                                         'Unknown Partner'
                        } : null,
                        // Quest creator details
                        created_by_details: element.created_by ? {
                            name: element.created_by.partner_profile?.business_name || 
                                  `${element.created_by.first_name} ${element.created_by.last_name}` ||
                                  'Unknown Creator'
                        } : null,
                        quest_group_id: element?.quest_group_id?._id || element?.quest_group_id || null,
                        quest_group:
                          element?.quest_group_id?.quest_group_name ||
                          (element?.quest_group_id ? "Grouped" : null),
                        group_package: element?.quest_group_id?.group_package || null,
                        status: element.status,
                        deleted: element.deleted,
                        created_at: element.created_at,
                        updated_at: element.updated_at,
                        quiz: enrichQuestQuizWithFileNames(questTitle, findQuestQuiz)
                    }
                    result.push(el);
                    resolvve();
                })
            );
        });
        Promise.all(promiseArr).then(() => {
            resolve(result);
        });
    });
}


module.exports.getAllPlayerQuests = async function (data) {
    const promiseArr = [];
    var result = [];
    return new Promise((resolve, reject) => {
        data.forEach(element => {
            promiseArr.push(
                new Promise(async (resolvve, rejectt) => {
                    var findQuest = await QuestModel.findOne({_id: new ObjectID(element.quest_id)})
                    .populate('mythica_ID')
                    var findQuestQuiz = await QuestQuizModel.find({quest_id: new ObjectID(element.quest_id)})
                    var el ={}
                    const questTitle = findQuest.quest_title ? findQuest.quest_title : "";
                    var el ={
                        id: findQuest._id,
                        quest_title : questTitle,
                        quest_question : findQuest.quest_question,
                        status: element.status,
                        quest_image: findQuest.quest_image,
                        quest_image_name: buildQuestFileDisplayName(questTitle, findQuest.quest_image),
                        quest_type: findQuest.quest_type,
                        qr_code: findQuest.qr_code,
                        quest_password: findQuest?.quest_password ? findQuest?.quest_password : "",
                        no_of_xp: findQuest.no_of_xp,
                        reward_file: findQuest.reward_file,
                        reward_file_name: buildQuestFileDisplayName(questTitle, findQuest.reward_file, "reward"),
                        no_of_crypes : findQuest.no_of_crypes,
                        mythica: findQuest.mythica_ID?.creature_name,
                        level_increase: findQuest.level_increase,
                        mythica_ID: findQuest.mythica_ID?.creature_id,
                        options: enrichQuestQuizWithFileNames(questTitle, findQuestQuiz),
                        quest_progress: element?.submitted_answer ? 1 : 0,
                        created_at: findQuest.created_at
                    }
                    if(findQuest.status == 'active'){
                        result.push(el)
                    }
                    resolvve(result);
                })
            )
        })
        return Promise.all(promiseArr).then(ress => {
            resolve(result.sort((a, b) => moment(b.created_at, 'DD-MM-YYYY').diff(moment(a.created_at, 'DD-MM-YYYY'))))
        })
    })
}
module.exports.getAllQuestGroups = async function (data, options = {}) {
    const userId = options.userId || null;
    const hideUnpurchasedQuests = options.hideUnpurchasedQuests === true;
    const promiseArr = [];
    var result = [];
    return new Promise((resolve, reject) => {
        data.forEach(element => {
            promiseArr.push(
                new Promise(async (resolvve, rejectt) => {
                    var findQuests = await QuestModel.find({quest_group_id: new ObjectID(element._id), status: 'active'})
                    .populate([
                        {
                            path: 'mythica_ID', select: {
                                creature_id: 1
                            }
                        }])
                    const valid = userId
                        ? await getValidQuestGroupPurchase(userId, element._id)
                        : null;
                    var questPurchase = userId
                        ? valid?.purchase || null
                        : await QuestPurchaseModel.findOne({quest_group_id: new ObjectID(element?._id)});
                    var el ={
                        id: element._id,
                        quest_group_name : element.quest_group_name ? element.quest_group_name : "",
                        qr_code : element.qr_code,
                        payment_qr_code: element.qr_code,
                        quest_password: element?.quest_password ? element?.quest_password : "",
                        no_of_crypes : element.no_of_crypes,
                        reward_file: element.reward_file,
                        package: element.group_package,
                        image: element.image || "",
                        description: element.description || "",
                        price_level: groupPriceLevel(element),
                        store_product_id: groupStoreProductId(element),
                        status: element.status,
                        quests: hideUnpurchasedQuests && !valid ? [] : findQuests,
                        is_purchased: !!questPurchase,
                        needs_purchase: userId ? !valid : false,
                        expires_at: valid?.expiresAt || null,
                        created_at: element.created_at,
                    }
                    result.push(el)
                    resolvve(result);
                })
            )
        })
        return Promise.all(promiseArr).then(ress => {
            resolve(result.sort((a, b) => moment(b.created_at, 'DD-MM-YYYY').diff(moment(a.created_at, 'DD-MM-YYYY'))))
        })
    })
}

const { ObjectId } = require("mongodb");
const TreasureHuntQuizModel = require("../src/v1/models/treasurequiz.model");
const TreasureHuntQuizOptionModel = require("../src/v1/models/treasurequizoption.model");
const MissionQuizModel = require("../src/v1/models/missionquiz.model");
const MissionQuizOptionModel = require("../src/v1/models/missionquizoption.model");
const { sortByQuizSort } = require("./mcu11Stations");
const { fileTypeFromUrl } = require("./mcu12Media");
const { awardAdventureRewards } = require("./mcu12Rewards");
const { saveMagicBookPage } = require("./mcu12MagicBook");

async function loadHuntQuizzes(huntId) {
  const quizzes = await TreasureHuntQuizModel.find({
    treasure_hunt_id: new ObjectId(huntId),
  })
    .populate({
      path: "mythica",
      select: { creature_name: 1, creature_id: 1, creature_model: 1 },
    })
    .lean();
  quizzes.sort(sortByQuizSort);
  const withOptions = [];
  for (const quiz of quizzes) {
    const options = await TreasureHuntQuizOptionModel.find({
      treasure_hunt_quiz_id: quiz._id,
    }).lean();
    withOptions.push({
      ...quiz,
      file_type: fileTypeFromUrl(quiz.quiz_file),
      options: options.map((o) => ({
        _id: o._id,
        answer: o.answer,
        correct_option: o.correct_option,
      })),
    });
  }
  return withOptions;
}

async function loadMissionQuizzes(missionId) {
  const quizzes = await MissionQuizModel.find({
    mission_id: new ObjectId(missionId),
  })
    .populate({
      path: "mythica",
      select: { creature_name: 1, creature_id: 1, creature_model: 1 },
    })
    .lean();
  quizzes.sort(sortByQuizSort);
  const withOptions = [];
  for (const quiz of quizzes) {
    const options = await MissionQuizOptionModel.find({
      mission_quiz_id: quiz._id,
    }).lean();
    withOptions.push({
      ...quiz,
      file_type: fileTypeFromUrl(quiz.quiz_file),
      options: options.map((o) => ({
        _id: o._id,
        answer: o.answer,
        correct_option: o.correct_option,
      })),
    });
  }
  return withOptions;
}

function previousStationsDone(quizzes, answeredIds, quizId) {
  const index = quizzes.findIndex((q) => String(q._id) === String(quizId));
  if (index <= 0) return true;
  return quizzes
    .slice(0, index)
    .every((q) => answeredIds.has(String(q._id)));
}

async function huntAllCorrect(userHunt, quizzes) {
  if (!userHunt?.quiz_answers?.length) return false;
  for (const quiz of quizzes) {
    const answer = userHunt.quiz_answers.find(
      (a) => String(a.treasure_hunt_quiz_id) === String(quiz._id)
    );
    if (!answer) return false;
    const correct = await TreasureHuntQuizOptionModel.findOne({
      treasure_hunt_quiz_id: quiz._id,
      correct_option: true,
    });
    if (!correct) return false;
    if (String(answer.treasure_hunt_quiz_option_id) !== String(correct._id)) {
      return false;
    }
  }
  return true;
}

async function missionAllCorrect(userMission, quizzes) {
  if (!userMission?.quiz_answers?.length) return false;
  for (const quiz of quizzes) {
    const answer = userMission.quiz_answers.find(
      (a) => String(a.mission_quiz_id) === String(quiz._id)
    );
    if (!answer) return false;
    const correct = await MissionQuizOptionModel.findOne({
      mission_quiz_id: quiz._id,
      correct_option: true,
    });
    if (!correct) return false;
    if (String(answer.mission_quiz_option_id) !== String(correct._id)) {
      return false;
    }
  }
  return true;
}

function allAnswered(quizzes, answeredIds) {
  return quizzes.length > 0 && quizzes.every((q) => answeredIds.has(String(q._id)));
}

async function finalizeAdventureIfReady({
  userId,
  content,
  kind,
  userRecord,
  quizzes,
  answeredIds,
  allCorrect,
}) {
  if (!allAnswered(quizzes, answeredIds)) {
    return { completed: false, rewarded: false, rewards: null, magic_book: null };
  }
  if (userRecord.status === "claimed") {
    return {
      completed: true,
      rewarded: false,
      already_rewarded: true,
      rewards: null,
      magic_book: null,
    };
  }
  if (!allCorrect) {
    userRecord.status = "completed";
    await userRecord.save();
    return {
      completed: true,
      rewarded: false,
      all_correct: false,
      rewards: null,
      magic_book: null,
    };
  }

  const rewards = await awardAdventureRewards({
    userId,
    content,
    kind,
    awardMythica: true,
  });
  const title =
    kind === "mission"
      ? content.mission_title
      : content.treasure_hunt_title;
  const magicBook = await saveMagicBookPage({
    userId,
    sourceType: kind === "mission" ? "mission" : "treasure_hunt",
    sourceId: content._id,
    title,
    fileUrl: content.reward_file,
    content,
  });
  userRecord.status = "claimed";
  await userRecord.save();
  return {
    completed: true,
    rewarded: true,
    all_correct: true,
    rewards,
    magic_book: magicBook,
  };
}

module.exports = {
  loadHuntQuizzes,
  loadMissionQuizzes,
  previousStationsDone,
  huntAllCorrect,
  missionAllCorrect,
  allAnswered,
  finalizeAdventureIfReady,
};

/**
 * MCU-13 backfill:
 * - quest groups missing price_level → Free
 * - quests in a group missing position → creation order 1..n
 *
 * Usage: node scripts/mcu13-backfill-groups-positions.js
 */
require("dotenv").config();
const mongoose = require("mongoose");

async function run() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is missing");
    process.exit(1);
  }
  await mongoose.connect(uri, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });

  const QuestGroup = require("../src/v1/models/questgroup.model");
  const Quest = require("../src/v1/models/quest.model");

  const groupResult = await QuestGroup.updateMany(
    {
      $or: [
        { price_level: { $exists: false } },
        { price_level: null },
        { price_level: "" },
      ],
    },
    { $set: { price_level: "Free" } }
  );

  const groups = await QuestGroup.find({ status: "active" }).select("_id");
  let positioned = 0;
  for (const group of groups) {
    const quests = await Quest.find({
      quest_group_id: group._id,
      status: "active",
    }).sort({ created_at: 1 });
    let next = 1;
    for (const quest of quests) {
      if (!quest.position) {
        quest.position = next;
        await quest.save();
        positioned += 1;
      }
      next += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        groups_price_updated: groupResult.modifiedCount ?? groupResult.nModified,
        quests_positioned: positioned,
      },
      null,
      2
    )
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

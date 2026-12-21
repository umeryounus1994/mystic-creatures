/**
 * Build multer.fields() config for quiz option images + optional reward.
 * Supports a large practical max so missions/hunts are not capped at 3/5.
 */
function buildQuizUploadFields(maxOptions = 50) {
  const fields = [];
  for (let i = 1; i <= maxOptions; i += 1) {
    fields.push({ name: `option${i}`, maxCount: 1 });
  }
  fields.push({ name: "reward", maxCount: 1 });
  fields.push({ name: "reward_preview", maxCount: 1 });
  // MCU-10 optional list image (hunt / mission)
  fields.push({ name: "treasure_hunt_image", maxCount: 1 });
  fields.push({ name: "mission_image", maxCount: 1 });
  fields.push({ name: "image", maxCount: 1 });
  return fields;
}

module.exports = { buildQuizUploadFields };

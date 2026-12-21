const UserMagicBookModel = require("../src/v1/models/usermagicbook.model");
const { magicBookPreview, magicBookTitle } = require("./mcu12RewardFields");

async function saveMagicBookPage({
  userId,
  sourceType,
  sourceId,
  title,
  fileUrl,
  previewUrl,
  content,
}) {
  const resolvedFile = fileUrl || content?.reward_file || "";
  if (!resolvedFile) return null;
  const resolvedTitle = magicBookTitle(content, title);
  const resolvedPreview =
    previewUrl || magicBookPreview({ ...(content || {}), reward_file: resolvedFile });
  const page = await UserMagicBookModel.findOneAndUpdate(
    {
      user_id: userId,
      source_type: sourceType,
      source_id: sourceId,
    },
    {
      $set: {
        title: resolvedTitle,
        file_url: resolvedFile,
        preview_url: resolvedPreview || "",
      },
    },
    { upsert: true, new: true }
  );
  return {
    title: page.title,
    file_url: page.file_url,
    preview_url: page.preview_url || null,
    source_type: page.source_type,
    source_id: page.source_id,
  };
}

async function listMagicBook(userId) {
  const pages = await UserMagicBookModel.find({ user_id: userId }).sort({
    created_at: -1,
  });
  return pages.map((p) => ({
    id: p._id,
    title: p.title,
    file_url: p.file_url,
    preview_url: p.preview_url || null,
    source_type: p.source_type,
    source_id: p.source_id,
    created_at: p.created_at,
  }));
}

module.exports = { saveMagicBookPage, listMagicBook };

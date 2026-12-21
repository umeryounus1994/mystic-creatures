function trimTitle(value) {
  return String(value || "").trim().slice(0, 120);
}

function rewardPreviewFromReq(req, existing = "") {
  const uploaded =
    req.files?.reward_preview?.[0]?.location ||
    req.files?.["reward_preview"]?.[0]?.location;
  if (uploaded) return uploaded;
  const bodyUrl = req.body?.reward_preview_url || req.body?.reward_preview;
  if (bodyUrl && /^https?:\/\//i.test(String(bodyUrl).trim())) {
    return String(bodyUrl).trim();
  }
  return existing || "";
}

function rewardTitleFromReq(req, existing = "") {
  if (req.body?.reward_title !== undefined) {
    return trimTitle(req.body.reward_title);
  }
  return existing || "";
}

function magicBookPreview(content) {
  if (content?.reward_preview) return content.reward_preview;
  const fileUrl = String(content?.reward_file || "");
  const clean = fileUrl.split("?")[0].toLowerCase();
  if (/\.(jpe?g|png)$/.test(clean)) return fileUrl;
  return "";
}

function magicBookTitle(content, fallback) {
  return trimTitle(content?.reward_title) || fallback || "";
}

module.exports = {
  trimTitle,
  rewardPreviewFromReq,
  rewardTitleFromReq,
  magicBookPreview,
  magicBookTitle,
};

const mongoose = require("mongoose");
const mongooseDelete = require("mongoose-delete");

const userMagicBookSchema = new mongoose.Schema(
  {
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    source_type: {
      type: String,
      enum: ["mission", "treasure_hunt", "quest", "quest_group"],
      required: true,
    },
    source_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    title: { type: String, default: "" },
    file_url: { type: String, default: "" },
    preview_url: { type: String, default: "" },
  },
  {
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  }
);

userMagicBookSchema.index(
  { user_id: 1, source_type: 1, source_id: 1 },
  { unique: true }
);
userMagicBookSchema.plugin(mongooseDelete, { overrideMethods: "all" });

module.exports = mongoose.model("UserMagicBook", userMagicBookSchema);

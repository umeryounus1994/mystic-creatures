/* eslint-disable arrow-body-style */
const mongoose = require("mongoose");
const mongooseDelete = require("mongoose-delete");


const questGroupSchema = new mongoose.Schema(
    {
        quest_group_name: { type: String },
        qr_code: { type: String },
        no_of_crypes: { type: Number, default: 0 },
        reward_file: {type: String},
        reward_title: { type: String, default: "" },
        reward_preview: { type: String, default: "" },
        level_increase: { type: Number, default: 0 },
        group_package: {type: String, enum: ["Bronze","Silver", "Gold"], required: false, default: undefined},
        /** MCU-13 */
        image: { type: String, default: "" },
        description: { type: String, default: "", maxlength: 200 },
        price_level: {
            type: String,
            enum: ["Free", "1.99", "2.99", "4.99", "6.99", "9.99"],
            default: "Free",
        },
        status: {
            type: String,
            enum: ["active", "deleted"],
            default: "active",
        },
    },
    {
        timestamps: {
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    }
);

questGroupSchema.plugin(mongooseDelete, { overrideMethods: "all" });

module.exports = mongoose.model("QuestGroup", questGroupSchema);
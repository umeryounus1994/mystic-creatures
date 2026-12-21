/* eslint-disable arrow-body-style */
const mongoose = require("mongoose");
const mongooseDelete = require("mongoose-delete");


const questSchema = new mongoose.Schema(
    {
        quest_question: { type: String },
        quest_title: { type: String },
        /** MCU-13: optional short description for start screen / landing */
        description: { type: String, default: "", maxlength: 200 },
        /** MCU-13: station order inside a quest group (1, 2, 3…) */
        position: { type: Number, default: null },
        qr_code: { type: String },
        quest_password: { type: String },
        no_of_xp: { type: Number, default: 0 },
        no_of_crypes: { type: Number, default: 0 },
        level_increase: { type: Number, default: 0 },
        reward_file: {type: String},
        reward_title: { type: String, default: "" },
        reward_preview: { type: String, default: "" },
        quest_image: {type: String},
        quest_type: {       
            type: String,
            enum: ["simple", "image","video"],
            default: "simple"
        },
        // Link to activity (optional)
        activity_id: {
            type: mongoose.Schema.Types.ObjectId, 
            ref: 'Activity',
            required: false
        },
        // Quest can be standalone or activity-linked
        quest_context: {
            type: String,
            enum: ["standalone", "activity_linked"],
            default: "standalone"
        },
        mythica_ID: {  
            type: String,
            type: mongoose.Schema.Types.ObjectId, ref: 'Creature'
         },
        // When false (or mythica_ID is null), quest can complete without creature capture.
        // No default: legacy quests infer this from whether mythica_ID is set.
        has_mystic: {
            type: Boolean,
        },
        status: {
            type: String,
            enum: ["active", "deleted"],
            default: "active",
        },
        created_by: {  
            type: String,
            type: mongoose.Schema.Types.ObjectId, ref: 'User'
         },
         quest_group_id: {  
            type: String,
            type: mongoose.Schema.Types.ObjectId, ref: 'QuestGroup'
         },
    },
    {
        timestamps: {
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    }
);

questSchema.plugin(mongooseDelete, { overrideMethods: "all" });

module.exports = mongoose.model("Quest", questSchema);

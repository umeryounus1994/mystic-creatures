const express = require("express");

const app = express();
const adventureRoute = require("./adventure.route");
const huntRoute = require("./hunt.route");
const missionRoute = require("./mission.route");
const questRoute = require("./quest.route");
const userRoute = require("./user.route");

app.use("/adventure/", adventureRoute);
app.use("/hunt/", huntRoute);
app.use("/mission/", missionRoute);
app.use("/quest/", questRoute);
app.use("/user/", userRoute);

module.exports = app;

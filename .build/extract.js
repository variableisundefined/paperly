const fs = require("fs");
const html = fs.readFileSync("study_deskc11 (1).html", "utf8");
const open = "<script>";
const close = "</script>";
const i = html.lastIndexOf(open);
const j = html.indexOf(close, i);
if (i < 0 || j < 0) throw new Error("script not found");
fs.writeFileSync(".build/extracted.js", html.slice(i + open.length, j));
console.log("extracted", j - i);

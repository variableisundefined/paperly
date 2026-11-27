const fs = require("fs");
const path = "study_deskc11 (1).html";
let html = fs.readFileSync(path, "utf8");
const script = fs.readFileSync(".build/script.js", "utf8").replace(/^\uFEFF/, "");
const open = "<script>";
const close = "</script>";
const i = html.lastIndexOf(open);
const j = html.indexOf(close, i);
if (i < 0 || j < 0) throw new Error("script block not found");
const cdn =
  '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>\n    ';
html = html.slice(0, i) + cdn + open + "\n" + script + "\n    " + html.slice(j);
fs.writeFileSync(path, html, "utf8");
console.log("spliced", html.length);

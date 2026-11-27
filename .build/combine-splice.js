const fs = require("fs");
const parts = [
  "part1.js",
  "part2.js",
  "part3.js",
  "part4a.js",
  "part4b.js",
  "part5.js",
].map((name) => fs.readFileSync(`.build/${name}`, "utf8"));
const script = parts.join("\n");
if (/â€|Ã|â†|âœ/.test(script)) {
  throw new Error("Encoding corruption detected in parts");
}
fs.writeFileSync(".build/script.js", script, "utf8");
fs.writeFileSync(".build/extracted.js", script, "utf8");

const path = "study_deskc11 (1).html";
let html = fs.readFileSync(path, "utf8");
const open = "<script>";
const close = "</script>";
const i = html.lastIndexOf(open);
const j = html.indexOf(close, i);
if (i < 0 || j < 0) throw new Error("script block not found");
html = html.slice(0, i + open.length) + "\n" + script + "\n    " + html.slice(j);
fs.writeFileSync(path, html, "utf8");
console.log("script bytes", Buffer.byteLength(script, "utf8"));
console.log("html bytes", Buffer.byteLength(html, "utf8"));

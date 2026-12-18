// Builds dev/test.html from the harness + the actual built plugin page.
import { readFileSync, writeFileSync } from "node:fs";

const mock = readFileSync("dev/mock.html", "utf8");
const built = readFileSync("dist/plugin/index.html", "utf8");

const style = built.match(/<style>[\s\S]*?<\/style>/g)?.join("\n") ?? "";
const script = built.match(/<script type="module">[\s\S]*?<\/script>/g)?.join("\n") ?? "";
if (!style || !script) throw new Error("Could not extract built style/script");

const html = mock
  .replace("<!--INJECT_PLUGIN-->", () => `${style}\n<main id="app"></main>\n${script}`)
  .replace("</head>", `${style}\n</head>`);
writeFileSync("dev/test.html", html);
console.log("Wrote dev/test.html");

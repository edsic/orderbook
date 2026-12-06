"use strict";

const { readFileSync } = require("node:fs");
const { join } = require("node:path");

function buildStandalone() {
  const dist = join(__dirname, "..", "dist");
  const read = filename => readFileSync(join(dist, filename), "utf8");
  const license = read("history.LICENSE.txt");
  const names = ["history", "data", "app"];
  const scripts = names.map(name => {
    const code = read(name + ".js").replace(/<\/script/gi, "<\\/script");
    return `<script>\n${code}\n</script>`;
  });

  // Inline scripts run after the markup so the app can access its controls on startup.
  let page = read("index.html");
  for (const name of names) {
    const tag = `<script defer src="${name}.js"></script>`;
    if (!page.includes(tag)) throw new Error("Missing script in demo page: " + name);
    page = page.replace(tag, "");
  }
  return page
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read("style.css")}\n</style>`)
    .replace("</body>", () => scripts.join("\n") + "\n</body>")
    .replace("<!doctype html>", () => `<!doctype html>\n<!--\n${license}\n-->`);
}

if (require.main === module) process.stdout.write(buildStandalone());
module.exports = buildStandalone;

// Puppeteer downloads one small headless Chrome into this package folder (no global cache, no full browser).
const { join } = require("path");
module.exports = {
  cacheDirectory: join(__dirname, ".cache", "puppeteer"),
  chrome: { skipDownload: true },
  "chrome-headless-shell": { skipDownload: false },
};

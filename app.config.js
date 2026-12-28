/* global __dirname */
const { execFileSync } = require('child_process');

/** The website of whoever owns this copy of the code. */
function site() {
  try {
    const remote = execFileSync('git', ['-C', __dirname, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const owner = /[/:]([\w-]+)\/[^/]+$/.exec(remote.trim())?.[1];
    return owner && `https://${owner.toLowerCase()}.github.io`;
  } catch {
    return undefined;
  }
}
const home = site();

// Adds to app.json what depends on where things are hosted: the web version, such as /name on GitHub Pages, and the files of our own map.
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    // Letters and symbols come with the web version, the tiles have a repository of their own, because they are large.
    mapFiles: process.env.MAP_FILES || (home && `${home}/hiking/map`),
    mapTiles: process.env.MAP_TILES || (home && `${home}/hiking-map`),
    // The network of trails, from scripts/trails. Without it, the app asks brouter.de.
    trailFiles: process.env.TRAIL_FILES || (home && `${home}/hiking-trail-planning`),
  },
  experiments: { ...config.experiments, ...(process.env.BASE_PATH && { baseUrl: process.env.BASE_PATH }) },
});

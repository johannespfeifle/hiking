// Adds to app.json what depends on where the web version is hosted, such as /name on GitHub Pages.
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, ...(process.env.BASE_PATH && { baseUrl: process.env.BASE_PATH }) },
});

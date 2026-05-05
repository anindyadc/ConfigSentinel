module.exports = {
  apps: [
    {
      name: 'sentinel-dashboard',
      script: './src/index.js',
      args: 'dashboard --port 3001',
      env: {
        SENTINEL_MASTER_KEY: process.env.SENTINEL_MASTER_KEY,
        SENTINEL_DATA_DIR: process.env.SENTINEL_DATA_DIR
      }
    },
    {
      name: 'sentinel-watcher',
      script: './src/index.js',
      args: 'watch',
      env: {
        SENTINEL_MASTER_KEY: process.env.SENTINEL_MASTER_KEY,
        SENTINEL_DATA_DIR: process.env.SENTINEL_DATA_DIR
      }
    }
  ]
};

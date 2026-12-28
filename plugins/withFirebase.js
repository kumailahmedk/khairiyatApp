// Uses google-services.json when it is there, so the app also builds without Firebase (then without push).
const fs = require('fs');
const path = require('path');
module.exports = (config) => {
  const root = config._internal?.projectRoot ?? process.cwd();
  if (fs.existsSync(path.join(root, 'google-services.json')))
    config.android = { ...config.android, googleServicesFile: './google-services.json' };
  return config;
};

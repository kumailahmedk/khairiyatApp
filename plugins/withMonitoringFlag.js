// Google Play requires monitoring apps to declare themselves in the manifest.
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');
module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'isMonitoringTool', 'child_monitoring');
    return c;
  });

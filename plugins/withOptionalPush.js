// Apple allows push only with a paid developer team. build-ipa.sh sets IOS_PUSH=1 for one.
const { withEntitlementsPlist } = require('expo/config-plugins');
module.exports = (config) =>
  withEntitlementsPlist(config, (c) => {
    if (!process.env.IOS_PUSH) delete c.modResults['aps-environment'];
    return c;
  });

// Expo configures Metro for pnpm/yarn monorepos automatically (workspace packages are transpiled).
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);

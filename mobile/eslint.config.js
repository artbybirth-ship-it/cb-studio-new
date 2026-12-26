// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'frontend-copy/*'],
  },
  {
    // "@frontend/..." is the desktop app's frontend/ folder, resolved by metro.config.js.
    rules: { 'import/no-unresolved': ['error', { ignore: ['^@frontend/'] }] },
  },
]);

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { normalizeSupabaseSettings } = require('../src/sync/supabase-client');

const CONFIG_VERSION = 1;
const rootPath = path.join(__dirname, '..');
const envPath = path.join(rootPath, '.env');
const outputPath = path.join(rootPath, 'default-config.json');

if (!fs.existsSync(envPath)) {
  throw new Error('Cannot generate default-config.json because the project .env file is missing.');
}

const env = dotenv.parse(fs.readFileSync(envPath));
const values = normalizeSupabaseSettings({
  url: env.SUPABASE_URL,
  anonKey: env.SUPABASE_ANON_KEY,
});
let configVersion = CONFIG_VERSION;
if (fs.existsSync(outputPath)) {
  let currentConfig;
  try {
    currentConfig = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
  } catch (_) {
    throw new Error('Cannot generate default-config.json because the existing file is invalid JSON.');
  }
  if (
    Number.isSafeInteger(currentConfig?.configVersion) &&
    currentConfig.configVersion > configVersion
  ) {
    configVersion = currentConfig.configVersion;
  }
}

fs.writeFileSync(outputPath, JSON.stringify({
  configVersion,
  supabaseUrl: values.url,
  supabaseAnonKey: values.anonKey,
}, null, 2), 'utf8');

console.info('Generated default-config.json from .env.');

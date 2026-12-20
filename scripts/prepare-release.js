const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const projectRoot = path.resolve(__dirname, '..');
const sourceEnvPath = path.join(projectRoot, '.env');
const releaseAssetsPath = path.join(projectRoot, 'release-assets');
const releaseEnvPath = path.join(releaseAssetsPath, '.env');
const releaseDbPath = path.join(releaseAssetsPath, 'inventory.db');

if (!fs.existsSync(sourceEnvPath)) {
  throw new Error('Desktop .env is required to prepare release resources.');
}

const sourceEnv = dotenv.parse(fs.readFileSync(sourceEnvPath));
const supabaseUrl = String(sourceEnv.SUPABASE_URL || '').trim();
const publishableKey = String(sourceEnv.SUPABASE_ANON_KEY || '').trim();

if (!supabaseUrl || !publishableKey.startsWith('sb_publishable_')) {
  throw new Error('Release requires SUPABASE_URL and a publishable SUPABASE_ANON_KEY.');
}

fs.mkdirSync(releaseAssetsPath, { recursive: true });

const releaseEnv = {
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: publishableKey,
};
if (sourceEnv.APP_PIN) releaseEnv.APP_PIN = String(sourceEnv.APP_PIN).trim();
fs.writeFileSync(
  releaseEnvPath,
  `${Object.entries(releaseEnv).map(([name, value]) => `${name}=${value}`).join('\n')}\n`,
  'utf8',
);

if (fs.existsSync(releaseDbPath)) {
  if (fs.statSync(releaseDbPath).size !== 0) {
    throw new Error('Refusing to package a non-empty release database template.');
  }
} else {
  fs.writeFileSync(releaseDbPath, Buffer.alloc(0));
}

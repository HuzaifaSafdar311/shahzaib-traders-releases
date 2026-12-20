const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');

function stripQuotes(value) {
  let trimmed = String(value || '').trim();
  while (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeSupabaseSettings(settings) {
  let url = stripQuotes(settings?.url || settings?.supabaseUrl);
  const anonKey = stripQuotes(settings?.anonKey || settings?.supabaseAnonKey);

  url = url.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch (_) {
    throw new Error('Enter a valid Supabase URL ending in .supabase.co.');
  }

  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.port ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.pathname !== '/' ||
    parsedUrl.search ||
    parsedUrl.hash ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.supabase\.co$/i.test(parsedUrl.hostname)
  ) {
    throw new Error('Enter a valid Supabase URL ending in .supabase.co.');
  }

  if (!anonKey) {
    throw new Error('Enter your Supabase publishable (anon) key.');
  }

  let isServiceRoleJwt = false;
  const tokenParts = anonKey.split('.');
  if (tokenParts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(tokenParts[1], 'base64url').toString('utf8'));
      isServiceRoleJwt = payload.role === 'service_role';
    } catch (_) {
      isServiceRoleJwt = false;
    }
  }

  if (anonKey.toLowerCase().startsWith('sb_secret_') || isServiceRoleJwt) {
    throw new Error('Use the publishable key only. Do not use a secret or service_role key.');
  }

  return { url, anonKey };
}

function readConfigFile(filePath, label) {
  if (!filePath || !fs.existsSync(filePath)) return null;

  let config;
  try {
    config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    throw new Error(`${label} is invalid JSON.`);
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`${label} must contain a JSON object.`);
  }

  const rawUrl = stripQuotes(config.supabaseUrl);
  const rawAnonKey = stripQuotes(config.supabaseAnonKey);
  const configVersion = config.configVersion == null ? 0 : Number(config.configVersion);
  if (!Number.isSafeInteger(configVersion) || configVersion < 0) {
    throw new Error(`${label} has an invalid configVersion.`);
  }

  let values = { url: rawUrl, anonKey: rawAnonKey };
  if (rawUrl && rawAnonKey) {
    values = normalizeSupabaseSettings({ url: rawUrl, anonKey: rawAnonKey });
  }

  return {
    ...values,
    configVersion,
    userEdited: config.userEdited,
  };
}

function readUserSettings(settingsPath) {
  if (!settingsPath || !fs.existsSync(settingsPath)) return {};
  const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('settings.json must contain a JSON object.');
  }
  return parsed;
}

function getDesktopAdminCredentials(settingsPath) {
  const settings = readUserSettings(settingsPath);
  return {
    email: stripQuotes(settings.adminEmail),
    password: String(settings.adminPassword || ''),
  };
}

function saveDesktopAdminCredentials(settingsPath, email, password) {
  const cleanEmail = stripQuotes(email);
  const cleanPassword = String(password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid desktop admin email address.');
  }
  if (!cleanPassword) throw new Error('Enter the desktop admin password.');

  const settings = readUserSettings(settingsPath);
  settings.adminEmail = cleanEmail;
  settings.adminPassword = cleanPassword;
  fs.mkdirSync(require('path').dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
  return { email: cleanEmail, configured: true };
}

function validateCompleteConfig(config, label) {
  if (!config || !config.url || !config.anonKey) {
    throw new Error(`${label} must contain both a Supabase URL and publishable key.`);
  }
  return { url: config.url, anonKey: config.anonKey };
}

function readDefaultConfig(defaultConfigPath) {
  const config = readConfigFile(defaultConfigPath, 'default-config.json');
  if (!config) throw new Error('Bundled default-config.json is missing.');
  if (config.url || config.anonKey) {
    validateCompleteConfig(config, 'default-config.json');
  }
  return config;
}

function writeUserConfig(settingsPath, config, userEdited) {
  const existing = readUserSettings(settingsPath);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...existing,
    configVersion: config.configVersion,
    supabaseUrl: config.url,
    supabaseAnonKey: config.anonKey,
    userEdited,
  }, null, 2), 'utf8');
}

function seedSupabaseSettings(settingsPath, defaultConfigPath) {
  const existing = readConfigFile(settingsPath, 'settings.json');

  if (existing?.userEdited === true) {
    if (existing.url || existing.anonKey) {
      validateCompleteConfig(existing, 'settings.json');
    }
    return false;
  }

  const defaults = readDefaultConfig(defaultConfigPath);
  if (!existing || !existing.url || !existing.anonKey) {
    writeUserConfig(settingsPath, defaults, false);
    return true;
  }

  if (existing.userEdited !== false) {
    writeUserConfig(settingsPath, {
      ...existing,
      configVersion: existing.configVersion || defaults.configVersion,
    }, true);
    return true;
  }

  if (
    defaults.configVersion > existing.configVersion ||
    defaults.url !== existing.url ||
    defaults.anonKey !== existing.anonKey
  ) {
    writeUserConfig(settingsPath, defaults, false);
    return true;
  }

  return false;
}

function resetSupabaseSettings(settingsPath, defaultConfigPath) {
  const defaults = readDefaultConfig(defaultConfigPath);
  writeUserConfig(settingsPath, defaults, false);
  return { url: defaults.url, anonKey: defaults.anonKey };
}

function saveSupabaseSettings(settingsPath, config, configVersion) {
  writeUserConfig(settingsPath, { ...config, configVersion }, true);
}

function getDefaultConfigVersion(defaultConfigPath) {
  return readDefaultConfig(defaultConfigPath).configVersion;
}

function getSupabaseValues(envPath, settingsPath, defaultConfigPath) {
  const settings = readConfigFile(settingsPath, 'settings.json');
  if (settings && (settings.url || settings.anonKey)) {
    return validateCompleteConfig(settings, 'settings.json');
  }

  const defaults = defaultConfigPath
    ? readConfigFile(defaultConfigPath, 'default-config.json')
    : null;
  if (defaults && (defaults.url || defaults.anonKey)) {
    return validateCompleteConfig(defaults, 'default-config.json');
  }

  if (!envPath) return { url: '', anonKey: '' };
  const rawValues = {
    url: stripQuotes(process.env.SUPABASE_URL)
      .replace(/\/rest\/v1\/?$/i, '')
      .replace(/\/+$/, ''),
    anonKey: stripQuotes(process.env.SUPABASE_ANON_KEY),
  };
  if (!rawValues.url && !rawValues.anonKey) return rawValues;
  return normalizeSupabaseSettings(rawValues);
}

function getSupabaseConfigStatus(envPath, settingsPath, defaultConfigPath) {
  const { url, anonKey } = getSupabaseValues(envPath, settingsPath, defaultConfigPath);
  const configured = Boolean(url && anonKey);

  return {
    configured,
    message: configured ? null : 'Open Settings to add Supabase URL and key',
  };
}

function getSupabaseConfig(envPath, settingsPath, defaultConfigPath) {
  const status = getSupabaseConfigStatus(envPath, settingsPath, defaultConfigPath);
  if (!status.configured) {
    throw new Error(status.message);
  }

  return getSupabaseValues(envPath, settingsPath, defaultConfigPath);
}

function createSupabaseClient(options = {}, envPath, settingsPath, defaultConfigPath) {
  const { url, anonKey } = getSupabaseConfig(envPath, settingsPath, defaultConfigPath);

  return createClient(url, anonKey, {
    ...options,
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      ...options.auth,
    },
  });
}

module.exports = {
  createSupabaseClient,
  getDefaultConfigVersion,
  getDesktopAdminCredentials,
  getSupabaseConfig,
  getSupabaseConfigStatus,
  getSupabaseValues,
  normalizeSupabaseSettings,
  saveDesktopAdminCredentials,
  saveSupabaseSettings,
  resetSupabaseSettings,
  seedSupabaseSettings,
};

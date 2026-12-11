/**
 * Cross-platform Vercel & Node.js static build script for College Buddy.
 * Generates ./dist/env.js from host environment variables (SUPABASE_URL, SUPABASE_ANON_KEY)
 * or local .env (when run locally), and copies public static assets into ./dist.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = __dirname;
const distDir = path.join(root, 'dist');
const envPath = path.join(root, '.env');

function parseEnvFile(filePath) {
  const map = {};
  if (!fs.existsSync(filePath)) return map;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const eqIdx = line.indexOf('=');
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

const fileEnv = parseEnvFile(envPath);
const supabaseUrl = (process.env.SUPABASE_URL || fileEnv.SUPABASE_URL || '').trim();
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || fileEnv.SUPABASE_ANON_KEY || '').trim();

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('ERROR: SUPABASE_URL and SUPABASE_ANON_KEY must be set in Environment Variables (e.g. Vercel Project Settings -> Environment Variables).');
  process.exit(1);
}

const publicFiles = [
  'index.html',
  'landing.js',
  'login.html',
  'login.js',
  'student.html',
  'student.js',
  'faculty.html',
  'faculty.js',
  'admin.html',
  'admin.js',
  'neo-brutalist.css',
  'notifications.css',
  'notifications.js',
  'ai-assistant.css',
  'ai-assistant.js',
  'ai-assistant.html',
  'console-ui.js',
  'responsive-tables.js',
  'bird-theme.js',
  'supabase-config.js',
  'auth-guard.js',
  'splash-intro.js',
  'manifest.json',
];

if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
}
fs.mkdirSync(distDir, { recursive: true });

for (const file of publicFiles) {
  const src = path.join(root, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Required public asset missing: ${file}`);
  }
  fs.copyFileSync(src, path.join(distDir, file));
}

const envPayload = JSON.stringify(
  { SUPABASE_URL: supabaseUrl, SUPABASE_ANON_KEY: supabaseAnonKey },
  null,
  2
);

const envJsContent =
  '/**\n' +
  ' * College Buddy — Generated Public Runtime Config (from environment variables)\n' +
  ' * Do not commit this file or store secret keys (service_role) here.\n' +
  ' */\n' +
  "if (typeof window !== 'undefined' && !window.__COLLEGE_BUDDY_ENV__) {\n" +
  `    window.__COLLEGE_BUDDY_ENV__ = ${envPayload};\n` +
  '}\n';

fs.writeFileSync(path.join(distDir, 'env.js'), envJsContent, 'utf8');
console.log(`Built ./dist for Vercel (${publicFiles.length + 1} files).`);

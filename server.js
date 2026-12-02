/**
 * College Buddy — Built-in Zero-Dependency Node.js Local Server
 * Runs with pure Node.js standard libraries (http, fs, path).
 * Automatically reads .env file for Supabase credentials!
 *
 * Usage:
 *   node server.js
 *   npm start
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const BASE_DIR = __dirname;

// Helper to load .env without any external npm packages
function loadEnvFile() {
    const envFile = path.join(BASE_DIR, '.env');
    const config = {};
    if (fs.existsSync(envFile)) {
        try {
            const content = fs.readFileSync(envFile, 'utf-8');
            const lines = content.split(/\r?\n/);
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;
                const eqIdx = trimmed.indexOf('=');
                if (eqIdx !== -1) {
                    const key = trimmed.substring(0, eqIdx).trim();
                    let val = trimmed.substring(eqIdx + 1).trim();
                    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                        val = val.substring(1, val.length - 1);
                    }
                    config[key] = val;
                    if (!process.env[key]) {
                        process.env[key] = val;
                    }
                }
            }
        } catch (e) {
            console.warn('Note: Could not parse .env file:', e.message);
        }
    }
    return config;
}

const envConfig = loadEnvFile();
const PORT = process.env.PORT || envConfig.PORT || 5500;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg':  'image/svg+xml',
    '.ico':  'image/x-icon',
    '.pdf':  'application/pdf',
    '.txt':  'text/plain; charset=utf-8'
};

const server = http.createServer((req, res) => {
    // Enable CORS for API and asset access
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Parse URL path
    let reqUrl = req.url.split('?')[0];

    // SECURITY: Block direct access to sensitive files (.env, .git, etc.)
    if (reqUrl.includes('.env') || reqUrl.includes('.git')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('403 Forbidden: Direct access to environment files is blocked.');
        return;
    }

    // Endpoint to securely provide public frontend config
    if (reqUrl === '/api/config' || reqUrl === '/env.js') {
        const publicConfig = {
            SUPABASE_URL: process.env.SUPABASE_URL || envConfig.SUPABASE_URL || '',
            SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || envConfig.SUPABASE_ANON_KEY || ''
        };

        if (reqUrl === '/env.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(`window.__COLLEGE_BUDDY_ENV__ = ${JSON.stringify(publicConfig)};`);
            return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(publicConfig));
        return;
    }

    if (reqUrl === '/' || reqUrl === '') {
        reqUrl = '/index.html';
    }

    // Sanitize path to prevent directory traversal
    const safePath = path.normalize(decodeURIComponent(reqUrl)).replace(/^(\.\.[\/\\])+/, '');
    let filePath = path.join(BASE_DIR, safePath);

    fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
            // Fallback 404
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<h1>404 Not Found</h1><p>The file <code>${reqUrl}</code> was not found on this server.</p><a href="/index.html">Return to College Buddy Home</a>`);
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        res.writeHead(200, { 'Content-Type': contentType });
        const stream = fs.createReadStream(filePath);
        stream.pipe(res);
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log('\n==================================================');
    console.log('   COLLEGE BUDDY — LOCAL NODE.JS SERVER RUNNING');
    console.log('==================================================');
    console.log(` > Local:       http://localhost:${PORT}`);
    console.log(` > Supabase:    Loaded from .env file (${process.env.SUPABASE_URL ? 'Configured' : 'Missing'})`);
    console.log(` > Portals:`);
    console.log(`    - Landing:  http://localhost:${PORT}/index.html`);
    console.log(`    - Student:  http://localhost:${PORT}/student.html`);
    console.log(`    - Faculty:  http://localhost:${PORT}/faculty.html`);
    console.log(`    - Admin:    http://localhost:${PORT}/admin.html`);
    console.log(`    - Login:    http://localhost:${PORT}/login.html`);
    console.log('==================================================');
    console.log('Press Ctrl + C to stop the server.\n');
});

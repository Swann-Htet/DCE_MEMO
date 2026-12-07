/* DCE Memo server: serves the booth and stores admin stickers in MongoDB. */
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');

try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* hosts set variables directly */ }

const SESSION_HOURS = 8;
const MAX_STICKER_BYTES = 1024 * 1024;
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

/* ---------- database ---------- */
let connection;
function mongoStickers() {
  if (!process.env.MONGODB_URI) {
    return Promise.reject(fail(503, 'The database is not set up. Add MONGODB_URI to the .env file.'));
  }
  connection ||= (async () => {
    const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    return client.db(process.env.MONGODB_DB || 'dce_memo').collection('stickers');
  })().catch((error) => {
    connection = null; // try again on the next request
    console.error('MongoDB connection failed:', error.message);
    throw fail(503, 'Cannot reach the database. Check MONGODB_URI and the Atlas IP access list.');
  });
  return connection;
}

function createApp({ stickers = mongoStickers, adminPassword = process.env.ADMIN_PASSWORD } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.VERCEL) app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.static(path.join(__dirname, 'public')));
  // Vercel serves public/ from its CDN and ignores express.static, so make sure "/" always lands on the page.
  app.get('/', (req, res) => res.redirect('/index.html'));
  app.use('/api', express.json({ limit: '10kb' }));

  /* ---------- admin session ---------- */
  const passwordReady = typeof adminPassword === 'string' && adminPassword.length >= 8;
  const hash = (text) => crypto.createHash('sha256').update(String(text)).digest();
  const sign = (expires) => crypto.createHmac('sha256', hash(`dce-memo:${adminPassword}`)).update(expires).digest('hex');
  const same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

  const signedIn = (req) => {
    const match = /(?:^|;\s*)memo_admin=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || '');
    return Boolean(passwordReady && match && Number(match[1]) > Date.now() && same(match[2], sign(match[1])));
  };
  const requireAdmin = (req, res, next) => {
    if (!signedIn(req)) throw fail(401, 'Please sign in.');
    next();
  };
  const cookie = (req, value, seconds) =>
    `memo_admin=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${seconds}${req.secure ? '; Secure' : ''}`;

  const attempts = new Map(); // slows down password guessing
  app.post('/api/admin/login', (req, res) => {
    if (!passwordReady) throw fail(503, 'Set ADMIN_PASSWORD (at least 8 characters) in the .env file, then restart.');
    const now = Date.now();
    const entry = attempts.get(req.ip);
    const recent = entry && entry.until > now ? entry : { count: 0, until: now + 10 * 60 * 1000 };
    if (recent.count >= 8) throw fail(429, 'Too many attempts. Wait 10 minutes.');
    if (!same(req.body?.password ?? '', adminPassword)) {
      attempts.set(req.ip, { count: recent.count + 1, until: recent.until });
      throw fail(401, 'Wrong password.');
    }
    attempts.delete(req.ip);
    const expires = String(now + SESSION_HOURS * 3600 * 1000);
    res.set('Set-Cookie', cookie(req, `${expires}.${sign(expires)}`, SESSION_HOURS * 3600));
    res.json({ ok: true });
  });
  app.post('/api/admin/logout', (req, res) => {
    res.set('Set-Cookie', cookie(req, '', 0));
    res.json({ ok: true });
  });
  app.get('/api/admin/me', (req, res) => res.json({ signedIn: signedIn(req), configured: passwordReady }));

  /* ---------- stickers ---------- */
  const describe = (doc) => ({
    id: String(doc._id),
    name: doc.name,
    active: doc.active,
    url: `/api/stickers/${doc._id}/image`,
  });
  const list = async (filter) => {
    const collection = await stickers();
    const docs = await collection.find(filter, { projection: { data: 0 } }).sort({ createdAt: -1 }).toArray();
    return docs.map(describe);
  };
  const idOf = (req) => {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw fail(404, 'Sticker not found.');
    return new ObjectId(req.params.id);
  };
  const cleanName = (value) => String(value ?? '').trim().slice(0, 40) || 'Sticker';

  app.get('/api/stickers', async (req, res) => res.json(await list({ active: true })));

  app.get('/api/stickers/:id/image', async (req, res) => {
    const _id = idOf(req);
    const doc = await (await stickers()).findOne({ _id }, { promoteBuffers: true });
    if (!doc) throw fail(404, 'Sticker not found.');
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type('image/png').send(doc.data);
  });

  app.get('/api/admin/stickers', requireAdmin, async (req, res) => res.json(await list({})));

  app.post('/api/admin/stickers', requireAdmin, express.raw({ type: 'image/png', limit: MAX_STICKER_BYTES }),
    async (req, res) => {
      const data = req.body;
      if (!Buffer.isBuffer(data) || !data.subarray(0, 8).equals(PNG_HEADER)) {
        throw fail(400, 'Only PNG images can be stored.');
      }
      const doc = { name: cleanName(req.query.name), data, active: true, createdAt: new Date() };
      const { insertedId } = await (await stickers()).insertOne(doc);
      res.status(201).json(describe({ ...doc, _id: insertedId }));
    });

  app.patch('/api/admin/stickers/:id', requireAdmin, async (req, res) => {
    const change = {};
    if (typeof req.body?.name === 'string') change.name = cleanName(req.body.name);
    if (typeof req.body?.active === 'boolean') change.active = req.body.active;
    if (!Object.keys(change).length) throw fail(400, 'Nothing to change.');
    const { matchedCount } = await (await stickers()).updateOne({ _id: idOf(req) }, { $set: change });
    if (!matchedCount) throw fail(404, 'Sticker not found.');
    res.json({ ok: true });
  });

  app.delete('/api/admin/stickers/:id', requireAdmin, async (req, res) => {
    const { deletedCount } = await (await stickers()).deleteOne({ _id: idOf(req) });
    if (!deletedCount) throw fail(404, 'Sticker not found.');
    res.json({ ok: true });
  });

  app.use('/api', () => { throw fail(404, 'Not found.'); });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || 500;
    if (status === 500) console.error(error);
    const message = status === 413 ? 'The image is larger than 1 MB.'
      : error.expose ? error.message
      : 'Something went wrong on the server.';
    res.status(status).json({ error: message });
  });

  return app;
}

const app = createApp();
module.exports = app;
module.exports.createApp = createApp;

if (require.main === module) {
  const port = Number(process.env.PORT) || 5173;
  app.listen(port, () => {
    console.log(`DCE Memo:     http://localhost:${port}`);
    console.log(`Admin panel:  http://localhost:${port}/admin.html`);
  });
}

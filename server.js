const express = require('express');
const session = require('express-session');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const db = require('./database/db');

const UPLOADS = path.join(__dirname, 'public/uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const CATEGORIES = ['Laptops', 'Mobiles', 'Headphones', 'Smartwatches', 'Accessories'];
const STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];

class UserError extends Error {}            // message is safe to show to the visitor (HTTP 400)
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);   // async errors -> error handler

const app = express();
app.use(express.json());
app.use(session({ secret: 'gadgethub-secret-change-me', resave: false, saveUninitialized: false, cookie: { maxAge: 86400000 } }));
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname).toLowerCase())
  }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (req, file, cb) => /^image\/(jpeg|png|webp)$/.test(file.mimetype)
    ? cb(null, true) : cb(new UserError('Only JPG, PNG or WEBP images allowed.'))
});
const needLogin = (req, res, next) => req.session.user ? next() : res.status(401).json({ error: 'Please login first.' });
const needAdmin = (req, res, next) => req.session.admin ? next() : res.status(403).json({ error: 'Admin only.' });

// ---------- helpers ----------
async function withSpecs(rows) {
  if (!rows.length) return [];
  const specs = {};
  (await db.all('SELECT product_id, spec_key, spec_value FROM product_specs WHERE product_id = ANY($1::int[]) ORDER BY id', [rows.map(p => p.id)]))
    .forEach(s => (specs[s.product_id] ||= {})[s.spec_key] = s.spec_value);
  return rows.map(p => ({ ...p, specs: specs[p.id] || {} }));
}
async function withItems(orders) {
  if (!orders.length) return orders;
  const items = await db.all('SELECT order_id, product_id AS id, name, quantity AS qty, unit_price AS price FROM order_items WHERE order_id = ANY($1::int[]) ORDER BY id', [orders.map(o => o.id)]);
  orders.forEach(o => o.items = items.filter(i => i.order_id === o.id));
  return orders;
}
async function saveSpecs(q, productId, raw) {
  let obj = {};
  try { obj = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch { obj = {}; }
  await q('DELETE FROM product_specs WHERE product_id=$1', [productId]);
  for (const [k, v] of Object.entries(obj))
    if (String(k).trim()) await q('INSERT INTO product_specs(product_id,spec_key,spec_value) VALUES($1,$2,$3)', [productId, String(k).trim(), String(v).trim()]);
}
function removeUpload(image) {
  if (image && image.startsWith('/uploads/')) fs.unlink(path.join(UPLOADS, path.basename(image)), () => {});
}
function validateProduct(b) {
  const errors = [];
  if ((b.name || '').trim().length < 3) errors.push('Name is required (min 3 chars).');
  if (!(b.brand || '').trim()) errors.push('Brand is required.');
  if (!CATEGORIES.includes(b.category)) errors.push('Choose a valid category.');
  if (!(Number(b.price) > 0)) errors.push('Price must be a positive number.');
  if (!/^\d+$/.test(String(b.stock ?? ''))) errors.push('Stock must be a whole number (0 or more).');
  return errors;
}
const isTrue = v => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;

// ---------- AUTH (customers) ----------
app.post('/api/register', h(async (req, res) => {
  const { name = '', email = '', password = '' } = req.body;
  const e = email.trim().toLowerCase();
  const errors = [];
  if (name.trim().length < 3) errors.push('Name must be at least 3 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) errors.push('Enter a valid email.');
  if (password.length < 6) errors.push('Password must be at least 6 characters.');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  if (await db.get('SELECT id FROM users WHERE email=$1', [e]))
    return res.status(400).json({ error: 'Email already registered.' });
  await db.query('INSERT INTO users(name,email,password) VALUES($1,$2,$3)', [name.trim(), e, bcrypt.hashSync(password, 10)]);
  res.json({ ok: true });
}));
app.post('/api/login', h(async (req, res) => {
  const u = await db.get("SELECT * FROM users WHERE email=$1 AND role='user'", [(req.body.email || '').trim().toLowerCase()]);
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password))
    return res.status(401).json({ error: 'Invalid email or password.' });
  req.session.user = { id: u.id, name: u.name, email: u.email };
  res.json(req.session.user);
}));
app.post('/api/logout', (req, res) => { delete req.session.user; res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json(req.session.user || null));

// ---------- AUTH (admin) ----------
app.post('/api/admin/login', h(async (req, res) => {
  const u = await db.get("SELECT * FROM users WHERE email=$1 AND role='admin'", [(req.body.email || '').trim().toLowerCase()]);
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password))
    return res.status(401).json({ error: 'Invalid admin credentials.' });
  req.session.admin = { id: u.id, name: u.name, email: u.email };
  res.json(req.session.admin);
}));
app.post('/api/admin/logout', (req, res) => { delete req.session.admin; res.json({ ok: true }); });
app.get('/api/admin/me', (req, res) => res.json(req.session.admin || null));

// ---------- PRODUCTS ----------
app.get('/api/products', h(async (req, res) => {
  const q = (req.query.q || '').trim();
  const rows = q
    ? await db.all('SELECT * FROM products WHERE name ILIKE $1 OR brand ILIKE $1 ORDER BY id DESC', [`%${q}%`])
    : await db.all('SELECT * FROM products ORDER BY id DESC');
  res.json(await withSpecs(rows));
}));
app.get('/api/products/:id', h(async (req, res) => {
  const p = /^\d+$/.test(req.params.id) && await db.get('SELECT * FROM products WHERE id=$1', [req.params.id]);
  p ? res.json((await withSpecs([p]))[0]) : res.status(404).json({ error: 'Product not found.' });
}));
app.post('/api/products', needAdmin, upload.single('imageFile'), h(async (req, res) => {
  const b = req.body;
  const errors = validateProduct(b);
  if (errors.length) { if (req.file) removeUpload('/uploads/' + req.file.filename); return res.status(400).json({ error: errors.join(' ') }); }
  const image = req.file ? '/uploads/' + req.file.filename : '';
  const id = await db.tx(async q => {
    const r = await q('INSERT INTO products(category,name,brand,price,stock,description,image,featured) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [b.category, b.name.trim(), b.brand.trim(), Number(b.price), Number(b.stock), (b.description || '').trim(), image, isTrue(b.featured)]);
    await saveSpecs(q, r.rows[0].id, b.specs);
    return r.rows[0].id;
  });
  res.json({ id });
}));
app.put('/api/products/:id', needAdmin, upload.single('imageFile'), h(async (req, res) => {
  const old = /^\d+$/.test(req.params.id) && await db.get('SELECT * FROM products WHERE id=$1', [req.params.id]);
  if (!old) { if (req.file) removeUpload('/uploads/' + req.file.filename); return res.status(404).json({ error: 'Product not found.' }); }
  const b = req.body;
  const errors = validateProduct(b);
  if (errors.length) { if (req.file) removeUpload('/uploads/' + req.file.filename); return res.status(400).json({ error: errors.join(' ') }); }
  const image = req.file ? '/uploads/' + req.file.filename : old.image;
  await db.tx(async q => {
    await q('UPDATE products SET category=$1, name=$2, brand=$3, price=$4, stock=$5, description=$6, image=$7, featured=$8 WHERE id=$9',
      [b.category, b.name.trim(), b.brand.trim(), Number(b.price), Number(b.stock), (b.description || '').trim(), image, isTrue(b.featured), old.id]);
    await saveSpecs(q, old.id, b.specs);
  });
  if (req.file) removeUpload(old.image);
  res.json({ ok: true });
}));
app.delete('/api/products/:id', needAdmin, h(async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.json({ ok: true });
  const old = await db.get('SELECT image FROM products WHERE id=$1', [req.params.id]);
  await db.query('DELETE FROM products WHERE id=$1', [req.params.id]);
  if (old) removeUpload(old.image);
  res.json({ ok: true });
}));

// ---------- REVIEWS ----------
app.get('/api/products/:id/reviews', h(async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.json([]);
  res.json(await db.all(
    'SELECT r.id, r.rating, r.comment, r.created_at, u.name AS "userName" FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=$1 ORDER BY r.id DESC',
    [req.params.id]));
}));
app.post('/api/products/:id/reviews', needLogin, h(async (req, res) => {
  const rating = Number(req.body.rating), comment = (req.body.comment || '').trim();
  if (!/^\d+$/.test(req.params.id) || !(await db.get('SELECT id FROM products WHERE id=$1', [req.params.id])))
    return res.status(404).json({ error: 'Product not found.' });
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Please select a rating.' });
  if (comment.length < 3) return res.status(400).json({ error: 'Comment must be at least 3 characters.' });
  await db.query('INSERT INTO reviews(product_id,user_id,rating,comment) VALUES($1,$2,$3,$4)', [req.params.id, req.session.user.id, Math.round(rating), comment]);
  res.json({ ok: true });
}));

// ---------- ORDERS ----------
app.post('/api/orders', needLogin, h(async (req, res) => {
  const { items, address = '', phone = '' } = req.body;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Your cart is empty.' });
  const errors = [];
  if (address.trim().length < 10) errors.push('Address must be at least 10 characters.');
  if (!/^[0-9+\- ]{10,15}$/.test(phone.trim())) errors.push('Enter a valid phone number.');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  const id = await db.tx(async q => {
    let total = 0; const rows = [];
    for (const it of items) {
      const p = (await q('SELECT * FROM products WHERE id=$1 FOR UPDATE', [parseInt(it.id) || 0])).rows[0];   // locked until the order is saved
      const qty = Math.max(1, parseInt(it.qty) || 1);
      if (!p) throw new UserError('A product in your cart no longer exists.');
      if (qty > p.stock) throw new UserError(p.name + ' has insufficient stock.');
      total += p.price * qty; rows.push([p, qty]);
    }
    const o = await q('INSERT INTO orders(user_id,total_amount,delivery_address,phone) VALUES($1,$2,$3,$4) RETURNING id',
      [req.session.user.id, total, address.trim(), phone.trim()]);
    for (const [p, qty] of rows) {
      await q('INSERT INTO order_items(order_id,product_id,name,quantity,unit_price) VALUES($1,$2,$3,$4,$5)', [o.rows[0].id, p.id, p.name, qty, p.price]);
      await q('UPDATE products SET stock = stock - $1 WHERE id=$2', [qty, p.id]);
    }
    return o.rows[0].id;
  });
  res.json({ id });
}));
app.get('/api/orders', needLogin, h(async (req, res) => {
  res.json(await withItems(await db.all('SELECT * FROM orders WHERE user_id=$1 ORDER BY id DESC', [req.session.user.id])));
}));

// ---------- ADMIN ----------
app.get('/api/admin/orders', needAdmin, h(async (req, res) => {
  res.json(await withItems(await db.all('SELECT o.*, u.name AS customer FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC')));
}));
app.put('/api/admin/orders/:id/status', needAdmin, h(async (req, res) => {
  if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status.' });
  if (/^\d+$/.test(req.params.id)) await db.query('UPDATE orders SET status=$1 WHERE id=$2', [req.body.status, req.params.id]);
  res.json({ ok: true });
}));
app.get('/api/admin/users', needAdmin, h(async (req, res) =>
  res.json(await db.all("SELECT id, name, email, created_at FROM users WHERE role='user' ORDER BY id"))));
app.delete('/api/admin/users/:id', needAdmin, h(async (req, res) => {
  if (/^\d+$/.test(req.params.id)) await db.query("DELETE FROM users WHERE id=$1 AND role='user'", [req.params.id]);
  res.json({ ok: true });
}));
app.get('/api/admin/stats', needAdmin, h(async (req, res) => res.json({
  users: (await db.get("SELECT COUNT(*) c FROM users WHERE role='user'")).c,
  orders: (await db.get('SELECT COUNT(*) c FROM orders')).c,
  products: (await db.get('SELECT COUNT(*) c FROM products')).c,
  sales: (await db.get("SELECT COALESCE(SUM(total_amount),0) s FROM orders WHERE status<>'Cancelled'")).s
})));
app.post('/api/admin/reset', needAdmin, h(async (req, res) => { await db.resetToSeed(); res.json({ ok: true }); }));

// Unknown API route -> JSON, upload/other errors -> JSON
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use((err, req, res, next) => {
  if (err instanceof UserError || err instanceof multer.MulterError)
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image must be under 3MB.' : err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
  console.error(err);
  res.status(500).json({ error: 'Server error. Please check the terminal window for details.' });
});

// ---------- START ----------
const PORT = process.env.PORT || 3000;
db.init().then(() => {
  app.listen(PORT, () => console.log(`GadgetHub running at http://localhost:${PORT}`))
    .on('error', e => {
      console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Close the other server or run:  set PORT=3001 && node server.js` : e);
      process.exit(1);
    });
}).catch(e => {
  const hint = e.code === 'ECONNREFUSED' ? 'PostgreSQL chal nahi raha. Windows mein Services -> postgresql-x64-xx ko Start karein.'
    : e.code === '28P01' ? 'PostgreSQL ka password galat hai. database/config.js mein password apna wala likhein.'
    : 'database/config.js mein host, port, user aur password check karein.';
  console.error('\nPostgreSQL se connect nahi ho saka: ' + (e.message || e.code) + '\n-> ' + hint + '\n');
  process.exit(1);
});

const path = require('path');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const db = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'bakery_uas_dev_secret';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let dbReadyPromise = null;
function initDbOnce() {
  if (!dbReadyPromise) {
    dbReadyPromise = db.ensureDbReady();
  }
  return dbReadyPromise;
}

app.use('/api', async (req, res, next) => {
  await initDbOnce();
  next();
});

// ============================================================================
// Middleware Auth & Role
// ============================================================================
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Silakan login terlebih dahulu.' });
  }
  try {
    req.user = jwt.verify(authHeader.slice(7).trim(), JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Sesi login tidak valid atau kedaluwarsa.' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Akses ditolak untuk role ini.' });
    }
    return next();
  };
}

// ============================================================================
// Health Check
// ============================================================================
app.get('/api/v1/health', async (req, res) => {
  try {
    const result = await db.query('SELECT NOW() AS server_time, current_database() AS database');
    res.json({ success: true, message: 'API & PostgreSQL terhubung.', data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal terhubung ke PostgreSQL.', error: err.message });
  }
});

// ============================================================================
// Auth Routes
// ============================================================================
app.post('/api/v1/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email dan password wajib diisi.' });
    }

    const result = await db.query(
      'SELECT id, name, email, password_hash, role, is_active FROM users WHERE LOWER(email) = LOWER($1)',
      [email.trim()]
    );
    const user = result.rows[0];
    if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ success: false, message: 'Email atau password salah.' });
    }

    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
    );

    return res.json({
      success: true,
      message: 'Login berhasil.',
      data: { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } },
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/v1/auth/me', authenticate, async (req, res, next) => {
  try {
    const result = await db.query(
      'SELECT id, name, email, role, is_active, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'User tidak ditemukan.' });
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Categories & Products
// ============================================================================
app.get('/api/v1/categories', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT c.id, c.name, c.description, COUNT(p.id)::INT AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY c.id ASC`
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/v1/products', async (req, res, next) => {
  try {
    const { category_id, search } = req.query;
    const conditions = [];
    const params = [];

    if (category_id) {
      params.push(Number(category_id));
      conditions.push(`p.category_id = $${params.length}`);
    }
    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT p.id, p.sku, p.name, p.category_id, c.name AS category_name,
              p.price::FLOAT8 AS price, p.stock, p.is_available, p.image_url, p.updated_at
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ${where}
       ORDER BY p.category_id ASC, p.id ASC`,
      params
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/v1/products', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { category_id, sku, name, price, stock = 0, image_url = null } = req.body;
    if (!category_id || !sku || !name || price === undefined) {
      return res.status(400).json({ success: false, message: 'category_id, sku, name, dan price wajib diisi.' });
    }

    await client.query('BEGIN');
    const insertRes = await client.query(
      `INSERT INTO products (category_id, sku, name, price, stock, is_available, image_url)
       VALUES ($1, $2, $3, $4, $5, TRUE, $6) RETURNING *`,
      [Number(category_id), sku.trim().toUpperCase(), name.trim(), Number(price), Number(stock), image_url]
    );
    const product = insertRes.rows[0];

    if (product.stock > 0) {
      await client.query(
        `INSERT INTO stock_logs (product_id, user_id, change_qty, type, note)
         VALUES ($1, $2, $3, 'IN', 'Stok awal produk baru')`,
        [product.id, req.user.id, product.stock]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: 'Produk ditambahkan.', data: product });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

app.patch('/api/v1/products/:id/stock', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { qty, note = 'Restock via Web Admin' } = req.body;
    const parsedQty = Number(qty);
    if (!Number.isInteger(parsedQty) || parsedQty === 0) {
      return res.status(400).json({ success: false, message: 'qty harus bilangan bulat selain 0.' });
    }
    const result = await db.query(
      'SELECT * FROM fn_restock_product($1, $2, $3, $4)',
      [Number(req.params.id), req.user.id, parsedQty, note]
    );
    return res.json({ success: true, message: 'Stok diperbarui.', data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Transactions (Kasir POS)
// ============================================================================
app.post('/api/v1/transactions', authenticate, requireRole('KASIR', 'ADMIN'), async (req, res, next) => {
  try {
    const { payment_method = 'CASH', paid_amount, items, notes = null } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Keranjang masih kosong.' });
    }

    const checkoutRes = await db.query(
      'SELECT * FROM fn_checkout_transaction($1, $2, $3, $4::jsonb, $5)',
      [req.user.id, payment_method.toUpperCase(), Number(paid_amount), JSON.stringify(items), notes]
    );
    const tx = checkoutRes.rows[0];

    const itemsRes = await db.query(
      `SELECT id, product_id, product_name_snapshot, unit_price::FLOAT8 AS unit_price,
              quantity, subtotal::FLOAT8 AS subtotal
       FROM transaction_items WHERE transaction_id = $1 ORDER BY id ASC`,
      [tx.transaction_id]
    );

    return res.status(201).json({
      success: true,
      message: 'Transaksi berhasil.',
      data: {
        id: tx.transaction_id,
        invoice_number: tx.invoice_number,
        total_amount: Number(tx.total_amount),
        paid_amount: Number(tx.paid_amount),
        change_amount: Number(tx.change_amount),
        payment_method: payment_method.toUpperCase(),
        cashier_name: req.user.name,
        notes,
        items: itemsRes.rows,
      },
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/v1/transactions', authenticate, async (req, res, next) => {
  try {
    const params = [];
    const where = req.user.role === 'KASIR' ? (params.push(req.user.id), 'WHERE t.user_id = $1') : '';
    const result = await db.query(
      `SELECT t.id, t.invoice_number, t.user_id, u.name AS cashier_name,
              t.total_amount::FLOAT8 AS total_amount, t.paid_amount::FLOAT8 AS paid_amount,
              t.change_amount::FLOAT8 AS change_amount, t.payment_method, t.status, t.notes,
              t.created_at, COALESCE(SUM(ti.quantity), 0)::INT AS total_items
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN transaction_items ti ON ti.transaction_id = t.id
       ${where}
       GROUP BY t.id, u.name
       ORDER BY t.created_at DESC
       LIMIT 30`,
      params
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/v1/transactions/:id', authenticate, async (req, res, next) => {
  try {
    const txRes = await db.query(
      `SELECT t.id, t.invoice_number, t.user_id, u.name AS cashier_name,
              t.total_amount::FLOAT8 AS total_amount, t.paid_amount::FLOAT8 AS paid_amount,
              t.change_amount::FLOAT8 AS change_amount, t.payment_method, t.status, t.notes, t.created_at
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       WHERE t.id = $1`,
      [req.params.id]
    );
    const tx = txRes.rows[0];
    if (!tx) return res.status(404).json({ success: false, message: 'Transaksi tidak ditemukan.' });
    if (req.user.role === 'KASIR' && tx.user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Akses ditolak.' });
    }

    const itemsRes = await db.query(
      `SELECT id, product_id, product_name_snapshot, unit_price::FLOAT8 AS unit_price,
              quantity, subtotal::FLOAT8 AS subtotal
       FROM transaction_items WHERE transaction_id = $1 ORDER BY id ASC`,
      [tx.id]
    );
    return res.json({ success: true, data: { ...tx, items: itemsRes.rows } });
  } catch (err) {
    return next(err);
  }
});

app.patch('/api/v1/transactions/:id/cancel', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { reason = 'Dibatalkan oleh admin' } = req.body || {};
    const result = await db.query(
      'SELECT * FROM fn_cancel_transaction($1, $2, $3)',
      [Number(req.params.id), req.user.id, reason]
    );
    return res.json({ success: true, message: 'Transaksi dibatalkan.', data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Reports (Admin)
// ============================================================================
app.get('/api/v1/reports/summary', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const dailyRes = await db.query(
      `SELECT sale_date, total_transactions::INT, total_items_sold::INT,
              gross_revenue::FLOAT8 AS gross_revenue
       FROM v_daily_sales_summary LIMIT 14`
    );
    const overallRes = await db.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'PAID')::INT AS total_paid_transactions,
              COALESCE(SUM(total_amount) FILTER (WHERE status = 'PAID'), 0)::FLOAT8 AS total_revenue,
              COUNT(*) FILTER (WHERE status = 'CANCELLED')::INT AS total_cancelled
       FROM transactions`
    );
    const lowStockRes = await db.query(
      'SELECT id, sku, name, stock FROM products WHERE stock <= 10 ORDER BY stock ASC'
    );
    return res.json({
      success: true,
      data: { overall: overallRes.rows[0], daily: dailyRes.rows, low_stock: lowStockRes.rows },
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/v1/reports/top-products', authenticate, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT product_id, sku, product_name, category_name,
              total_qty_sold::INT, total_revenue::FLOAT8 AS total_revenue
       FROM v_top_selling_products LIMIT 10`
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Global Error Handler
// ============================================================================
app.use((err, req, res, next) => {
  console.error('[API Error]', err.message);
  if (err.code === '23505') return res.status(409).json({ success: false, message: 'Data duplikat sudah terdaftar.' });
  if (err.code === '23503') return res.status(400).json({ success: false, message: 'Referensi data tidak valid.' });
  if (err.code === '23514' || err.code === 'P0001') return res.status(400).json({ success: false, message: err.message });
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Kesalahan server.' });
});

// Start server (localhost / Render) & export app (Vercel serverless)
if (require.main === module) {
  initDbOnce().finally(() => {
    app.listen(PORT, () => {
      console.log(`Server Bakery POS berjalan di http://localhost:${PORT}`);
    });
  });
}

module.exports = app;

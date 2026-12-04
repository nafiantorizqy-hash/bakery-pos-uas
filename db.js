const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production';
const dbUrl = process.env.DATABASE_URL || '';
const useSsl = isProduction || (dbUrl && !dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1'));

const pool = new Pool(
  dbUrl
    ? {
        connectionString: dbUrl,
        ssl: useSsl ? { rejectUnauthorized: false } : false,
      }
    : {
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME || 'bakery_pos',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || '',
      }
);

pool.on('error', (err) => {
  console.error('PostgreSQL pool error:', err.message);
});

const MENU_IMAGE_MAP = [
  ['RM-001', '/images/menu/rm-001-roti-cokelat.jpg'],
  ['RM-002', '/images/menu/rm-002-roti-keju.jpg'],
  ['RM-003', '/images/menu/rm-003-roti-srikaya.jpg'],
  ['PC-001', '/images/menu/pc-001-butter-croissant.jpg'],
  ['PC-002', '/images/menu/pc-002-pain-au-chocolat.jpg'],
  ['PC-003', '/images/menu/pc-003-cinnamon-roll.jpg'],
  ['CT-001', '/images/menu/ct-001-cheesecake.jpg'],
  ['CT-002', '/images/menu/ct-002-brownies.jpg'],
  ['MN-001', '/images/menu/mn-001-kopi-gula-aren.jpg'],
  ['MN-002', '/images/menu/mn-002-iced-chocolate.jpg'],
];

async function ensureDbReady() {
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT');

    for (const [sku, imageUrl] of MENU_IMAGE_MAP) {
      await client.query(
        `UPDATE products SET image_url = $1 WHERE sku = $2 AND (image_url IS NULL OR image_url = '')`,
        [imageUrl, sku]
      );
    }

    await client.query('DROP VIEW IF EXISTS v_products_catalog');
    await client.query(`
      CREATE VIEW v_products_catalog AS
      SELECT
          p.id, p.sku, p.name AS product_name,
          c.id AS category_id, c.name AS category_name,
          p.price, p.stock, p.is_available, p.image_url, p.updated_at
      FROM products p
      JOIN categories c ON c.id = p.category_id
      ORDER BY c.name, p.name
    `);

    const adminHash = await bcrypt.hash('admin123', 10);
    const kasirHash = await bcrypt.hash('kasir123', 10);

    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Owner Bakery', 'admin@bakery.local', $1, 'ADMIN')
       ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash
       WHERE users.password_hash LIKE '$2b$10$examplehash%'`,
      [adminHash]
    );
    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Kasir Pagi', 'kasir1@bakery.local', $1, 'KASIR')
       ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash
       WHERE users.password_hash LIKE '$2b$10$examplehash%'`,
      [kasirHash]
    );

    await client.query('COMMIT');
    console.log('PostgreSQL terhubung dan siap digunakan.');
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    if (err.code === '28P01') {
      console.error('Gagal login ke PostgreSQL: password DB_PASSWORD di file .env salah.');
    } else {
      console.error('Peringatan koneksi/sinkronisasi DB:', err.message);
    }
  } finally {
    if (client) client.release();
  }
}

module.exports = {
  pool,
  query: (text, params) => pool.query(text, params),
  ensureDbReady,
};

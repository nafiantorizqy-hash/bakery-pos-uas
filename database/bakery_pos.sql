-- ============================================================================
-- bakery_pos.sql — Skema Lengkap, Seed Data, Views & Query Tools
-- ============================================================================
-- Langkah 1 (jalankan terpisah di database postgres jika database belum ada):
-- CREATE DATABASE bakery_pos ENCODING 'UTF8';
--
-- Langkah 2: Jalankan seluruh isi file ini di dalam database "bakery_pos".
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'KASIR')),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
    id           SERIAL PRIMARY KEY,
    category_id  INT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    sku          VARCHAR(50) NOT NULL UNIQUE,
    name         VARCHAR(150) NOT NULL,
    price        NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
    stock        INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    image_url    TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pastikan kolom image_url ada jika tabel products sudah dibuat sebelumnya
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;

CREATE SEQUENCE IF NOT EXISTS invoice_seq START 1;

CREATE TABLE IF NOT EXISTS transactions (
    id             SERIAL PRIMARY KEY,
    invoice_number VARCHAR(50) NOT NULL UNIQUE,
    user_id        INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    total_amount   NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    paid_amount    NUMERIC(12, 2) NOT NULL CHECK (paid_amount >= 0),
    change_amount  NUMERIC(12, 2) NOT NULL CHECK (change_amount >= 0),
    payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'DEBIT')),
    status         VARCHAR(20) NOT NULL DEFAULT 'PAID' CHECK (status IN ('PAID', 'CANCELLED')),
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transaction_items (
    id                    SERIAL PRIMARY KEY,
    transaction_id        INT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    product_id            INT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_name_snapshot VARCHAR(150) NOT NULL,
    unit_price            NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    quantity              INT NOT NULL CHECK (quantity > 0),
    subtotal              NUMERIC(12, 2) NOT NULL CHECK (subtotal >= 0)
);

CREATE TABLE IF NOT EXISTS stock_logs (
    id           SERIAL PRIMARY KEY,
    product_id   INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    user_id      INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    change_qty   INT NOT NULL,
    type         VARCHAR(20) NOT NULL CHECK (type IN ('IN', 'OUT', 'ADJUSTMENT')),
    reference_id INT,
    note         TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transaction_items_tx_id ON transaction_items(transaction_id);

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_products_updated_at ON products;
CREATE TRIGGER trg_products_updated_at
BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Seed Data Awal (password default: admin123 & kasir123)
INSERT INTO users (name, email, password_hash, role) VALUES
    ('Owner Bakery', 'admin@bakery.local', '$2a$10$qz/m7amGv14.lkS64Q0QZ.v6QUAP4PNM..iUVWhT.h8dX/3Gf6xI.', 'ADMIN'),
    ('Kasir Pagi',   'kasir1@bakery.local', '$2a$10$6Vr.H83X/M9Qd/s4kVFnxuBVYOSpFaCMIOkMuU1E4IsyJ7SkKNDze', 'KASIR')
ON CONFLICT (email) DO UPDATE
SET password_hash = EXCLUDED.password_hash
WHERE users.password_hash LIKE '$2b$10$examplehash%';

INSERT INTO categories (name, description) VALUES
    ('Roti Manis',         'Aneka roti lembut isi manis harian'),
    ('Pastry & Croissant', 'Pastry renyah berlapis mentega'),
    ('Cake & Tart',        'Kue potong dan kue ulang tahun'),
    ('Minuman',            'Kopi, cokelat, dan minuman pendamping')
ON CONFLICT (name) DO NOTHING;

INSERT INTO products (category_id, sku, name, price, stock, is_available, image_url) VALUES
    ((SELECT id FROM categories WHERE name = 'Roti Manis'),         'RM-001', 'Roti Cokelat Lumer',       12000.00, 30, TRUE, '/images/menu/rm-001-roti-cokelat.jpg'),
    ((SELECT id FROM categories WHERE name = 'Roti Manis'),         'RM-002', 'Roti Keju Susu',           13000.00, 25, TRUE, '/images/menu/rm-002-roti-keju.jpg'),
    ((SELECT id FROM categories WHERE name = 'Roti Manis'),         'RM-003', 'Roti Srikaya Pandan',      11000.00, 20, TRUE, '/images/menu/rm-003-roti-srikaya.jpg'),
    ((SELECT id FROM categories WHERE name = 'Pastry & Croissant'), 'PC-001', 'Butter Croissant',         18000.00, 20, TRUE, '/images/menu/pc-001-butter-croissant.jpg'),
    ((SELECT id FROM categories WHERE name = 'Pastry & Croissant'), 'PC-002', 'Pain au Chocolat',         21000.00, 15, TRUE, '/images/menu/pc-002-pain-au-chocolat.jpg'),
    ((SELECT id FROM categories WHERE name = 'Pastry & Croissant'), 'PC-003', 'Cinnamon Roll',            17000.00, 18, TRUE, '/images/menu/pc-003-cinnamon-roll.jpg'),
    ((SELECT id FROM categories WHERE name = 'Cake & Tart'),        'CT-001', 'Cheesecake Slice',         28000.00, 10, TRUE, '/images/menu/ct-001-cheesecake.jpg'),
    ((SELECT id FROM categories WHERE name = 'Cake & Tart'),        'CT-002', 'Chocolate Fudge Brownies', 25000.00, 12, TRUE, '/images/menu/ct-002-brownies.jpg'),
    ((SELECT id FROM categories WHERE name = 'Minuman'),            'MN-001', 'Es Kopi Susu Gula Aren',   18000.00, 40, TRUE, '/images/menu/mn-001-kopi-gula-aren.jpg'),
    ((SELECT id FROM categories WHERE name = 'Minuman'),            'MN-002', 'Iced Chocolate',           20000.00, 35, TRUE, '/images/menu/mn-002-iced-chocolate.jpg')
ON CONFLICT (sku) DO UPDATE
SET image_url = COALESCE(NULLIF(products.image_url, ''), EXCLUDED.image_url);

INSERT INTO stock_logs (product_id, user_id, change_qty, type, note)
SELECT
    p.id,
    (SELECT id FROM users WHERE email = 'admin@bakery.local'),
    p.stock,
    'IN',
    'Stok awal pembukaan toko'
FROM products p
WHERE NOT EXISTS (SELECT 1 FROM stock_logs LIMIT 1);

-- Views & Query Tools
DROP VIEW IF EXISTS v_products_catalog;
CREATE VIEW v_products_catalog AS
SELECT p.id, p.sku, p.name AS product_name, c.id AS category_id, c.name AS category_name,
       p.price, p.stock, p.is_available, p.image_url, p.updated_at
FROM products p JOIN categories c ON c.id = p.category_id
ORDER BY c.name, p.name;

CREATE OR REPLACE VIEW v_daily_sales_summary AS
SELECT DATE(t.created_at AT TIME ZONE 'Asia/Jakarta') AS sale_date,
       COUNT(DISTINCT t.id) AS total_transactions,
       COALESCE(SUM(ti.quantity), 0) AS total_items_sold,
       COALESCE(SUM(t.total_amount), 0) AS gross_revenue
FROM transactions t
LEFT JOIN (SELECT transaction_id, SUM(quantity) AS quantity FROM transaction_items GROUP BY transaction_id) ti
       ON ti.transaction_id = t.id
WHERE t.status = 'PAID'
GROUP BY DATE(t.created_at AT TIME ZONE 'Asia/Jakarta')
ORDER BY sale_date DESC;

CREATE OR REPLACE VIEW v_top_selling_products AS
SELECT p.id AS product_id, p.sku, p.name AS product_name, c.name AS category_name,
       SUM(ti.quantity) AS total_qty_sold, SUM(ti.subtotal) AS total_revenue
FROM transaction_items ti
JOIN transactions t ON t.id = ti.transaction_id
JOIN products p ON p.id = ti.product_id
JOIN categories c ON c.id = p.category_id
WHERE t.status = 'PAID'
GROUP BY p.id, p.sku, p.name, c.name
ORDER BY total_qty_sold DESC, total_revenue DESC;

CREATE OR REPLACE FUNCTION fn_restock_product(p_product_id INT, p_user_id INT, p_qty INT, p_note TEXT DEFAULT 'Restock produk')
RETURNS TABLE (product_id INT, product_name VARCHAR, new_stock INT) AS $$
DECLARE v_product RECORD; v_type VARCHAR(20);
BEGIN
    IF p_qty = 0 THEN RAISE EXCEPTION 'Jumlah perubahan stok tidak boleh 0'; END IF;
    SELECT id, name, stock INTO v_product FROM products WHERE id = p_product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Produk ID % tidak ditemukan', p_product_id; END IF;
    IF (v_product.stock + p_qty) < 0 THEN RAISE EXCEPTION 'Stok tidak boleh negatif'; END IF;
    v_type := CASE WHEN p_qty > 0 THEN 'IN' ELSE 'ADJUSTMENT' END;
    UPDATE products SET stock = stock + p_qty WHERE id = p_product_id
    RETURNING id, name, stock INTO product_id, product_name, new_stock;
    INSERT INTO stock_logs (product_id, user_id, change_qty, type, note) VALUES (p_product_id, p_user_id, p_qty, v_type, p_note);
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_checkout_transaction(p_user_id INT, p_payment_method VARCHAR, p_paid_amount NUMERIC, p_items JSONB, p_notes TEXT DEFAULT NULL)
RETURNS TABLE (transaction_id INT, invoice_number VARCHAR, total_amount NUMERIC, paid_amount NUMERIC, change_amount NUMERIC) AS $$
DECLARE
    v_user_active BOOLEAN; v_item RECORD; v_product RECORD;
    v_total NUMERIC(12, 2) := 0; v_change NUMERIC(12, 2) := 0; v_invoice VARCHAR(50); v_tx_id INT;
BEGIN
    SELECT is_active INTO v_user_active FROM users WHERE id = p_user_id;
    IF NOT FOUND OR NOT v_user_active THEN RAISE EXCEPTION 'User tidak aktif'; END IF;
    IF p_payment_method NOT IN ('CASH', 'QRIS', 'DEBIT') THEN RAISE EXCEPTION 'Metode pembayaran tidak valid'; END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Item kosong'; END IF;

    FOR v_item IN
        SELECT (e->>'product_id')::INT AS product_id, SUM((e->>'quantity')::INT)::INT AS quantity
        FROM jsonb_array_elements(p_items) AS e GROUP BY (e->>'product_id')::INT ORDER BY (e->>'product_id')::INT
    LOOP
        IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN RAISE EXCEPTION 'Quantity tidak valid'; END IF;
        SELECT id, name, price, stock, is_available INTO v_product FROM products WHERE id = v_item.product_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Produk ID % tidak ditemukan', v_item.product_id; END IF;
        IF NOT v_product.is_available THEN RAISE EXCEPTION 'Produk "%" tidak tersedia', v_product.name; END IF;
        IF v_product.stock < v_item.quantity THEN RAISE EXCEPTION 'Stok "%" kurang (sisa %)', v_product.name, v_product.stock; END IF;
        v_total := v_total + (v_product.price * v_item.quantity);
    END LOOP;

    IF p_paid_amount < v_total THEN RAISE EXCEPTION 'Pembayaran kurang dari total %', v_total; END IF;
    v_change := p_paid_amount - v_total;
    v_invoice := 'INV-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD') || '-' || LPAD(nextval('invoice_seq')::TEXT, 4, '0');

    INSERT INTO transactions (invoice_number, user_id, total_amount, paid_amount, change_amount, payment_method, status, notes)
    VALUES (v_invoice, p_user_id, v_total, p_paid_amount, v_change, p_payment_method, 'PAID', p_notes) RETURNING id INTO v_tx_id;

    FOR v_item IN
        SELECT (e->>'product_id')::INT AS product_id, SUM((e->>'quantity')::INT)::INT AS quantity
        FROM jsonb_array_elements(p_items) AS e GROUP BY (e->>'product_id')::INT ORDER BY (e->>'product_id')::INT
    LOOP
        SELECT id, name, price INTO v_product FROM products WHERE id = v_item.product_id;
        UPDATE products SET stock = stock - v_item.quantity WHERE id = v_item.product_id;
        INSERT INTO transaction_items (transaction_id, product_id, product_name_snapshot, unit_price, quantity, subtotal)
        VALUES (v_tx_id, v_item.product_id, v_product.name, v_product.price, v_item.quantity, (v_product.price * v_item.quantity));
        INSERT INTO stock_logs (product_id, user_id, change_qty, type, reference_id, note)
        VALUES (v_item.product_id, p_user_id, -v_item.quantity, 'OUT', v_tx_id, 'Penjualan ' || v_invoice);
    END LOOP;

    transaction_id := v_tx_id; invoice_number := v_invoice; total_amount := v_total; paid_amount := p_paid_amount; change_amount := v_change;
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_cancel_transaction(p_transaction_id INT, p_user_id INT, p_reason TEXT DEFAULT 'Dibatalkan admin')
RETURNS TABLE (transaction_id INT, invoice_number VARCHAR, new_status VARCHAR) AS $$
DECLARE v_tx RECORD; v_item RECORD;
BEGIN
    SELECT * INTO v_tx FROM transactions WHERE id = p_transaction_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Transaksi tidak ditemukan'; END IF;
    IF v_tx.status = 'CANCELLED' THEN RAISE EXCEPTION 'Transaksi sudah dibatalkan'; END IF;

    FOR v_item IN SELECT ti.product_id, ti.quantity FROM transaction_items ti WHERE ti.transaction_id = p_transaction_id ORDER BY ti.product_id LOOP
        PERFORM 1 FROM products WHERE id = v_item.product_id FOR UPDATE;
        UPDATE products SET stock = stock + v_item.quantity WHERE id = v_item.product_id;
        INSERT INTO stock_logs (product_id, user_id, change_qty, type, reference_id, note)
        VALUES (v_item.product_id, p_user_id, v_item.quantity, 'ADJUSTMENT', p_transaction_id, 'Batal ' || v_tx.invoice_number);
    END LOOP;

    UPDATE transactions SET status = 'CANCELLED', notes = COALESCE(notes || ' | ', '') || 'CANCELLED: ' || COALESCE(p_reason, '-') WHERE id = p_transaction_id;
    transaction_id := v_tx.id; invoice_number := v_tx.invoice_number; new_status := 'CANCELLED';
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

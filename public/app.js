const API_BASE = '/api/v1';

const CATEGORY_SHOWCASE_IMAGES = {
  'Roti Manis': '/images/menu/rm-001-roti-cokelat.jpg',
  'Pastry & Croissant': '/images/menu/pc-001-butter-croissant.jpg',
  'Cake & Tart': '/images/menu/ct-001-cheesecake.jpg',
  'Minuman': '/images/menu/mn-001-kopi-gula-aren.jpg',
};

const state = {
  token: localStorage.getItem('bakery_token') || null,
  user: JSON.parse(localStorage.getItem('bakery_user') || 'null'),
  categories: [],
  products: [],
  selectedCategory: 'all',
  searchQuery: '',
  cart: [],
};

// Helpers
const formatRp = (num) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(num || 0));

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function showToast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast${isError ? ' error' : ''}`;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 3200);
}

async function apiFetch(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const json = await res.json();
  if (!res.ok) {
    if (res.status === 401 && state.token) {
      logout();
    }
    throw new Error(json.message || 'Terjadi kesalahan API');
  }
  return json;
}

// Modal helpers
function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

// Auth
function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem('bakery_token', token);
  localStorage.setItem('bakery_user', JSON.stringify(user));
  renderAuthState();
  loadProtectedPanels();
}

function logout() {
  state.token = null;
  state.user = null;
  localStorage.removeItem('bakery_token');
  localStorage.removeItem('bakery_user');
  renderAuthState();
  loadProtectedPanels();
}

function renderAuthState() {
  const btn = document.getElementById('authActionBtn');
  const cashierInfo = document.getElementById('cashierInfoText');
  if (state.user) {
    btn.textContent = `Logout (${state.user.name})`;
    cashierInfo.textContent = `${state.user.role}: ${state.user.name}`;
  } else {
    btn.textContent = 'Login Kasir';
    cashierInfo.textContent = 'Belum login (klik Login untuk checkout)';
  }
}

// Health check
async function checkDbHealth() {
  const badge = document.getElementById('dbStatusBadge');
  try {
    const res = await apiFetch('/health');
    badge.textContent = `DB: ${res.data.database} ✓`;
    badge.className = 'status-pill status-ok';
  } catch (err) {
    badge.textContent = 'DB Terputus ✕';
    badge.className = 'status-pill status-err';
  }
}

// Categories & Showcase
async function loadCategories() {
  try {
    const res = await apiFetch('/categories');
    state.categories = res.data || [];
    renderCategoryShowcase();
    renderCategoryFilters();
    renderCategorySelect();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderCategoryShowcase() {
  const grid = document.getElementById('categoryShowcaseGrid');
  grid.innerHTML = state.categories
    .map((cat) => {
      const img = CATEGORY_SHOWCASE_IMAGES[cat.name] || '/images/hero-bakery.jpg';
      return `
        <article class="category-card">
          <img src="${img}" alt="${escapeHtml(cat.name)}" loading="lazy" />
          <div class="category-card-body">
            <h3>${escapeHtml(cat.name)}</h3>
            <p>${escapeHtml(cat.description || 'Pilihan menu segar setiap hari.')}</p>
            <button class="btn-pill btn-sm" type="button" onclick="selectCategoryAndScroll(${cat.id})">
              Lihat Menu (${cat.product_count})
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderCategoryFilters() {
  const container = document.getElementById('categoryFilterPills');
  const buttons = [
    `<button class="filter-pill ${state.selectedCategory === 'all' ? 'active' : ''}" data-category="all" type="button">Semua Menu</button>`,
    ...state.categories.map(
      (cat) => `
      <button class="filter-pill ${Number(state.selectedCategory) === cat.id ? 'active' : ''}" data-category="${cat.id}" type="button">
        ${escapeHtml(cat.name)}
      </button>`
    ),
  ];
  container.innerHTML = buttons.join('');

  container.querySelectorAll('.filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCategory = btn.dataset.category;
      renderCategoryFilters();
      renderProducts();
    });
  });
}

function renderCategorySelect() {
  const select = document.getElementById('newProdCategory');
  if (!select) return;
  select.innerHTML = state.categories
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
    .join('');
}

window.selectCategoryAndScroll = (categoryId) => {
  state.selectedCategory = String(categoryId);
  renderCategoryFilters();
  renderProducts();
  document.getElementById('pos-section').scrollIntoView({ behavior: 'smooth' });
};

// Products
async function loadProducts() {
  try {
    const res = await apiFetch('/products');
    state.products = res.data || [];
    renderProducts();
    renderInventoryTable();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = state.products.filter((p) => {
    const matchCat =
      state.selectedCategory === 'all' || p.category_id === Number(state.selectedCategory);
    const matchSearch =
      !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="empty-state">Tidak ada menu roti yang sesuai pencarian.</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const outOfStock = !p.is_available || p.stock <= 0;
      const img = p.image_url || CATEGORY_SHOWCASE_IMAGES[p.category_name] || '/images/hero-bakery.jpg';
      return `
        <article class="product-card">
          <div class="product-thumb">
            <img src="${escapeHtml(img)}" alt="${escapeHtml(p.name)}" loading="lazy" />
            <span class="stock-badge ${outOfStock ? 'out' : ''}">
              ${outOfStock ? 'Habis' : `Stok: ${p.stock}`}
            </span>
          </div>
          <div class="product-body">
            <div class="product-meta">
              <span>${escapeHtml(p.category_name)}</span>
              <span>${escapeHtml(p.sku)}</span>
            </div>
            <h4>${escapeHtml(p.name)}</h4>
            <div class="product-footer">
              <span class="product-price">${formatRp(p.price)}</span>
              <button
                class="btn-pill btn-sm"
                type="button"
                ${outOfStock ? 'disabled' : ''}
                onclick="addToCart(${p.id})"
              >
                + Keranjang
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

// Cart / Kasir
window.addToCart = (productId) => {
  const product = state.products.find((p) => p.id === productId);
  if (!product || product.stock <= 0) return;

  const existing = state.cart.find((item) => item.product_id === productId);
  if (existing) {
    if (existing.quantity >= product.stock) {
      showToast(`Stok "${product.name}" hanya tersisa ${product.stock}`, true);
      return;
    }
    existing.quantity += 1;
  } else {
    state.cart.push({
      product_id: product.id,
      name: product.name,
      price: Number(product.price),
      quantity: 1,
      max_stock: product.stock,
    });
  }
  renderCart();
};

window.updateCartQty = (productId, delta) => {
  const item = state.cart.find((i) => i.product_id === productId);
  if (!item) return;

  const nextQty = item.quantity + delta;
  if (nextQty <= 0) {
    state.cart = state.cart.filter((i) => i.product_id !== productId);
  } else if (nextQty > item.max_stock) {
    showToast(`Maksimal stok tersedia: ${item.max_stock}`, true);
    return;
  } else {
    item.quantity = nextQty;
  }
  renderCart();
};

function getCartTotals() {
  const totalQty = state.cart.reduce((sum, i) => sum + i.quantity, 0);
  const totalAmount = state.cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
  return { totalQty, totalAmount };
}

function renderCart() {
  const container = document.getElementById('cartItemsContainer');
  const { totalQty, totalAmount } = getCartTotals();

  if (state.cart.length === 0) {
    container.innerHTML =
      '<div class="empty-state">Keranjang masih kosong.<br />Pilih roti di sebelah kiri untuk memulai transaksi.</div>';
  } else {
    container.innerHTML = state.cart
      .map(
        (item) => `
        <div class="cart-item">
          <div class="cart-item-info">
            <div class="cart-item-name">${escapeHtml(item.name)}</div>
            <div class="cart-item-price">${formatRp(item.price)} × ${item.quantity} = <strong>${formatRp(item.price * item.quantity)}</strong></div>
          </div>
          <div class="qty-controls">
            <button class="qty-btn" type="button" onclick="updateCartQty(${item.product_id}, -1)">−</button>
            <span>${item.quantity}</span>
            <button class="qty-btn" type="button" onclick="updateCartQty(${item.product_id}, 1)">+</button>
          </div>
        </div>
      `
      )
      .join('');
  }

  document.getElementById('cartTotalQty').textContent = totalQty;
  document.getElementById('cartTotalAmount').textContent = formatRp(totalAmount);
  updateChangePreview();
}

function updateChangePreview() {
  const { totalAmount } = getCartTotals();
  const paid = Number(document.getElementById('paidAmountInput').value || 0);
  const change = Math.max(0, paid - totalAmount);
  document.getElementById('changeAmountPreview').textContent = formatRp(change);
}

async function handleCheckout() {
  if (!state.token) {
    showToast('Silakan login sebagai Kasir atau Admin terlebih dahulu.', true);
    openModal('loginModal');
    return;
  }

  if (state.cart.length === 0) {
    showToast('Keranjang belanja masih kosong.', true);
    return;
  }

  const { totalAmount } = getCartTotals();
  const paymentMethod = document.getElementById('paymentMethodSelect').value;
  let paidAmount = Number(document.getElementById('paidAmountInput').value || 0);
  if (paymentMethod !== 'CASH' && paidAmount === 0) {
    paidAmount = totalAmount;
  }

  if (paidAmount < totalAmount) {
    showToast(`Nominal pembayaran kurang dari total (${formatRp(totalAmount)})`, true);
    return;
  }

  const notes = document.getElementById('txNotesInput').value.trim() || null;

  try {
    const res = await apiFetch('/transactions', {
      method: 'POST',
      body: JSON.stringify({
        payment_method: paymentMethod,
        paid_amount: paidAmount,
        notes,
        items: state.cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
      }),
    });

    showToast(`Transaksi ${res.data.invoice_number} berhasil!`);
    state.cart = [];
    document.getElementById('paidAmountInput').value = '';
    document.getElementById('txNotesInput').value = '';
    renderCart();
    showReceipt(res.data);

    await Promise.all([loadProducts(), loadProtectedPanels()]);
  } catch (err) {
    showToast(err.message, true);
  }
}

function showReceipt(tx) {
  const body = document.getElementById('receiptBody');
  const timeStr = tx.created_at
    ? new Date(tx.created_at).toLocaleString('id-ID')
    : new Date().toLocaleString('id-ID');

  body.innerHTML = `
    <div style="text-align:center;margin-bottom:8px;">
      <strong>BAKERY ARTISAN</strong><br />
      <span>${escapeHtml(tx.invoice_number)}</span>
    </div>
    <div class="receipt-divider"></div>
    <div class="receipt-row"><span>Kasir</span><span>${escapeHtml(tx.cashier_name || '-')}</span></div>
    <div class="receipt-row"><span>Waktu</span><span>${escapeHtml(timeStr)}</span></div>
    <div class="receipt-row"><span>Metode</span><span>${escapeHtml(tx.payment_method)}</span></div>
    <div class="receipt-divider"></div>
    ${(tx.items || [])
      .map(
        (it) => `
      <div class="receipt-row">
        <span>${escapeHtml(it.product_name_snapshot)} (${it.quantity}×)</span>
        <span>${formatRp(it.subtotal)}</span>
      </div>
    `
      )
      .join('')}
    <div class="receipt-divider"></div>
    <div class="receipt-row"><strong>Total</strong><strong>${formatRp(tx.total_amount)}</strong></div>
    <div class="receipt-row"><span>Dibayar</span><span>${formatRp(tx.paid_amount)}</span></div>
    <div class="receipt-row"><span>Kembalian</span><span>${formatRp(tx.change_amount)}</span></div>
    ${tx.notes ? `<div class="receipt-divider"></div><div>Catatan: ${escapeHtml(tx.notes)}</div>` : ''}
  `;
  openModal('receiptModal');
}

// Protected Operations Panels (History, Reports, Inventory)
async function loadProtectedPanels() {
  const isLoggedIn = Boolean(state.token && state.user);
  const isAdmin = isLoggedIn && state.user.role === 'ADMIN';

  document.getElementById('historyLockNotice').classList.toggle('hidden', isLoggedIn);
  document.getElementById('historyContent').classList.toggle('hidden', !isLoggedIn);

  document.getElementById('reportsLockNotice').classList.toggle('hidden', isAdmin);
  document.getElementById('reportsContent').classList.toggle('hidden', !isAdmin);

  document.getElementById('inventoryLockNotice').classList.toggle('hidden', isAdmin);
  document.getElementById('inventoryContent').classList.toggle('hidden', !isAdmin);

  if (isLoggedIn) {
    await loadTransactions();
  }
  if (isAdmin) {
    await loadReports();
    renderInventoryTable();
  }
}

async function loadTransactions() {
  try {
    const res = await apiFetch('/transactions');
    const tbody = document.getElementById('historyTableBody');
    const isAdmin = state.user?.role === 'ADMIN';

    if (!res.data || res.data.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8">Belum ada transaksi tercatat.</td></tr>';
      return;
    }

    tbody.innerHTML = res.data
      .map((tx) => {
        const badgeClass = tx.status === 'PAID' ? 'badge-paid' : 'badge-cancelled';
        return `
          <tr>
            <td><strong>${escapeHtml(tx.invoice_number)}</strong></td>
            <td>${new Date(tx.created_at).toLocaleString('id-ID')}</td>
            <td>${escapeHtml(tx.cashier_name)}</td>
            <td>${tx.total_items} pcs</td>
            <td>${escapeHtml(tx.payment_method)}</td>
            <td>${formatRp(tx.total_amount)}</td>
            <td><span class="badge ${badgeClass}">${escapeHtml(tx.status)}</span></td>
            <td style="display:flex;gap:6px;">
              <button class="chip-btn" type="button" onclick="viewReceipt(${tx.id})">Struk</button>
              ${
                isAdmin && tx.status === 'PAID'
                  ? `<button class="btn-danger-sm" type="button" onclick="cancelTransaction(${tx.id})">Batal</button>`
                  : ''
              }
            </td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.viewReceipt = async (id) => {
  try {
    const res = await apiFetch(`/transactions/${id}`);
    showReceipt(res.data);
  } catch (err) {
    showToast(err.message, true);
  }
};

window.cancelTransaction = async (id) => {
  const reason = prompt('Alasan pembatalan transaksi:', 'Salah input pesanan');
  if (reason === null) return;
  try {
    await apiFetch(`/transactions/${id}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({ reason }),
    });
    showToast('Transaksi dibatalkan dan stok dikembalikan.');
    await Promise.all([loadProducts(), loadProtectedPanels()]);
  } catch (err) {
    showToast(err.message, true);
  }
};

async function loadReports() {
  try {
    const [summaryRes, topRes] = await Promise.all([
      apiFetch('/reports/summary'),
      apiFetch('/reports/top-products'),
    ]);

    const overall = summaryRes.data.overall;
    const lowCount = (summaryRes.data.low_stock || []).length;

    document.getElementById('reportStatsGrid').innerHTML = `
      <div class="stat-card">
        <div class="stat-label">Total Omzet (PAID)</div>
        <div class="stat-value">${formatRp(overall.total_revenue)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Transaksi Sukses</div>
        <div class="stat-value">${overall.total_paid_transactions}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Transaksi Dibatalkan</div>
        <div class="stat-value">${overall.total_cancelled}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Produk Stok Menipis (≤ 10)</div>
        <div class="stat-value">${lowCount}</div>
      </div>
    `;

    const dailyBody = document.getElementById('dailyReportBody');
    dailyBody.innerHTML =
      (summaryRes.data.daily || [])
        .map(
          (d) => `
        <tr>
          <td>${new Date(d.sale_date).toLocaleDateString('id-ID')}</td>
          <td>${d.total_transactions}</td>
          <td>${d.total_items_sold}</td>
          <td><strong>${formatRp(d.gross_revenue)}</strong></td>
        </tr>`
        )
        .join('') || '<tr><td colspan="4">Belum ada data penjualan.</td></tr>';

    const topBody = document.getElementById('topProductsBody');
    topBody.innerHTML =
      (topRes.data || [])
        .map(
          (p) => `
        <tr>
          <td><strong>${escapeHtml(p.product_name)}</strong></td>
          <td>${escapeHtml(p.category_name)}</td>
          <td>${p.total_qty_sold}</td>
          <td>${formatRp(p.total_revenue)}</td>
        </tr>`
        )
        .join('') || '<tr><td colspan="4">Belum ada produk terjual.</td></tr>';
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderInventoryTable() {
  const tbody = document.getElementById('inventoryTableBody');
  if (!tbody) return;
  tbody.innerHTML = state.products
    .map(
      (p) => `
      <tr>
        <td>${escapeHtml(p.sku)}</td>
        <td>${escapeHtml(p.name)}</td>
        <td><strong>${p.stock}</strong></td>
        <td>
          <div class="restock-inline">
            <input type="number" id="restockQty-${p.id}" value="10" />
            <button class="chip-btn" type="button" onclick="restockProduct(${p.id})">+ Restock</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

window.restockProduct = async (productId) => {
  const qty = Number(document.getElementById(`restockQty-${productId}`).value);
  if (!qty) return;
  try {
    await apiFetch(`/products/${productId}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ qty, note: 'Restock via Web Admin' }),
    });
    showToast('Stok produk diperbarui.');
    await Promise.all([loadProducts(), loadReports()]);
  } catch (err) {
    showToast(err.message, true);
  }
};

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
  renderAuthState();
  renderCart();
  checkDbHealth();
  loadCategories();
  loadProducts();
  loadProtectedPanels();

  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderProducts();
  });

  document.getElementById('clearCartBtn').addEventListener('click', () => {
    state.cart = [];
    renderCart();
  });

  document.getElementById('paidAmountInput').addEventListener('input', updateChangePreview);

  document.querySelectorAll('.quick-cash .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { totalAmount } = getCartTotals();
      const val = btn.dataset.cash === 'exact' ? totalAmount : Number(btn.dataset.cash);
      document.getElementById('paidAmountInput').value = val;
      updateChangePreview();
    });
  });

  document.getElementById('checkoutBtn').addEventListener('click', handleCheckout);

  document.getElementById('authActionBtn').addEventListener('click', () => {
    if (state.user) {
      logout();
      showToast('Anda telah logout.');
    } else {
      openModal('loginModal');
    }
  });

  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.closeModal));
  });

  document.getElementById('fillKasirBtn').addEventListener('click', () => {
    document.getElementById('loginEmail').value = 'kasir1@bakery.local';
    document.getElementById('loginPassword').value = 'kasir123';
  });

  document.getElementById('fillAdminBtn').addEventListener('click', () => {
    document.getElementById('loginEmail').value = 'admin@bakery.local';
    document.getElementById('loginPassword').value = 'admin123';
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      saveSession(res.data.token, res.data.user);
      closeModal('loginModal');
      showToast(`Selamat datang, ${res.data.user.name}!`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('printReceiptBtn').addEventListener('click', () => window.print());
  document.getElementById('refreshHistoryBtn').addEventListener('click', loadTransactions);

  document.querySelectorAll('.ops-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.ops-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.ops-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  document.getElementById('addProductForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/products', {
        method: 'POST',
        body: JSON.stringify({
          category_id: Number(document.getElementById('newProdCategory').value),
          sku: document.getElementById('newProdSku').value,
          name: document.getElementById('newProdName').value,
          price: Number(document.getElementById('newProdPrice').value),
          stock: Number(document.getElementById('newProdStock').value),
          image_url: document.getElementById('newProdImage').value.trim() || null,
        }),
      });
      e.target.reset();
      showToast('Produk roti baru berhasil ditambahkan!');
      await Promise.all([loadProducts(), loadCategories()]);
    } catch (err) {
      showToast(err.message, true);
    }
  });
});

import {
  db,
  STARTER_CATALOG,
  getProductImages,
  allocateNextOrderNumber,
  formatOrderNumber,
  formatMoney,
  calcItemsTotal,
  calcItemSubtotal,
  todayISO,
  escapeHtml
} from "./firebase.js?v=20261201c";
import { getProductIllustration } from "./icons.js?v=20261201c";
import { openReceiptModal } from "./receipt.js?v=20261201c";
import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const BAG_STORAGE_KEY = "vertice_catalog_bag_v1";

// DOM references
const statProductCount = document.getElementById("statProductCount");
const statCategoryCount = document.getElementById("statCategoryCount");
const catSearch = document.getElementById("catSearch");
const catSort = document.getElementById("catSort");
const btnViewGrid = document.getElementById("btnViewGrid");
const btnViewList = document.getElementById("btnViewList");
const catCategoryPills = document.getElementById("catCategoryPills");
const catResultSummary = document.getElementById("catResultSummary");
const catNotice = document.getElementById("catNotice");
const showcaseGrid = document.getElementById("showcaseGrid");

// Header & mobile bag UI
const btnOpenBag = document.getElementById("btnOpenBag");
const bagCountPill = document.getElementById("bagCountPill");
const mobileBagBar = document.getElementById("mobileBagBar");
const mobileBagSummary = document.getElementById("mobileBagSummary");
const mobileBagTotal = document.getElementById("mobileBagTotal");

// Product Detail Modal
const detailModal = document.getElementById("detailModal");
const detailTitle = document.getElementById("detailTitle");
const detailVisual = document.getElementById("detailVisual");
const detailThumbs = document.getElementById("detailThumbs");
const detailTags = document.getElementById("detailTags");
const detailDescription = document.getElementById("detailDescription");
const detailPrice = document.getElementById("detailPrice");
const detailLeadTime = document.getElementById("detailLeadTime");
const detailCustomNote = document.getElementById("detailCustomNote");
const detailQty = document.getElementById("detailQty");
const detailSubtotal = document.getElementById("detailSubtotal");
const btnDetailAddBag = document.getElementById("btnDetailAddBag");
const btnDetailOrderNow = document.getElementById("btnDetailOrderNow");

// Bag Drawer
const bagDrawer = document.getElementById("bagDrawer");
const bagEmptyState = document.getElementById("bagEmptyState");
const bagOrderForm = document.getElementById("bagOrderForm");
const bagItemsList = document.getElementById("bagItemsList");
const bagBreakdown = document.getElementById("bagBreakdown");
const bagTotalDisplay = document.getElementById("bagTotalDisplay");
const bagClient = document.getElementById("bagClient");
const bagContact = document.getElementById("bagContact");
const bagDate = document.getElementById("bagDate");
const bagNotes = document.getElementById("bagNotes");
const catHpWebsite = document.getElementById("catHpWebsite");
const btnSubmitBagOrder = document.getElementById("btnSubmitBagOrder");
const bagSuccessView = document.getElementById("bagSuccessView");
const bagSuccessTitle = document.getElementById("bagSuccessTitle");
const bagSuccessSummary = document.getElementById("bagSuccessSummary");

// State
let allProducts = [];
let activeCategory = "Todos";
let viewMode = "grid";
let activeDetailProduct = null;
let activeDetailImages = [];
let activeDetailPhotoIdx = 0;
const cardPhotoIndices = new Map();
let bagItems = loadSavedBag();
let lastSubmittedOrder = null;

function loadSavedBag() {
  try {
    const raw = sessionStorage.getItem(BAG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((it) => ({
      isCustom: Boolean(it.isCustom),
      catalogId: String(it.catalogId || ""),
      product: String(it.product || ""),
      description: String(it.description || ""),
      price: Math.max(0, Number(it.price) || 0),
      quantity: Math.max(1, Math.min(500, Math.round(Number(it.quantity) || 1)))
    }));
  } catch {
    return [];
  }
}

function saveBag() {
  try {
    sessionStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(bagItems));
  } catch {
    // ignore storage errors
  }
}

function showToast(message, isError = false) {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast${isError ? " error" : ""}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function getFilteredAndSortedProducts() {
  const term = catSearch.value.trim().toLowerCase();
  const sortBy = catSort.value;

  const filtered = allProducts.filter((item) => {
    const matchesCat = activeCategory === "Todos" || item.category === activeCategory;
    const matchesSearch =
      !term ||
      (item.name || "").toLowerCase().includes(term) ||
      (item.description || "").toLowerCase().includes(term) ||
      (item.category || "").toLowerCase().includes(term) ||
      (item.material || "").toLowerCase().includes(term) ||
      (item.badge || "").toLowerCase().includes(term);
    return matchesCat && matchesSearch;
  });

  const sorted = [...filtered];
  if (sortBy === "price-asc") {
    sorted.sort((a, b) => {
      const pa = Number(a.price) > 0 ? Number(a.price) : Number.MAX_SAFE_INTEGER;
      const pb = Number(b.price) > 0 ? Number(b.price) : Number.MAX_SAFE_INTEGER;
      return pa - pb;
    });
  } else if (sortBy === "price-desc") {
    sorted.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
  } else if (sortBy === "name-asc") {
    sorted.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "es"));
  }
  return sorted;
}

function renderCategoryPills() {
  const counts = new Map();
  allProducts.forEach((item) => {
    const cat = item.category || "Otros";
    counts.set(cat, (counts.get(cat) || 0) + 1);
  });
  const categories = ["Todos", ...counts.keys()];
  if (!categories.includes(activeCategory)) activeCategory = "Todos";

  catCategoryPills.innerHTML = categories
    .map((cat) => {
      const count = cat === "Todos" ? allProducts.length : counts.get(cat) || 0;
      const activeClass = cat === activeCategory ? " active" : "";
      return `
        <button type="button" class="pill-btn${activeClass}" data-category="${escapeHtml(cat)}">
          ${escapeHtml(cat)}<span class="cat-pill-count">${count}</span>
        </button>`;
    })
    .join("");
}

function renderShowcase() {
  const items = getFilteredAndSortedProducts();
  showcaseGrid.classList.toggle("view-list", viewMode === "list");

  catResultSummary.textContent =
    items.length === allProducts.length
      ? `${items.length} ${items.length === 1 ? "producto" : "productos"}`
      : `Mostrando ${items.length} de ${allProducts.length}`;

  if (items.length === 0) {
    showcaseGrid.innerHTML = `
      <div class="table-card empty-state" style="grid-column: 1 / -1;">
        <img src="./assets/cat-peek.png?v=20261129b" alt="" style="height:66px;width:auto;margin:0 auto 10px;display:block;" aria-hidden="true" />
        <p style="margin:0 0 12px;font-weight:600;color:var(--ink);">No encontramos productos con ese filtro.</p>
        <button type="button" class="btn btn-outline btn-sm" id="btnResetFilters">Mostrar todo el catálogo</button>
      </div>`;
    document.getElementById("btnResetFilters")?.addEventListener("click", () => {
      activeCategory = "Todos";
      catSearch.value = "";
      catSort.value = "featured";
      renderCategoryPills();
      renderShowcase();
    });
    return;
  }

  showcaseGrid.innerHTML = items
    .map((item) => {
      const imgs = getProductImages(item);
      const currentIdx = imgs.length > 0 ? (cardPhotoIndices.get(item.id) || 0) % imgs.length : 0;
      const priceText = Number(item.price) > 0 ? formatMoney(item.price) : "A cotizar";
      const leadText = Number(item.leadTimeDays) > 0 ? `Entrega ~${item.leadTimeDays} días` : "Entrega a coordinar";
      const mediaHtml = imgs.length > 0
        ? `<img src="${escapeHtml(imgs[currentIdx])}" alt="${escapeHtml(item.name)}" loading="lazy" />`
        : getProductIllustration(item.iconKey, item.category);
      const badgeHtml = item.badge ? `<span class="product-badge">${escapeHtml(item.badge)}</span>` : "";
      const multiControlsHtml = imgs.length > 1
        ? `
          <span class="photo-count-pill js-card-counter">${currentIdx + 1} / ${imgs.length}</span>
          <button type="button" class="card-gallery-btn card-gallery-prev js-card-prev" data-id="${escapeHtml(item.id)}" aria-label="Foto anterior">&#8249;</button>
          <button type="button" class="card-gallery-btn card-gallery-next js-card-next" data-id="${escapeHtml(item.id)}" aria-label="Foto siguiente">&#8250;</button>
          <div class="card-gallery-dots">
            ${imgs.map((_, i) => `<span class="card-gallery-dot${i === currentIdx ? " active" : ""}"></span>`).join("")}
          </div>`
        : "";

      return `
        <article class="showcase-card" data-id="${escapeHtml(item.id)}">
          <div class="showcase-media js-open-detail" data-id="${escapeHtml(item.id)}" role="button" tabindex="0" aria-label="Ver detalle de ${escapeHtml(item.name)}">
            ${badgeHtml}
            ${mediaHtml}
            ${multiControlsHtml}
            <span class="showcase-quick-hint">Ver detalle</span>
          </div>
          <div class="showcase-body">
            <div class="showcase-tags">
              <span class="showcase-chip">${escapeHtml(item.category || "3D")}</span>
              <span class="showcase-chip showcase-chip-muted">${escapeHtml(item.material || "PLA+")}</span>
            </div>
            <h3 class="showcase-title js-open-detail" data-id="${escapeHtml(item.id)}">${escapeHtml(item.name)}</h3>
            <p class="showcase-desc">${escapeHtml(item.description || "Diseño impreso en 3D con personalización a elección.")}</p>
            <div class="showcase-footer">
              <div class="showcase-price">
                <strong class="mono">${escapeHtml(priceText)}</strong>
                <span>${escapeHtml(leadText)}</span>
              </div>
              <div class="showcase-actions">
                <button type="button" class="btn btn-outline btn-sm js-open-detail" data-id="${escapeHtml(item.id)}">Ver</button>
                <button type="button" class="btn btn-accent btn-sm js-quick-add" data-id="${escapeHtml(item.id)}">+ Sumar</button>
              </div>
            </div>
          </div>
        </article>`;
    })
    .join("");

  const stepCardPhoto = (productId, delta, cardEl) => {
    const product = allProducts.find((p) => p.id === productId);
    if (!product) return;
    const imgs = getProductImages(product);
    if (imgs.length <= 1) return;
    const prev = cardPhotoIndices.get(productId) || 0;
    const next = (prev + delta + imgs.length) % imgs.length;
    cardPhotoIndices.set(productId, next);

    const imgEl = cardEl.querySelector(".showcase-media img");
    if (imgEl) imgEl.src = imgs[next];
    const counterEl = cardEl.querySelector(".js-card-counter");
    if (counterEl) counterEl.textContent = `${next + 1} / ${imgs.length}`;
    cardEl.querySelectorAll(".card-gallery-dot").forEach((dot, idx) => {
      dot.classList.toggle("active", idx === next);
    });
  };

  showcaseGrid.querySelectorAll(".js-card-prev").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      stepCardPhoto(btn.dataset.id, -1, btn.closest(".showcase-card"));
    });
  });

  showcaseGrid.querySelectorAll(".js-card-next").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      stepCardPhoto(btn.dataset.id, 1, btn.closest(".showcase-card"));
    });
  });

  showcaseGrid.querySelectorAll(".js-open-detail").forEach((el) => {
    const open = () => {
      const product = allProducts.find((p) => p.id === el.dataset.id);
      if (product) openDetailModal(product, cardPhotoIndices.get(product.id) || 0);
    };
    el.addEventListener("click", open);
    if (el.getAttribute("role") === "button") {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    }
  });

  showcaseGrid.querySelectorAll(".js-quick-add").forEach((btn) => {
    btn.addEventListener("click", () => {
      const product = allProducts.find((p) => p.id === btn.dataset.id);
      if (!product) return;
      addProductToBag(product, 1, "");
      showToast(`"${product.name}" sumado a tu pedido.`);
    });
  });
}

// Product Detail Modal
function updateDetailSubtotal() {
  if (!activeDetailProduct) return;
  let qty = Math.floor(Number(detailQty.value) || 1);
  if (qty < 1) qty = 1;
  if (qty > 500) qty = 500;
  const price = Number(activeDetailProduct.price) || 0;
  detailSubtotal.textContent = price > 0 ? `Subtotal: ${formatMoney(price * qty)}` : "A cotizar";
}

function renderDetailGallery() {
  if (!activeDetailProduct) return;
  const badgeHtml = activeDetailProduct.badge
    ? `<span class="product-badge">${escapeHtml(activeDetailProduct.badge)}</span>`
    : "";

  if (activeDetailImages.length === 0) {
    detailVisual.innerHTML = `${badgeHtml}${getProductIllustration(activeDetailProduct.iconKey, activeDetailProduct.category)}`;
    detailThumbs.classList.add("hidden");
    detailThumbs.innerHTML = "";
    return;
  }

  const safeIdx = ((activeDetailPhotoIdx % activeDetailImages.length) + activeDetailImages.length) % activeDetailImages.length;
  activeDetailPhotoIdx = safeIdx;
  const multiHtml = activeDetailImages.length > 1
    ? `
      <span class="photo-count-pill">${safeIdx + 1} / ${activeDetailImages.length}</span>
      <button type="button" id="detailNavPrev" class="detail-nav-btn detail-nav-prev" aria-label="Foto anterior">&#8249;</button>
      <button type="button" id="detailNavNext" class="detail-nav-btn detail-nav-next" aria-label="Foto siguiente">&#8250;</button>`
    : "";

  detailVisual.innerHTML = `
    ${badgeHtml}
    <img src="${escapeHtml(activeDetailImages[safeIdx])}" alt="${escapeHtml(activeDetailProduct.name)} — foto ${safeIdx + 1}" />
    ${multiHtml}`;

  if (activeDetailImages.length > 1) {
    document.getElementById("detailNavPrev")?.addEventListener("click", () => {
      activeDetailPhotoIdx = (activeDetailPhotoIdx - 1 + activeDetailImages.length) % activeDetailImages.length;
      renderDetailGallery();
    });
    document.getElementById("detailNavNext")?.addEventListener("click", () => {
      activeDetailPhotoIdx = (activeDetailPhotoIdx + 1) % activeDetailImages.length;
      renderDetailGallery();
    });

    detailThumbs.classList.remove("hidden");
    detailThumbs.innerHTML = activeDetailImages
      .map(
        (src, i) => `
        <button type="button" class="detail-thumb-btn${i === safeIdx ? " active" : ""}" data-idx="${i}" aria-label="Ver foto ${i + 1}">
          <img src="${escapeHtml(src)}" alt="Miniatura ${i + 1}" />
        </button>`
      )
      .join("");

    detailThumbs.querySelectorAll(".detail-thumb-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDetailPhotoIdx = Number(btn.dataset.idx);
        renderDetailGallery();
      });
    });
  } else {
    detailThumbs.classList.add("hidden");
    detailThumbs.innerHTML = "";
  }
}

function openDetailModal(product, initialPhotoIdx = 0) {
  activeDetailProduct = product;
  activeDetailImages = getProductImages(product);
  activeDetailPhotoIdx = initialPhotoIdx;
  detailTitle.textContent = product.name;

  renderDetailGallery();

  detailTags.innerHTML = `
    <span class="showcase-chip">${escapeHtml(product.category || "3D")}</span>
    <span class="showcase-chip showcase-chip-muted">${escapeHtml(product.material || "PLA+")}</span>
  `;

  detailDescription.textContent =
    product.description || "Diseño impreso en 3D con terminación cuidada y colores personalizables.";
  detailPrice.textContent = Number(product.price) > 0 ? formatMoney(product.price) : "A cotizar";
  detailLeadTime.textContent =
    Number(product.leadTimeDays) > 0
      ? `Entrega estimada: ~${product.leadTimeDays} días`
      : "Tiempo de entrega a coordinar";

  detailCustomNote.value = "";
  detailQty.value = "1";
  updateDetailSubtotal();

  detailModal.classList.add("open");
}

function closeDetailModal() {
  detailModal.classList.remove("open");
  activeDetailProduct = null;
  activeDetailImages = [];
  activeDetailPhotoIdx = 0;
}

// Bag Management
function addProductToBag(product, quantity = 1, description = "") {
  const catalogId = product.id.startsWith("starter-") ? "" : product.id;
  const cleanNote = String(description || "").trim();
  const safeQty = Math.max(1, Math.min(500, Math.round(Number(quantity) || 1)));

  // Merge if same product & same note
  const existing = bagItems.find(
    (it) =>
      !it.isCustom &&
      it.product === product.name &&
      it.catalogId === catalogId &&
      it.description === cleanNote
  );

  if (existing) {
    existing.quantity = Math.min(500, existing.quantity + safeQty);
  } else {
    bagItems.push({
      isCustom: false,
      catalogId,
      product: product.name,
      description: cleanNote,
      price: Math.max(0, Number(product.price) || 0),
      quantity: safeQty
    });
  }

  saveBag();
  syncBagBadges();
  renderBagDrawer();
}

function addCustomItemToBag(openDrawerNow = true) {
  bagItems.push({
    isCustom: true,
    catalogId: "",
    product: "",
    description: "",
    price: 0,
    quantity: 1
  });
  saveBag();
  syncBagBadges();
  if (openDrawerNow) {
    openBagDrawer();
  } else {
    renderBagDrawer();
  }
}

function syncBagBadges() {
  const totalUnits = bagItems.reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0);
  const totalAmount = calcItemsTotal(bagItems);
  const hasQuote = bagItems.some((it) => (Number(it.price) || 0) <= 0);

  bagCountPill.textContent = String(totalUnits);

  if (bagItems.length > 0) {
    mobileBagBar.classList.add("visible");
    mobileBagSummary.textContent = `Ver mi pedido (${totalUnits} ${totalUnits === 1 ? "u." : "u."})`;
    if (totalAmount <= 0) {
      mobileBagTotal.textContent = "A cotizar";
    } else {
      mobileBagTotal.textContent = hasQuote ? `${formatMoney(totalAmount)} + cotizar` : formatMoney(totalAmount);
    }
  } else {
    mobileBagBar.classList.remove("visible");
  }
}

function updateBagSummary() {
  const totalUnits = bagItems.reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0);
  const total = calcItemsTotal(bagItems);
  const hasQuote = bagItems.some((it) => (Number(it.price) || 0) <= 0);

  bagBreakdown.textContent = `${bagItems.length} ${bagItems.length === 1 ? "producto" : "productos"} · ${totalUnits} u.`;
  if (total <= 0) {
    bagTotalDisplay.textContent = "A cotizar";
  } else {
    bagTotalDisplay.textContent = hasQuote ? `${formatMoney(total)} + a cotizar` : formatMoney(total);
  }
}

function renderBagDrawer() {
  bagSuccessView.classList.add("hidden");

  if (bagItems.length === 0) {
    bagEmptyState.classList.remove("hidden");
    bagOrderForm.classList.add("hidden");
    return;
  }

  bagEmptyState.classList.add("hidden");
  bagOrderForm.classList.remove("hidden");
  bagDate.min = todayISO();

  bagItemsList.innerHTML = bagItems
    .map((item, idx) => {
      const sub = calcItemSubtotal(item);
      const subText = sub > 0 ? formatMoney(sub) : "A cotizar";
      const unitText = Number(item.price) > 0 ? `${formatMoney(item.price)} c/u` : "Pieza a cotizar";

      return `
        <div class="bag-item-card" data-idx="${idx}">
          <div class="bag-item-top">
            <div style="flex:1;">
              ${
                item.isCustom
                  ? `<input type="text" class="input js-bag-name" data-idx="${idx}" maxlength="140" required value="${escapeHtml(item.product)}" placeholder="Nombre de la pieza a medida..." />`
                  : `<div class="bag-item-title">${escapeHtml(item.product)}</div><div class="bag-item-unit">${escapeHtml(unitText)}</div>`
              }
            </div>
            <button type="button" class="btn btn-danger-outline btn-sm js-bag-remove" data-idx="${idx}">Quitar</button>
          </div>

          <input
            type="text"
            class="input js-bag-note"
            data-idx="${idx}"
            maxlength="500"
            value="${escapeHtml(item.description)}"
            placeholder="Colores, nombre grabado o detalle (opcional)"
          />

          <div class="bag-item-controls">
            <div class="qty-stepper">
              <button type="button" class="js-bag-minus" data-idx="${idx}" aria-label="Restar">&minus;</button>
              <input type="number" class="js-bag-qty" data-idx="${idx}" min="1" max="500" step="1" value="${escapeHtml(String(item.quantity))}" required />
              <button type="button" class="js-bag-plus" data-idx="${idx}" aria-label="Sumar">+</button>
            </div>
            <span class="item-subtotal-pill">${escapeHtml(subText)}</span>
          </div>
        </div>`;
    })
    .join("");

  bagItemsList.querySelectorAll(".js-bag-name").forEach((inp) => {
    inp.addEventListener("input", () => {
      bagItems[Number(inp.dataset.idx)].product = inp.value;
      saveBag();
    });
  });

  bagItemsList.querySelectorAll(".js-bag-note").forEach((inp) => {
    inp.addEventListener("input", () => {
      bagItems[Number(inp.dataset.idx)].description = inp.value;
      saveBag();
    });
  });

  bagItemsList.querySelectorAll(".js-bag-qty").forEach((inp) => {
    inp.addEventListener("input", () => {
      const idx = Number(inp.dataset.idx);
      let q = Math.floor(Number(inp.value) || 1);
      if (q < 1) q = 1;
      if (q > 500) q = 500;
      bagItems[idx].quantity = q;
      saveBag();
      const card = inp.closest(".bag-item-card");
      const sub = calcItemSubtotal(bagItems[idx]);
      card.querySelector(".item-subtotal-pill").textContent = sub > 0 ? formatMoney(sub) : "A cotizar";
      updateBagSummary();
      syncBagBadges();
    });
  });

  bagItemsList.querySelectorAll(".js-bag-minus").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      bagItems[idx].quantity = Math.max(1, (Number(bagItems[idx].quantity) || 1) - 1);
      saveBag();
      syncBagBadges();
      renderBagDrawer();
    });
  });

  bagItemsList.querySelectorAll(".js-bag-plus").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      bagItems[idx].quantity = Math.min(500, (Number(bagItems[idx].quantity) || 1) + 1);
      saveBag();
      syncBagBadges();
      renderBagDrawer();
    });
  });

  bagItemsList.querySelectorAll(".js-bag-remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      bagItems.splice(idx, 1);
      saveBag();
      syncBagBadges();
      renderBagDrawer();
    });
  });

  updateBagSummary();
}

function openBagDrawer() {
  renderBagDrawer();
  bagDrawer.classList.add("open");
}

function closeBagDrawer() {
  bagDrawer.classList.remove("open");
}

// Load Catalog from Firestore
async function loadCatalog() {
  showcaseGrid.innerHTML = `<div class="table-card empty-state" style="grid-column:1/-1;">Cargando catálogo de Vértice...</div>`;
  try {
    const q = query(
      collection(db, "catalog"),
      where("active", "==", true),
      orderBy("sortOrder", "asc")
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      allProducts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      catNotice.classList.add("hidden");
    } else {
      allProducts = [...STARTER_CATALOG];
      catNotice.classList.remove("hidden");
      catNotice.innerHTML = `
        <span>Mostrando catálogo base de Vértice. Cuando cargues tus productos en <a href="./admin.html" style="text-decoration:underline;font-weight:700;">Panel Admin</a>, aparecerán aquí automáticamente.</span>`;
    }
  } catch (err) {
    console.warn("No se pudo leer el catálogo remoto, usando vista base:", err);
    allProducts = [...STARTER_CATALOG];
    catNotice.classList.add("hidden");
  }

  const uniqueCats = new Set(allProducts.map((p) => p.category || "Otros"));
  statProductCount.textContent = String(allProducts.length);
  statCategoryCount.textContent = String(uniqueCats.size);

  renderCategoryPills();
  renderShowcase();
}

// Event listeners
catCategoryPills.addEventListener("click", (e) => {
  const btn = e.target.closest(".pill-btn");
  if (!btn) return;
  activeCategory = btn.dataset.category;
  renderCategoryPills();
  renderShowcase();
});

catSearch.addEventListener("input", renderShowcase);
catSort.addEventListener("change", renderShowcase);

btnViewGrid.addEventListener("click", () => {
  viewMode = "grid";
  btnViewGrid.classList.add("active");
  btnViewList.classList.remove("active");
  renderShowcase();
});

btnViewList.addEventListener("click", () => {
  viewMode = "list";
  btnViewList.classList.add("active");
  btnViewGrid.classList.remove("active");
  renderShowcase();
});

// Detail Modal events
document.getElementById("closeDetailModal").addEventListener("click", closeDetailModal);
detailModal.addEventListener("click", (e) => {
  if (e.target === detailModal) closeDetailModal();
});

document.getElementById("detailQtyMinus").addEventListener("click", () => {
  detailQty.value = String(Math.max(1, (Number(detailQty.value) || 1) - 1));
  updateDetailSubtotal();
});

document.getElementById("detailQtyPlus").addEventListener("click", () => {
  detailQty.value = String(Math.min(500, (Number(detailQty.value) || 1) + 1));
  updateDetailSubtotal();
});

detailQty.addEventListener("input", updateDetailSubtotal);

btnDetailAddBag.addEventListener("click", () => {
  if (!activeDetailProduct) return;
  const qty = Math.max(1, Math.min(500, Math.round(Number(detailQty.value) || 1)));
  addProductToBag(activeDetailProduct, qty, detailCustomNote.value);
  const name = activeDetailProduct.name;
  closeDetailModal();
  showToast(`"${name}" (${qty} u.) sumado a tu pedido.`);
});

btnDetailOrderNow.addEventListener("click", () => {
  if (!activeDetailProduct) return;
  const qty = Math.max(1, Math.min(500, Math.round(Number(detailQty.value) || 1)));
  addProductToBag(activeDetailProduct, qty, detailCustomNote.value);
  closeDetailModal();
  openBagDrawer();
});

// Custom item buttons
document.getElementById("btnAddCustomTop")?.addEventListener("click", () => addCustomItemToBag(true));
document.getElementById("btnHeroCustom")?.addEventListener("click", () => addCustomItemToBag(true));
document.getElementById("btnBannerCustom")?.addEventListener("click", () => addCustomItemToBag(true));
document.getElementById("btnEmptyAddCustom")?.addEventListener("click", () => addCustomItemToBag(false));
document.getElementById("btnBagAddCustom")?.addEventListener("click", () => addCustomItemToBag(false));

// Drawer open/close
btnOpenBag.addEventListener("click", openBagDrawer);
mobileBagBar.addEventListener("click", openBagDrawer);
document.getElementById("closeBagDrawer").addEventListener("click", closeBagDrawer);
bagDrawer.addEventListener("click", (e) => {
  if (e.target === bagDrawer) closeBagDrawer();
});

document.getElementById("btnClearBag").addEventListener("click", () => {
  bagItems = [];
  saveBag();
  syncBagBadges();
  renderBagDrawer();
});

document.getElementById("btnContinueBrowsing").addEventListener("click", closeBagDrawer);
document.getElementById("btnPrintCatReceipt").addEventListener("click", () => {
  if (lastSubmittedOrder) openReceiptModal(lastSubmittedOrder);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (detailModal.classList.contains("open")) closeDetailModal();
    if (bagDrawer.classList.contains("open")) closeBagDrawer();
  } else if (detailModal.classList.contains("open") && activeDetailImages.length > 1) {
    if (e.key === "ArrowLeft") {
      activeDetailPhotoIdx = (activeDetailPhotoIdx - 1 + activeDetailImages.length) % activeDetailImages.length;
      renderDetailGallery();
    } else if (e.key === "ArrowRight") {
      activeDetailPhotoIdx = (activeDetailPhotoIdx + 1) % activeDetailImages.length;
      renderDetailGallery();
    }
  }
});

// Submit Order to Firestore
bagOrderForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (catHpWebsite.value.trim() !== "") return;

  const client = bagClient.value.trim();
  const contact = bagContact.value.trim();
  const date = bagDate.value.trim();
  const notes = bagNotes.value.trim();

  const items = bagItems
    .map((it) => ({
      product: String(it.product || "").trim().slice(0, 140),
      description: String(it.description || "").trim().slice(0, 500),
      price: Math.max(0, Number(it.price) || 0),
      quantity: Math.max(1, Math.min(500, Math.round(Number(it.quantity) || 1))),
      catalogId: String(it.catalogId || "").trim().slice(0, 120)
    }))
    .filter((it) => it.product.length > 0);

  if (items.length === 0 || !client || !contact) {
    showToast("Completá los productos, tu nombre y tu WhatsApp o Instagram.", true);
    return;
  }

  const total = calcItemsTotal(items);

  btnSubmitBagOrder.disabled = true;
  btnSubmitBagOrder.textContent = "Enviando...";

  try {
    const orderNumber = await allocateNextOrderNumber();
    const orderRecord = {
      orderNumber,
      date,
      client,
      contact,
      status: "Pending",
      notes,
      items,
      total,
      source: "web"
    };

    await addDoc(collection(db, "orders"), {
      ...orderRecord,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    lastSubmittedOrder = orderRecord;
    bagItems = [];
    saveBag();
    syncBagBadges();
    bagOrderForm.reset();

    const summaryList = items.map((i) => `${i.quantity}× ${i.product}`).join(", ");
    const totalMsg = total > 0 ? ` · Total estimado: ${formatMoney(total)}` : " · A cotizar";
    bagSuccessTitle.textContent = `¡Pedido ${formatOrderNumber(orderNumber)} enviado al taller!`;
    bagSuccessSummary.textContent = `${client}, registramos tu pedido (${summaryList})${totalMsg}. Te escribimos a ${contact} para confirmar los detalles.`;

    bagOrderForm.classList.add("hidden");
    bagEmptyState.classList.add("hidden");
    bagSuccessView.classList.remove("hidden");
    showToast(`¡Pedido ${formatOrderNumber(orderNumber)} enviado!`);
  } catch (err) {
    console.error("Error al enviar pedido desde el catálogo:", err);
    showToast("No se pudo enviar el pedido. Revisá tu conexión e intentá de nuevo.", true);
  } finally {
    btnSubmitBagOrder.disabled = false;
    btnSubmitBagOrder.textContent = "Enviar pedido al taller";
  }
});

// Init
syncBagBadges();
loadCatalog();

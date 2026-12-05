import {
  formatOrderNumber,
  formatMoney,
  formatMoneyOrDash,
  formatQuantity,
  calcItemSubtotal,
  calcOrderTotal,
  calcOrderUnits,
  parseISODateLocal,
  escapeHtml
} from "./firebase.js?v=20261205";

let modalReady = false;
let currentOrder = null;
let receiptFormat = "a4"; // "a4" | "ticket"
let pdfLibsPromise = null;

function formatFullDateArg(dateStr) {
  const d = parseISODateLocal(dateStr);
  if (!d) return "A coordinar";
  return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`No se pudo cargar ${src}`)), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    document.head.appendChild(script);
  });
}

function ensurePdfLibraries() {
  if (window.html2canvas && window.jspdf?.jsPDF) {
    return Promise.resolve();
  }
  if (!pdfLibsPromise) {
    pdfLibsPromise = Promise.all([
      loadScriptOnce("https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"),
      loadScriptOnce("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js")
    ]).catch((err) => {
      pdfLibsPromise = null;
      throw err;
    });
  }
  return pdfLibsPromise;
}

function updateDynamicPrintPageStyle() {
  let styleEl = document.getElementById("dynamicReceiptPageRule");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "dynamicReceiptPageRule";
    document.head.appendChild(styleEl);
  }
  if (receiptFormat === "ticket") {
    styleEl.textContent = `@media print { @page { size: 80mm auto; margin: 3mm; } }`;
  } else {
    styleEl.textContent = `@media print { @page { size: A4 portrait; margin: 10mm; } }`;
  }
}

function ensureReceiptDom() {
  if (modalReady) return;

  const printArea = document.createElement("div");
  printArea.id = "printReceiptArea";
  printArea.className = "print-only-area";
  document.body.appendChild(printArea);

  const modal = document.createElement("div");
  modal.id = "receiptModal";
  modal.className = "modal-backdrop";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "receiptModalTitle");
  modal.innerHTML = `
    <div class="modal-panel modal-panel-wide">
      <div class="modal-head">
        <h2 id="receiptModalTitle">Boleta de Pedido</h2>
        <button id="closeReceiptModal" class="modal-close" type="button" aria-label="Cerrar">&times;</button>
      </div>
      <div class="modal-body">
        <div class="receipt-toolbar">
          <div class="pill-group">
            <button type="button" id="btnModeA4" class="pill-btn active">Boleta A4</button>
            <button type="button" id="btnModeTicket" class="pill-btn">Ticket 80mm</button>
          </div>
          <div class="toolbar-group">
            <button type="button" id="btnDownloadReceiptPdf" class="btn btn-accent btn-sm">Descargar PDF</button>
            <button type="button" id="btnPrintReceiptNow" class="btn btn-outline btn-sm">Imprimir</button>
          </div>
        </div>
        <div id="receiptPreviewWrapper" class="receipt-preview-wrap"></div>
      </div>
    </div>`;
  document.body.appendChild(modal);

  document.getElementById("closeReceiptModal").addEventListener("click", closeReceiptModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeReceiptModal();
  });

  document.getElementById("btnModeA4").addEventListener("click", () => {
    receiptFormat = "a4";
    document.getElementById("btnModeA4").classList.add("active");
    document.getElementById("btnModeTicket").classList.remove("active");
    renderReceiptContents();
  });

  document.getElementById("btnModeTicket").addEventListener("click", () => {
    receiptFormat = "ticket";
    document.getElementById("btnModeTicket").classList.add("active");
    document.getElementById("btnModeA4").classList.remove("active");
    renderReceiptContents();
  });

  document.getElementById("btnDownloadReceiptPdf").addEventListener("click", downloadReceiptPdf);

  document.getElementById("btnPrintReceiptNow").addEventListener("click", () => {
    if (!currentOrder) return;
    renderReceiptContents();
    updateDynamicPrintPageStyle();
    window.print();
  });

  modalReady = true;
}

function closeReceiptModal() {
  document.getElementById("receiptModal")?.classList.remove("open");
}

function getNormalizedItems(order) {
  return Array.isArray(order.items) && order.items.length > 0
    ? order.items
    : [{
        product: order.product || "Sin producto",
        description: order.description || "",
        price: Number(order.price) || 0,
        quantity: Number(order.quantity) || 1
      }];
}

function buildA4ReceiptHtml(order) {
  const numStr = formatOrderNumber(order.orderNumber);
  const issuedDate = new Date().toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
  const deliveryDate = formatFullDateArg(order.date);
  const total = calcOrderTotal(order);
  const totalUnits = calcOrderUnits(order);
  const items = getNormalizedItems(order);
  const isPaid = Boolean(order.paid);

  const paymentBadgeHtml = isPaid
    ? `<span class="rcp-pay-badge paid">✓ ABONADO</span>`
    : `<span class="rcp-pay-badge pending">PAGO PENDIENTE</span>`;

  const rowsHtml = items
    .map((it) => {
      const qty = Number(it.quantity) || 0;
      const price = Number(it.price) || 0;
      const sub = calcItemSubtotal(it);
      const descHtml = it.description
        ? `<div class="rcp-item-desc">${escapeHtml(it.description)}</div>`
        : "";
      return `
        <tr>
          <td>
            <div class="rcp-item-name">${escapeHtml(it.product || "Sin producto")}</div>
            ${descHtml}
          </td>
          <td class="mono rcp-num">${escapeHtml(qty > 0 ? formatQuantity(qty) : "—")}</td>
          <td class="mono rcp-num">${escapeHtml(price > 0 ? formatMoney(price) : "A cotizar")}</td>
          <td class="mono rcp-num"><strong>${escapeHtml(sub > 0 ? formatMoney(sub) : "—")}</strong></td>
        </tr>`;
    })
    .join("");

  const notesHtml = order.notes
    ? `<div class="rcp-notes"><strong>Notas del pedido:</strong> ${escapeHtml(order.notes)}</div>`
    : "";

  const contactHtml = order.contact
    ? `<div class="rcp-meta-line"><span>Contacto:</span> <strong>${escapeHtml(order.contact)}</strong></div>`
    : "";

  return `
    <article class="receipt-sheet receipt-a4">
      <div class="rcp-accent-bar"></div>
      <div class="rcp-inner">
        <header class="rcp-head">
          <div class="rcp-brand-col">
            <img src="./assets/logo.png?v=20261129" alt="Vértice" class="rcp-logo" />
            <div class="rcp-tagline">Estudio de Impresión 3D · Diseños Personalizados</div>
            <div class="rcp-social-line">IG @verticee3d_ · WhatsApp 11 6203-8961</div>
          </div>
          <div class="rcp-doc-box">
            <span class="rcp-doc-label">COMPROBANTE DE PEDIDO</span>
            <strong class="mono rcp-doc-num">${escapeHtml(numStr)}</strong>
            <div style="margin-top:6px;">${paymentBadgeHtml}</div>
          </div>
        </header>

        <section class="rcp-meta-card">
          <div>
            <div class="rcp-meta-line"><span>Cliente:</span> <strong>${escapeHtml(order.client || "Consumidor Final")}</strong></div>
            ${contactHtml}
          </div>
          <div class="rcp-meta-right">
            <div class="rcp-meta-line"><span>Emisión:</span> <strong class="mono">${escapeHtml(issuedDate)}</strong></div>
            <div class="rcp-meta-line"><span>Entrega:</span> <strong class="mono">${escapeHtml(deliveryDate)}</strong></div>
            <div class="rcp-meta-line"><span>Estado:</span> <strong>${escapeHtml(order.status || "Pending")}</strong></div>
          </div>
        </section>

        <table class="rcp-table">
          <thead>
            <tr>
              <th>Producto / Detalle</th>
              <th class="rcp-num">Cant.</th>
              <th class="rcp-num">P. Unit.</th>
              <th class="rcp-num">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        ${notesHtml}

        <footer class="rcp-total-bar">
          <div>
            <div class="rcp-units-info">${items.length} ${items.length === 1 ? "ítem" : "ítems"} · ${escapeHtml(formatQuantity(totalUnits))} ${totalUnits === 1 ? "unidad" : "unidades"}</div>
            <div class="rcp-pay-footnote">${isPaid ? "Estado de pago: Abonado" : "Estado de pago: Pendiente"}</div>
          </div>
          <div class="rcp-grand-total">
            <span>TOTAL</span>
            <strong class="mono">${escapeHtml(total > 0 ? formatMoneyOrDash(total) : "A cotizar")}</strong>
          </div>
        </footer>

        <div class="rcp-footer-brand">
          <div class="rcp-thanks">¡Gracias por elegir Vértice!</div>
          <p class="rcp-legal">
            Comprobante interno de pedido (documento no válido como factura fiscal).
          </p>
        </div>
      </div>
    </article>`;
}

function buildTicketReceiptHtml(order) {
  const numStr = formatOrderNumber(order.orderNumber);
  const issuedDate = new Date().toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
  const deliveryDate = formatFullDateArg(order.date);
  const total = calcOrderTotal(order);
  const totalUnits = calcOrderUnits(order);
  const items = getNormalizedItems(order);
  const isPaid = Boolean(order.paid);

  const paymentBadgeHtml = isPaid
    ? `<span class="rcp-pay-badge paid">✓ ABONADO</span>`
    : `<span class="rcp-pay-badge pending">PAGO PENDIENTE</span>`;

  const itemsHtml = items
    .map((it) => {
      const qty = Number(it.quantity) || 0;
      const price = Number(it.price) || 0;
      const sub = calcItemSubtotal(it);
      const qtyUnitStr = `${qty > 0 ? formatQuantity(qty) : "1"} × ${price > 0 ? formatMoney(price) : "A cotizar"}`;
      const descHtml = it.description
        ? `<div class="tkt-item-desc">${escapeHtml(it.description)}</div>`
        : "";
      return `
        <div class="tkt-item">
          <div class="tkt-item-name">${escapeHtml(it.product || "Sin producto")}</div>
          ${descHtml}
          <div class="tkt-item-nums">
            <span class="mono">${escapeHtml(qtyUnitStr)}</span>
            <strong class="mono">${escapeHtml(sub > 0 ? formatMoney(sub) : "—")}</strong>
          </div>
        </div>`;
    })
    .join("");

  const contactRow = order.contact
    ? `<div class="tkt-meta-row"><span>Contacto</span><strong>${escapeHtml(order.contact)}</strong></div>`
    : "";

  const notesHtml = order.notes
    ? `<div class="rcp-notes" style="margin-top:10px;font-size:0.78rem;"><strong>Notas:</strong> ${escapeHtml(order.notes)}</div>`
    : "";

  return `
    <article class="receipt-sheet receipt-ticket">
      <div class="rcp-accent-bar"></div>
      <div class="tkt-inner">
        <header class="tkt-head">
          <img src="./assets/logo.png?v=20261129" alt="Vértice" class="tkt-logo" />
          <div class="tkt-sub">Impresión 3D · Diseños Personalizados</div>
          <div class="tkt-social">@verticee3d_ · WA 11 6203-8961</div>
        </header>

        <div class="tkt-divider"></div>

        <div class="tkt-order-strip">
          <div>
            <span class="rcp-doc-label">PEDIDO</span>
            <strong class="mono rcp-doc-num">${escapeHtml(numStr)}</strong>
          </div>
          ${paymentBadgeHtml}
        </div>

        <div class="tkt-meta">
          <div class="tkt-meta-row"><span>Cliente</span><strong>${escapeHtml(order.client || "Consumidor Final")}</strong></div>
          ${contactRow}
          <div class="tkt-meta-row"><span>Emisión</span><strong class="mono">${escapeHtml(issuedDate)}</strong></div>
          <div class="tkt-meta-row"><span>Entrega</span><strong class="mono">${escapeHtml(deliveryDate)}</strong></div>
          <div class="tkt-meta-row"><span>Estado</span><strong>${escapeHtml(order.status || "Pending")}</strong></div>
        </div>

        <div class="tkt-divider"></div>

        <div class="tkt-section-label">DETALLE DE PRODUCTOS</div>
        <div class="tkt-items">
          ${itemsHtml}
        </div>

        ${notesHtml}

        <div class="tkt-total-box">
          <div class="tkt-total-meta">
            <span>${items.length} ${items.length === 1 ? "ítem" : "ítems"} · ${escapeHtml(formatQuantity(totalUnits))} u.</span>
            <span>${isPaid ? "✓ ABONADO" : "Pendiente"}</span>
          </div>
          <div class="tkt-total-row">
            <span>TOTAL</span>
            <strong class="mono">${escapeHtml(total > 0 ? formatMoneyOrDash(total) : "A cotizar")}</strong>
          </div>
        </div>

        <div class="tkt-divider"></div>

        <footer class="tkt-footer">
          <div class="tkt-thanks">¡Gracias por tu compra!</div>
          <p class="rcp-legal" style="margin-top:4px;">
            Vértice · Comprobante interno (no fiscal)
          </p>
        </footer>
      </div>
    </article>`;
}

function buildReceiptHtml(order) {
  return receiptFormat === "ticket" ? buildTicketReceiptHtml(order) : buildA4ReceiptHtml(order);
}

function renderReceiptContents() {
  if (!currentOrder) return;
  const html = buildReceiptHtml(currentOrder);
  const preview = document.getElementById("receiptPreviewWrapper");
  const printArea = document.getElementById("printReceiptArea");
  if (preview) preview.innerHTML = html;
  if (printArea) printArea.innerHTML = html;
  updateDynamicPrintPageStyle();
}

async function waitForImages(container) {
  const imgs = Array.from(container.querySelectorAll("img"));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise((res) => {
        img.addEventListener("load", res, { once: true });
        img.addEventListener("error", res, { once: true });
      });
    })
  );
}

async function downloadReceiptPdf() {
  if (!currentOrder) return;
  const btn = document.getElementById("btnDownloadReceiptPdf");
  const originalLabel = btn ? btn.textContent : "Descargar PDF";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Generando PDF...";
  }

  try {
    renderReceiptContents();
    await ensurePdfLibraries();
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }

    const preview = document.getElementById("receiptPreviewWrapper");
    const sheetEl = preview?.querySelector(".receipt-sheet");
    if (!sheetEl) throw new Error("Vista previa no encontrada");
    await waitForImages(sheetEl);

    const canvas = await window.html2canvas(sheetEl, {
      scale: 3,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false
    });

    const imgData = canvas.toDataURL("image/png");
    const { jsPDF } = window.jspdf;
    const orderNumClean = String(Math.floor(Number(currentOrder.orderNumber) || 0)).padStart(3, "0");

    if (receiptFormat === "ticket") {
      // True 80mm ticket PDF matching exact preview proportions (no empty A4 page!)
      const pageW = 80; // mm
      const marginX = 3; // mm
      const marginY = 4; // mm
      const renderW = pageW - marginX * 2;
      const renderH = (canvas.height * renderW) / canvas.width;
      const pageH = Math.max(90, renderH + marginY * 2);

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: [pageW, pageH],
        compress: true
      });
      pdf.addImage(imgData, "PNG", marginX, marginY, renderW, renderH, undefined, "FAST");
      pdf.save(`vertice-ticket-${orderNumClean}.pdf`);
    } else {
      // Crisp A4 PDF
      const pageW = 210; // mm
      const pageH = 297; // mm
      const marginX = 14; // mm
      const marginY = 14; // mm
      const usableW = pageW - marginX * 2;
      const usableH = pageH - marginY * 2;

      let renderW = usableW;
      let renderH = (canvas.height * renderW) / canvas.width;

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
        compress: true
      });

      if (renderH <= usableH) {
        pdf.addImage(imgData, "PNG", marginX, marginY, renderW, renderH, undefined, "FAST");
      } else {
        // Fit cleanly or paginate if unusually long
        const scaleFit = usableH / renderH;
        if (scaleFit >= 0.72) {
          renderW = renderW * scaleFit;
          renderH = usableH;
          const offsetX = (pageW - renderW) / 2;
          pdf.addImage(imgData, "PNG", offsetX, marginY, renderW, renderH, undefined, "FAST");
        } else {
          // Multi-page A4 slice
          let remainingH = renderH;
          let yOffset = marginY;
          let pageIdx = 0;
          while (remainingH > 0) {
            if (pageIdx > 0) pdf.addPage();
            pdf.addImage(imgData, "PNG", marginX, yOffset, renderW, renderH, undefined, "FAST");
            remainingH -= usableH;
            yOffset -= usableH;
            pageIdx++;
          }
        }
      }
      pdf.save(`vertice-boleta-${orderNumClean}-A4.pdf`);
    }
  } catch (err) {
    console.error("Error generando PDF, usando diálogo de impresión:", err);
    updateDynamicPrintPageStyle();
    window.print();
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  }
}

export function openReceiptModal(order) {
  ensureReceiptDom();
  currentOrder = order;
  document.getElementById("receiptModalTitle").textContent = `Boleta ${formatOrderNumber(order.orderNumber)}`;
  renderReceiptContents();
  document.getElementById("receiptModal").classList.add("open");
}

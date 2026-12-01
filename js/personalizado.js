import {
  db,
  allocateNextOrderNumber,
  formatOrderNumber,
  todayISO,
  escapeHtml
} from "./firebase.js?v=20261201b";
import { openReceiptModal } from "./receipt.js?v=20261201b";
import {
  collection,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const customFormWrap = document.getElementById("customFormWrap");
const customSuccessWrap = document.getElementById("customSuccessWrap");
const customOrderForm = document.getElementById("customOrderForm");
const customPiecesList = document.getElementById("customPiecesList");
const customSummaryCount = document.getElementById("customSummaryCount");
const customClient = document.getElementById("customClient");
const customContact = document.getElementById("customContact");
const customDate = document.getElementById("customDate");
const customNotes = document.getElementById("customNotes");
const customHpWebsite = document.getElementById("customHpWebsite");
const btnSubmitCustomOrder = document.getElementById("btnSubmitCustomOrder");
const customSuccessTitle = document.getElementById("customSuccessTitle");
const customSuccessSummary = document.getElementById("customSuccessSummary");

let pieces = [makeEmptyPiece()];
let lastSubmittedOrder = null;

customDate.min = todayISO();

function makeEmptyPiece() {
  return {
    product: "",
    material: "PLA+",
    details: "",
    quantity: 1
  };
}

function showToast(message, isError = false) {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast${isError ? " error" : ""}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function updateSummary() {
  const totalUnits = pieces.reduce((acc, p) => acc + Math.max(1, Number(p.quantity) || 1), 0);
  customSummaryCount.textContent = `${pieces.length} ${pieces.length === 1 ? "pieza" : "piezas"} · ${totalUnits} u.`;
}

function renderPieces() {
  customPiecesList.innerHTML = pieces
    .map(
      (piece, idx) => `
      <div class="item-editor-card" data-idx="${idx}">
        <div class="item-editor-top">
          <strong style="font-size:0.86rem;color:var(--accent);">Pieza #${idx + 1}</strong>
          ${pieces.length > 1 ? `<button type="button" class="btn btn-danger-outline btn-sm js-piece-remove" data-idx="${idx}">Quitar</button>` : ""}
        </div>

        <div class="form-row-2">
          <div class="field">
            <label>¿Qué querés imprimir?</label>
            <input
              type="text"
              class="input js-piece-name"
              data-idx="${idx}"
              maxlength="140"
              required
              value="${escapeHtml(piece.product)}"
              placeholder="Ej: Mate personalizado / Llaveros / Soporte"
            />
          </div>

          <div class="field">
            <label>Material preferido</label>
            <select class="select js-piece-material" data-idx="${idx}">
              <option value="PLA+" ${piece.material === "PLA+" ? "selected" : ""}>PLA+ (estándar y colores vivos)</option>
              <option value="PETG" ${piece.material === "PETG" ? "selected" : ""}>PETG (más resistente / técnico)</option>
              <option value="A recomendar" ${piece.material === "A recomendar" ? "selected" : ""}>No sé / A recomendar</option>
            </select>
          </div>
        </div>

        <div class="field">
          <label>Colores, medidas, texto o referencia</label>
          <textarea
            class="textarea js-piece-details"
            data-idx="${idx}"
            maxlength="440"
            placeholder="Contanos colores, tamaño aproximado, nombre/escudo o si tenés archivo STL..."
          >${escapeHtml(piece.details)}</textarea>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div class="qty-stepper">
            <button type="button" class="js-piece-minus" data-idx="${idx}" aria-label="Restar">&minus;</button>
            <input type="number" class="js-piece-qty" data-idx="${idx}" min="1" max="500" step="1" value="${escapeHtml(String(piece.quantity))}" required />
            <button type="button" class="js-piece-plus" data-idx="${idx}" aria-label="Sumar">+</button>
          </div>
          <span class="item-subtotal-pill">A cotizar</span>
        </div>
      </div>`
    )
    .join("");

  customPiecesList.querySelectorAll(".js-piece-name").forEach((inp) => {
    inp.addEventListener("input", () => {
      pieces[Number(inp.dataset.idx)].product = inp.value;
    });
  });

  customPiecesList.querySelectorAll(".js-piece-material").forEach((sel) => {
    sel.addEventListener("change", () => {
      pieces[Number(sel.dataset.idx)].material = sel.value;
    });
  });

  customPiecesList.querySelectorAll(".js-piece-details").forEach((ta) => {
    ta.addEventListener("input", () => {
      pieces[Number(ta.dataset.idx)].details = ta.value;
    });
  });

  customPiecesList.querySelectorAll(".js-piece-qty").forEach((inp) => {
    inp.addEventListener("input", () => {
      const idx = Number(inp.dataset.idx);
      let q = Math.floor(Number(inp.value) || 1);
      if (q < 1) q = 1;
      if (q > 500) q = 500;
      pieces[idx].quantity = q;
      updateSummary();
    });
  });

  customPiecesList.querySelectorAll(".js-piece-minus").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      pieces[idx].quantity = Math.max(1, (Number(pieces[idx].quantity) || 1) - 1);
      renderPieces();
    });
  });

  customPiecesList.querySelectorAll(".js-piece-plus").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      pieces[idx].quantity = Math.min(500, (Number(pieces[idx].quantity) || 1) + 1);
      renderPieces();
    });
  });

  customPiecesList.querySelectorAll(".js-piece-remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      pieces.splice(idx, 1);
      renderPieces();
    });
  });

  updateSummary();
}

document.getElementById("btnAddCustomPiece").addEventListener("click", () => {
  pieces.push(makeEmptyPiece());
  renderPieces();
});

document.getElementById("btnNewCustomOrder").addEventListener("click", () => {
  pieces = [makeEmptyPiece()];
  customOrderForm.reset();
  customDate.min = todayISO();
  renderPieces();
  customSuccessWrap.classList.add("hidden");
  customFormWrap.classList.remove("hidden");
});

document.getElementById("btnPrintCustomReceipt").addEventListener("click", () => {
  if (lastSubmittedOrder) openReceiptModal(lastSubmittedOrder);
});

customOrderForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (customHpWebsite.value.trim() !== "") return;

  const client = customClient.value.trim();
  const contact = customContact.value.trim();
  const date = customDate.value.trim();
  const notes = customNotes.value.trim();

  const items = pieces
    .map((p) => {
      const matPrefix = p.material ? `[Material: ${p.material}] ` : "";
      const combinedDesc = `${matPrefix}${String(p.details || "").trim()}`.trim().slice(0, 500);
      return {
        product: String(p.product || "").trim().slice(0, 140),
        description: combinedDesc,
        price: 0,
        quantity: Math.max(1, Math.min(500, Math.round(Number(p.quantity) || 1))),
        catalogId: ""
      };
    })
    .filter((it) => it.product.length > 0);

  if (items.length === 0 || !client || !contact) {
    showToast("Completá qué pieza querés imprimir, tu nombre y un contacto.", true);
    return;
  }

  btnSubmitCustomOrder.disabled = true;
  btnSubmitCustomOrder.textContent = "Enviando...";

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
      total: 0,
      source: "web"
    };

    await addDoc(collection(db, "orders"), {
      ...orderRecord,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    lastSubmittedOrder = orderRecord;
    const summaryList = items.map((i) => `${i.quantity}× ${i.product}`).join(", ");
    customSuccessTitle.textContent = `¡Pedido ${formatOrderNumber(orderNumber)} recibido!`;
    customSuccessSummary.textContent = `${client}, registramos tu pedido personalizado (${summaryList}). Te escribimos a ${contact} con la cotización y detalles para avanzar.`;

    customFormWrap.classList.add("hidden");
    customSuccessWrap.classList.remove("hidden");
    showToast(`¡Pedido ${formatOrderNumber(orderNumber)} enviado al taller!`);
  } catch (err) {
    console.error("Error al enviar pedido personalizado:", err);
    showToast("No se pudo enviar tu solicitud. Revisá tu conexión e intentá de nuevo.", true);
  } finally {
    btnSubmitCustomOrder.disabled = false;
    btnSubmitCustomOrder.textContent = "Enviar pedido personalizado";
  }
});

renderPieces();


/* =================================
   NOORAA UNIVERSAL POPUP SYSTEM
================================= */

function showNooraaPopup({
  title = "NOORAA",
  message = "",
  icon = "✦",
  html = "",
  buttons = []
} = {}) {
  const popup = document.getElementById("nooraaPopup");
  if (!popup) return;
   
if (popup.parentElement !== document.body) {
  document.body.appendChild(popup);
}
  document.getElementById("nooraaPopupTitle").textContent = title;
  document.getElementById("nooraaPopupIcon").textContent = icon;

  const content = document.getElementById("nooraaPopupContent");

  if (html) {
    content.innerHTML = html;
  } else {
    content.textContent = message;
  }

  const actions = document.getElementById("nooraaPopupActions");
  actions.innerHTML = "";

  buttons.forEach(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.text;
    button.className = "primary-btn";

    button.addEventListener("click", () => {
      if (typeof item.onClick === "function") item.onClick();
    });

    actions.appendChild(button);
  });

  popup.classList.add("show");
  popup.setAttribute("aria-hidden", "false");
}


function closeNooraaPopup() {
  const popup = document.getElementById("nooraaPopup");
  if (!popup) return;

  popup.classList.remove("show");
  popup.setAttribute("aria-hidden", "true");

  const content = document.getElementById("nooraaPopupContent");
  const actions = document.getElementById("nooraaPopupActions");

  if (content) content.innerHTML = "";
  if (actions) actions.innerHTML = "";
}

document.addEventListener("DOMContentLoaded", () => {
  const closeButton = document.getElementById("nooraaPopupClose");

  if (closeButton) {
    closeButton.addEventListener("click", closeNooraaPopup);
  }
});

const API_BASE = "";

let products = [];
let categories = [];
let cart = JSON.parse(localStorage.getItem("nooraa-cart") || "[]");
let token = localStorage.getItem("nooraa-token");
let currentUser = null;
let authMode = "login";
let lang = "en";
let dashboardTab = "profile";
let wishlistIds = new Set();
let galleryIndexes = new Map();

/* PRODUCT DETAIL STATE */
let detailProductId = null;
let detailImageIndex = 0;
let detailQuantity = 1;
let detailSelectedSize = "";
let detailSelectedColor = "";
let detailTouchStartX = 0;
let detailTouchStartY = 0;

/* BASIC HELPERS */

const $ = id => document.getElementById(id);

const money = n =>
  "৳" + Number(n || 0).toLocaleString("en-BD", {
    maximumFractionDigits: 0
  });

const imgFallback =
  "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=700";

function t(en, bn) {
  return lang === "bn" ? (bn || en || "") : (en || bn || "");
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

/* =====================================================
   PRODUCT GALLERY + PRODUCT DETAILS PANEL
===================================================== */

/* GALLERY AND DETAIL PANEL CSS */

(function addGalleryStyles() {
  if ($("nooraa-gallery-style")) return;

  const style = document.createElement("style");
  style.id = "nooraa-gallery-style";

  style.textContent = `
    .product-image [data-gallery-image] {
      cursor: zoom-in;
      transition: opacity .22s ease, transform .28s ease;
      -webkit-tap-highlight-color: transparent;
    }

    .product-image [data-gallery-image].gallery-changing {
      opacity: .25;
      transform: scale(.975);
    }

    .nooraa-lightbox {
      position: fixed;
      inset: 0;
      z-index: 99999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: rgba(12, 11, 10, .82);
      opacity: 0;
      visibility: hidden;
      transition: opacity .25s ease, visibility .25s ease;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }

    .nooraa-lightbox.open {
      opacity: 1;
      visibility: visible;
    }

    .nooraa-detail-panel {
      position: relative;
      width: 100%;
      max-width: 1050px;
      max-height: 92vh;
      overflow-y: auto;
      background: #fff;
      color: #25231f;
      border-radius: 12px;
      display: grid;
      grid-template-columns: 1.05fr .95fr;
      box-shadow: 0 20px 70px rgba(0,0,0,.3);
      animation: nooraaPanelIn .25s ease;
    }

    @keyframes nooraaPanelIn {
      from { opacity: 0; transform: translateY(15px) scale(.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .nooraa-detail-gallery {
      position: relative;
      padding: 22px;
      background: #f7f5f0;
      min-width: 0;
    }

    .nooraa-detail-main-image {
      width: 100%;
      height: 490px;
      object-fit: contain;
      display: block;
      user-select: none;
      -webkit-user-drag: none;
      border-radius: 7px;
      transition: opacity .2s ease, transform .2s ease;
      touch-action: pan-y;
    }

    .nooraa-detail-thumbnails {
      display: flex;
      gap: 9px;
      overflow-x: auto;
      padding: 13px 2px 5px;
    }

    .nooraa-detail-thumb {
      flex: 0 0 65px;
      width: 65px;
      height: 72px;
      padding: 0;
      border: 2px solid #ddd;
      border-radius: 6px;
      overflow: hidden;
      background: white;
      cursor: pointer;
    }

    .nooraa-detail-thumb.active {
      border-color: #b99a62;
    }

    .nooraa-detail-thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .nooraa-detail-arrow {
      position: absolute;
      top: 45%;
      width: 40px;
      height: 40px;
      border: 0;
      border-radius: 50%;
      background: rgba(255,255,255,.9);
      color: #222;
      font-size: 27px;
      cursor: pointer;
      z-index: 2;
      box-shadow: 0 2px 12px rgba(0,0,0,.12);
    }

    .nooraa-detail-prev { left: 29px; }
    .nooraa-detail-next { right: 29px; }

    .nooraa-detail-info {
      padding: 38px 32px;
      min-width: 0;
    }

    .nooraa-detail-close {
      position: absolute;
      z-index: 5;
      top: 12px;
      right: 12px;
      width: 39px;
      height: 39px;
      border: 0;
      border-radius: 50%;
      background: #f0eee9;
      color: #222;
      font-size: 26px;
      cursor: pointer;
    }

    .nooraa-detail-title {
      margin: 0 35px 12px 0;
      font-size: 25px;
      line-height: 1.35;
      font-weight: 600;
    }

    .nooraa-detail-price {
      font-size: 24px;
      font-weight: 700;
      color: #9b7840;
      margin: 12px 0;
    }

    .nooraa-detail-price s {
      color: #999;
      font-size: 16px;
      font-weight: 400;
      margin-left: 7px;
    }

    .nooraa-detail-stock {
      font-size: 13px;
      margin: 10px 0 18px;
      color: #36804b;
    }

    .nooraa-detail-description {
      color: #666;
      font-size: 14px;
      line-height: 1.7;
      white-space: pre-line;
      margin: 15px 0 22px;
    }

    .nooraa-option-title {
      font-size: 14px;
      font-weight: 700;
      margin: 19px 0 10px;
    }

    .nooraa-option-list {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .nooraa-option-btn {
      min-width: 42px;
      padding: 9px 13px;
      border: 1px solid #ddd;
      border-radius: 5px;
      background: #fff;
      color: #333;
      cursor: pointer;
    }

    .nooraa-option-btn.active {
      border-color: #a8874e;
      background: #f7f1e6;
      color: #7c5c28;
      font-weight: 700;
    }

    .nooraa-quantity {
      display: inline-flex;
      align-items: center;
      border: 1px solid #ddd;
      border-radius: 5px;
      overflow: hidden;
      height: 42px;
    }

    .nooraa-quantity button {
      width: 42px;
      height: 42px;
      border: 0;
      background: #f5f3ef;
      font-size: 20px;
      cursor: pointer;
    }

    .nooraa-quantity span {
      min-width: 43px;
      text-align: center;
      font-weight: 700;
    }

    .nooraa-detail-actions {
      display: flex;
      gap: 10px;
      margin-top: 23px;
    }

    .nooraa-add-basket {
      flex: 1;
      min-height: 48px;
      border: 0;
      border-radius: 5px;
      background: #b99a62;
      color: white;
      font-weight: 700;
      letter-spacing: .5px;
      cursor: pointer;
    }

    .nooraa-add-basket:disabled {
      opacity: .5;
      cursor: not-allowed;
    }

    .nooraa-detail-wishlist {
      width: 50px;
      min-width: 50px;
      border: 1px solid #ddd;
      border-radius: 5px;
      background: #fff;
      color: #a33;
      font-size: 23px;
      cursor: pointer;
    }

    .nooraa-detail-hint {
      color: #a33;
      font-size: 12px;
      min-height: 17px;
      margin-top: 8px;
    }

    @media(max-width:700px) {
      .nooraa-lightbox {
        padding: 7px;
        align-items: flex-start;
      }

      .nooraa-detail-panel {
        display: block;
        max-height: 96vh;
        border-radius: 9px;
        margin: auto 0;
      }

      .nooraa-detail-gallery {
        padding: 12px;
      }

      .nooraa-detail-main-image {
        height: min(48vh, 360px);
      }

      .nooraa-detail-info {
        padding: 20px 17px 25px;
      }

      .nooraa-detail-title {
        font-size: 21px;
      }

      .nooraa-detail-price {
        font-size: 22px;
      }

      .nooraa-detail-prev { left: 17px; }
      .nooraa-detail-next { right: 17px; }

      .nooraa-detail-close {
        position: sticky;
        float: right;
        top: 7px;
        margin-bottom: -39px;
      }
    }
  `;

  document.head.appendChild(style);
})();

/* CREATE PRODUCT DETAIL PANEL */

(function createProductDetailPanel() {
  if ($("nooraaLightbox")) return;

  const panel = document.createElement("div");

  panel.id = "nooraaLightbox";
  panel.className = "nooraa-lightbox";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Product details");

  panel.innerHTML = `
    <div class="nooraa-detail-panel">

      <button
        type="button"
        class="nooraa-detail-close"
        data-detail-close
        aria-label="Close"
      >×</button>

      <section class="nooraa-detail-gallery">

        <button
          type="button"
          class="nooraa-detail-arrow nooraa-detail-prev"
          data-detail-prev
          aria-label="Previous image"
        >‹</button>

        <img
          id="nooraaDetailImage"
          class="nooraa-detail-main-image"
          src=""
          alt="Product"
        >

        <button
          type="button"
          class="nooraa-detail-arrow nooraa-detail-next"
          data-detail-next
          aria-label="Next image"
        >›</button>

        <div
          id="nooraaDetailThumbnails"
          class="nooraa-detail-thumbnails"
        ></div>

      </section>

      <section class="nooraa-detail-info">

        <h2 id="nooraaDetailTitle" class="nooraa-detail-title"></h2>

        <div id="nooraaDetailPrice" class="nooraa-detail-price"></div>

        <div id="nooraaDetailStock" class="nooraa-detail-stock"></div>

        <div
          id="nooraaDetailDescription"
          class="nooraa-detail-description"
        ></div>

        <div id="nooraaDetailSizeArea">
          <div class="nooraa-option-title">Select Size</div>
          <div id="nooraaDetailSizes" class="nooraa-option-list"></div>
        </div>

        <div id="nooraaDetailColorArea">
          <div class="nooraa-option-title">Select Color</div>
          <div id="nooraaDetailColors" class="nooraa-option-list"></div>
        </div>

        <div class="nooraa-option-title">Quantity</div>

        <div class="nooraa-quantity">
          <button type="button" data-detail-qty="minus">−</button>
          <span id="nooraaDetailQuantity">1</span>
          <button type="button" data-detail-qty="plus">+</button>
        </div>

        <div id="nooraaDetailHint" class="nooraa-detail-hint"></div>

        <div class="nooraa-detail-actions">

          <button
            type="button"
            id="nooraaDetailWishlist"
            class="nooraa-detail-wishlist"
            aria-label="Wishlist"
          >♡</button>

          <button
            type="button"
            id="nooraaDetailAdd"
            class="nooraa-add-basket"
          >ADD TO BASKET</button>

        </div>

      </section>
    </div>
  `;

  document.body.appendChild(panel);
})();

/* PRODUCT OPTIONS READER */

function readProductOptions(value) {
  if (Array.isArray(value)) {
    return value.map(item => String(item).trim()).filter(Boolean);
  }

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.map(item => String(item).trim()).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  }

  return [];
}

function getProductSizes(product) {
  return readProductOptions(product.sizes || product.sizes_json);
}

function getProductColors(product) {
  return readProductOptions(product.colors || product.colors_json);
}

/* PRODUCT GALLERY IMAGES */

function getProductImages(product) {
  let images = [];

  if (Array.isArray(product.images)) {
    images = product.images;
  } else if (product.images_json) {
    try {
      const parsed = JSON.parse(product.images_json);
      if (Array.isArray(parsed)) images = parsed;
    } catch (error) {
      console.warn("Invalid product gallery JSON:", error);
    }
  }

  images = images
    .filter(url =>
      typeof url === "string" &&
      /^https?:\/\//i.test(url.trim())
    )
    .map(url => url.trim());

  if (!images.length && product.image_url) {
    images = [product.image_url];
  }

  return images.length ? images : [imgFallback];
}

/* SHOW DETAIL IMAGE */

function showDetailImage() {
  const product = products.find(
    item => Number(item.id) === Number(detailProductId)
  );

  if (!product) return;

  const images = getProductImages(product);

  detailImageIndex =
    (detailImageIndex + images.length) % images.length;

  const image = $("nooraaDetailImage");

  if (image) {
    image.style.opacity = ".3";
    image.src = images[detailImageIndex];

    image.onload = () => {
      image.style.opacity = "1";
    };

    image.onerror = () => {
      image.src = imgFallback;
      image.style.opacity = "1";
    };
  }

  if ($("nooraaDetailThumbnails")) {
    $("nooraaDetailThumbnails").innerHTML = images.map((url, index) => `
      <button
        type="button"
        class="nooraa-detail-thumb ${index === detailImageIndex ? "active" : ""}"
        data-detail-thumb="${index}"
        aria-label="Image ${index + 1}"
      >
        <img src="${escapeHTML(url)}" alt="">
      </button>
    `).join("");

    document.querySelectorAll("[data-detail-thumb]").forEach(button => {
      button.onclick = () => {
        detailImageIndex = Number(button.dataset.detailThumb);
        showDetailImage();
      };
    });
  }

  const showArrows = images.length > 1;

  document.querySelectorAll("[data-detail-prev], [data-detail-next]")
    .forEach(button => {
      button.style.display = showArrows ? "flex" : "none";
    });
}

/* MOVE DETAIL IMAGE */

function moveDetailImage(direction) {
  const product = products.find(
    item => Number(item.id) === Number(detailProductId)
  );

  if (!product) return;

  const images = getProductImages(product);

  if (images.length <= 1) return;

  detailImageIndex =
    (detailImageIndex + direction + images.length) % images.length;

  galleryIndexes.set(detailProductId, detailImageIndex);
  showDetailImage();

  const mainImage = document.querySelector(
    `[data-gallery-image="${detailProductId}"]`
  );

  if (mainImage) {
    mainImage.src = images[detailImageIndex];
  }

  document.querySelectorAll(
    `[data-gallery-thumb="${detailProductId}"]`
  ).forEach(button => {
    button.style.borderColor =
      Number(button.dataset.imageIndex) === detailImageIndex
        ? "#b99a62"
        : "#ddd";
  });
}

/* OPEN PRODUCT DETAILS */

function openProductLightbox(productId) {
  const product = products.find(
    item => Number(item.id) === Number(productId)
  );

  if (!product) return;

  detailProductId = Number(productId);
  detailImageIndex = galleryIndexes.get(detailProductId) || 0;
  detailQuantity = 1;
  detailSelectedSize = "";
  detailSelectedColor = "";

  const sizes = getProductSizes(product);
  const colors = getProductColors(product);
  const stock = Math.max(0, Number(product.stock || 0));

  $("nooraaDetailTitle").textContent =
    t(product.name_en, product.name_bn) || product.name || "Product";

  $("nooraaDetailPrice").innerHTML =
    `${money(product.price)}
    ${product.compare_price
      ? `<s>${money(product.compare_price)}</s>`
      : ""}`;

  $("nooraaDetailStock").textContent =
    stock > 0
      ? (lang === "bn" ? `স্টকে আছে: ${stock}টি` : `In stock: ${stock}`)
      : (lang === "bn" ? "স্টকে নেই" : "Out of stock");

  $("nooraaDetailDescription").textContent =
    t(product.description_en, product.description_bn) ||
    product.description ||
    (lang === "bn" ? "এই পণ্যের বিস্তারিত তথ্য নেই।" : "No product description available.");

  $("nooraaDetailSizeArea").style.display =
    sizes.length ? "block" : "none";

  $("nooraaDetailColorArea").style.display =
    colors.length ? "block" : "none";

  $("nooraaDetailSizes").innerHTML = sizes.map(size => `
    <button
      type="button"
      class="nooraa-option-btn"
      data-detail-size="${escapeHTML(size)}"
    >${escapeHTML(size)}</button>
  `).join("");

  $("nooraaDetailColors").innerHTML = colors.map(color => `
    <button
      type="button"
      class="nooraa-option-btn"
      data-detail-color="${escapeHTML(color)}"
    >${escapeHTML(color)}</button>
  `).join("");

  document.querySelectorAll("[data-detail-size]").forEach(button => {
    button.onclick = () => {
      detailSelectedSize = button.dataset.detailSize;

      document.querySelectorAll("[data-detail-size]").forEach(item => {
        item.classList.toggle("active", item === button);
      });

      $("nooraaDetailHint").textContent = "";
    };
  });

  document.querySelectorAll("[data-detail-color]").forEach(button => {
    button.onclick = () => {
      detailSelectedColor = button.dataset.detailColor;

      document.querySelectorAll("[data-detail-color]").forEach(item => {
        item.classList.toggle("active", item === button);
      });

      $("nooraaDetailHint").textContent = "";
    };
  });

  $("nooraaDetailQuantity").textContent = "1";

  $("nooraaDetailAdd").disabled = stock < 1;

  $("nooraaDetailAdd").textContent =
    stock > 0
      ? (lang === "bn" ? "ব্যাগে যোগ করুন" : "ADD TO BASKET")
      : (lang === "bn" ? "স্টকে নেই" : "OUT OF STOCK");

  updateDetailWishlistButton();

  showDetailImage();

  $("nooraaLightbox").classList.add("open");
  document.body.style.overflow = "hidden";
}

/* CLOSE PRODUCT DETAILS */

function closeProductLightbox() {
  $("nooraaLightbox")?.classList.remove("open");
  document.body.style.overflow = "";
  detailProductId = null;
}

/* QUANTITY CONTROL */

function changeDetailQuantity(direction) {
  const product = products.find(
    item => Number(item.id) === Number(detailProductId)
  );

  if (!product) return;

  const stock = Math.max(0, Number(product.stock || 0));

  if (direction > 0) {
    detailQuantity = Math.min(detailQuantity + 1, stock, 20);
  } else {
    detailQuantity = Math.max(1, detailQuantity - 1);
  }

  $("nooraaDetailQuantity").textContent = String(detailQuantity);
}

/* UPDATE DETAIL WISHLIST BUTTON */

function updateDetailWishlistButton() {
  const button = $("nooraaDetailWishlist");

  if (!button || detailProductId === null) return;

  const saved = wishlistIds.has(Number(detailProductId));

  button.textContent = saved ? "♥" : "♡";
  button.style.color = saved ? "#c03955" : "#a33";
}

/* DETAIL WISHLIST ACTION */

async function toggleDetailWishlist() {
  if (detailProductId === null) return;

  const id = Number(detailProductId);

  await toggleWishlist(id);

  updateDetailWishlistButton();
}

/* ADD SELECTED VARIANT TO BASKET */

function addSelectedProductToBasket() {
  const product = products.find(
    item => Number(item.id) === Number(detailProductId)
  );

  if (!product) return;

  const sizes = getProductSizes(product);
  const colors = getProductColors(product);

  if (sizes.length && !detailSelectedSize) {
    $("nooraaDetailHint").textContent =
      lang === "bn" ? "অনুগ্রহ করে Size নির্বাচন করুন।" : "Please select a size.";
    return;
  }

  if (colors.length && !detailSelectedColor) {
    $("nooraaDetailHint").textContent =
      lang === "bn" ? "অনুগ্রহ করে Color নির্বাচন করুন।" : "Please select a color.";
    return;
  }

  addCartVariant(
    Number(product.id),
    detailQuantity,
    detailSelectedSize,
    detailSelectedColor
  );

  closeProductLightbox();
}

/* DETAIL PANEL EVENTS */

(function setupProductDetailEvents() {
  const panel = $("nooraaLightbox");

  if (!panel) return;

  panel.addEventListener("click", event => {
    if (event.target.closest("[data-detail-close]")) {
  closeProductLightbox();
  return;
}

    if (event.target.closest("[data-detail-prev]")) {
      moveDetailImage(-1);
      return;
    }

    if (event.target.closest("[data-detail-next]")) {
      moveDetailImage(1);
    }
  });

  document.querySelectorAll("[data-detail-qty]").forEach(button => {
    button.onclick = () => {
      changeDetailQuantity(
        button.dataset.detailQty === "plus" ? 1 : -1
      );
    };
  });

  $("nooraaDetailAdd").onclick = addSelectedProductToBasket;
  $("nooraaDetailWishlist").onclick = toggleDetailWishlist;

  const image = $("nooraaDetailImage");

  image?.addEventListener("touchstart", event => {
    const touch = event.touches[0];
    detailTouchStartX = touch.clientX;
    detailTouchStartY = touch.clientY;
  }, { passive: true });

  image?.addEventListener("touchend", event => {
    const touch = event.changedTouches[0];

    const dx = touch.clientX - detailTouchStartX;
    const dy = touch.clientY - detailTouchStartY;

    if (
      Math.abs(dx) > 50 &&
      Math.abs(dx) > Math.abs(dy) * 1.2
    ) {
      moveDetailImage(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
})();

/* KEYBOARD CONTROLS */

document.addEventListener("keydown", event => {
  if (!$("nooraaLightbox")?.classList.contains("open")) return;

  if (event.key === "ArrowRight") {
    moveDetailImage(1);
  }

  if (event.key === "ArrowLeft") {
    moveDetailImage(-1);
  }
});
/* =====================================================
   PREMIUM ORDER SUCCESS POPUP
===================================================== */

(function addOrderSuccessStyle() {
  if ($("nooraa-success-style")) return;

  const style = document.createElement("style");
  style.id = "nooraa-success-style";

  style.textContent = `
    .nooraa-success-overlay {
      position: fixed;
      inset: 0;
      z-index: 100000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: rgba(25, 23, 20, .62);
      opacity: 0;
      visibility: hidden;
      transition: .25s ease;
    }

    .nooraa-success-overlay.open {
      opacity: 1;
      visibility: visible;
    }

    .nooraa-success-card {
      width: 100%;
      max-width: 390px;
      padding: 34px 25px;
      background: #fffdf9;
      border: 1px solid #e8dfcf;
      border-radius: 14px;
      text-align: center;
      box-shadow: 0 20px 65px rgba(0,0,0,.22);
      transform: translateY(15px);
      transition: .3s ease;
    }

    .nooraa-success-overlay.open .nooraa-success-card {
      transform: translateY(0);
    }

    .nooraa-success-icon {
      width: 70px;
      height: 70px;
      margin: 0 auto 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      background: #f3ecdc;
      color: #a8874e;
      font-size: 36px;
    }

    .nooraa-success-card h2 {
      margin: 0 0 10px;
      color: #29251e;
      font-family: Georgia, serif;
      font-size: 29px;
      font-weight: 500;
    }

    .nooraa-success-card > p {
      color: #777064;
      font-size: 14px;
      line-height: 1.7;
      margin: 0 0 22px;
    }

    .nooraa-success-order {
      padding: 15px;
      margin-bottom: 22px;
      background: #f7f4ed;
      border: 1px solid #ebe3d5;
      border-radius: 8px;
    }

    .nooraa-success-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 7px 0;
      color: #6c665c;
      font-size: 13px;
      text-align: left;
    }

    .nooraa-success-row strong {
      color: #302b23;
      text-align: right;
      overflow-wrap: anywhere;
    }

    .nooraa-success-total {
      border-top: 1px solid #ded4c2;
      margin-top: 7px;
      padding-top: 13px;
      font-size: 15px;
    }

    .nooraa-success-total strong {
      color: #9b7840;
      font-size: 18px;
    }

    .nooraa-success-button {
      width: 100%;
      min-height: 49px;
      border: 0;
      border-radius: 5px;
      background: #b99a62;
      color: white;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 1px;
      cursor: pointer;
    }

    .nooraa-success-button:active {
      transform: scale(.98);
    }

    @media(max-width:480px) {
      .nooraa-success-card {
        padding: 29px 19px;
      }
    }
  `;

  document.head.appendChild(style);
})();


function showOrderSuccess(orderCode, total) {
  showNooraaPopup({
    title: "Order Confirmed",
    message:
      "Thank you for shopping with NOORAA!\n\n" +
      "Your order has been placed successfully.\n\n" +
      "Order ID: " + orderCode +
      "\nTotal Amount: " + money(total),
    icon: "✓",
    buttons: [
      {
        text: "CONTINUE SHOPPING",
        onClick: () => {
          closeNooraaPopup();
        }
      }
    ]
  });
}

/* =====================================================
   TOAST
===================================================== */

function toast(message) {
  const el = $("toast");
  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  setTimeout(() => el.classList.remove("show"), 2400);
}

/* =====================================================
   API
===================================================== */

async function api(path, opts = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(opts.headers || {})
  };

  if (token) {
    headers.Authorization = "Bearer " + token;
  }

  const response = await fetch(API_BASE + path, {
    ...opts,
    headers
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) {
      token = null;
      currentUser = null;
      wishlistIds.clear();

      localStorage.removeItem("nooraa-token");

      updateAccountButton();
      renderProducts();
    }

    throw new Error(data.error || "Request failed");
  }

  return data;
}

function unwrap(data, key) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.[key])) return data[key];
  return [];
}

/* =====================================================
   GENERAL HELPERS
===================================================== */

function saveCart() {
  localStorage.setItem("nooraa-cart", JSON.stringify(cart));

  if ($("cartCount")) {
    $("cartCount").textContent = cart.reduce(
      (total, item) => total + Number(item.quantity || 0),
      0
    );
  }
}

function updateAccountButton() {
  if (!$("accountBtn")) return;

  $("accountBtn").textContent = currentUser
    ? (lang === "bn" ? "আমার অ্যাকাউন্ট" : "My account")
    : (lang === "bn" ? "লগইন" : "Login");
}

/* =====================================================
   LOAD PRODUCTS AND CATEGORIES
===================================================== */

async function load() {
  try {
    const result = await Promise.all([
      api("/api/categories"),
      api("/api/products")
    ]);

    categories = unwrap(result[0], "categories");
    products = unwrap(result[1], "products");

    galleryIndexes.clear();

    renderCategories();
    renderProducts();
    renderCart();

  } catch (error) {
    if ($("productGrid")) {
      $("productGrid").innerHTML =
        '<p class="loading">API সংযোগ হয়নি। Worker URL ও D1 setup পরীক্ষা করুন।</p>';
    }

    console.error("Website loading error:", error);
  }
}

/* =====================================================
   CATEGORIES
===================================================== */

function renderCategories() {
  if (!$("categoryList")) return;

  const categoryImages = [
    "https://images.unsplash.com/photo-1483985988355-763728e1935b?w=600",
    "https://images.unsplash.com/photo-1498049794561-7780e7231661?w=600",
    "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?w=600",
    "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=600"
  ];

  $("categoryList").innerHTML = categories.map((category, index) => `
    <a class="category-card"
       href="#shop"
       data-category="${escapeHTML(category.slug || "")}">
      <img src="${categoryImages[index % categoryImages.length]}" alt="">
      <span>${escapeHTML(t(category.name_en, category.name_bn))}</span>
    </a>
  `).join("");

  document.querySelectorAll("[data-category]").forEach(element => {
    element.onclick = () => {
      const slug = element.dataset.category;

      renderProducts(products.filter(product =>
        product.slug === slug || product.category_slug === slug
      ));
    };
  });
}

/* =====================================================
   PRODUCT DISPLAY + GALLERY + WISHLIST
===================================================== */

function renderProducts(list = products) {
  if (!$("productGrid")) return;

  const sorted = [...list];
  const sort = $("sortSelect")?.value || "";

  if (sort === "low") {
    sorted.sort((a, b) => Number(a.price) - Number(b.price));
  }

  if (sort === "high") {
    sorted.sort((a, b) => Number(b.price) - Number(a.price));
  }

  if ($("resultCount")) {
    $("resultCount").textContent = sorted.length + " products";
  }

  $("productGrid").innerHTML = sorted.map(product => {
    const id = Number(product.id);
    const saved = wishlistIds.has(id);
    const images = getProductImages(product);

    let index = galleryIndexes.get(id) || 0;
    index = Math.min(index, images.length - 1);
    galleryIndexes.set(id, index);

    return `
      <article class="product-card">

        <div class="product-image" style="position:relative">

          <img
            data-gallery-image="${id}"
            data-gallery-zoom="${id}"
            src="${escapeHTML(images[index])}"
            alt="${escapeHTML(product.name_en || "Product")}"
            loading="lazy"
            onerror="this.src='${imgFallback}'"
          >

          <button
            type="button"
            class="wishlist-heart ${saved ? "active" : ""}"
            data-wishlist-toggle="${id}"
            aria-label="Toggle wishlist"
            aria-pressed="${saved ? "true" : "false"}"
          >${saved ? "♥" : "♡"}</button>

          ${images.length > 1 ? `
            <button
              type="button"
              data-gallery-prev="${id}"
              aria-label="Previous image"
              style="position:absolute;left:8px;top:45%;z-index:3;border:0;border-radius:50%;width:32px;height:32px;background:#fff;color:#222;font-size:20px;cursor:pointer"
            >‹</button>

            <button
              type="button"
              data-gallery-next="${id}"
              aria-label="Next image"
              style="position:absolute;right:8px;top:45%;z-index:3;border:0;border-radius:50%;width:32px;height:32px;background:#fff;color:#222;font-size:20px;cursor:pointer"
            >›</button>
          ` : ""}

          <button class="quick-add" data-add="${id}">
            ADD TO BAG +
          </button>

        </div>

        ${images.length > 1 ? `
          <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;padding:9px 5px">
            ${images.map((url, imageIndex) => `
              <button
                type="button"
                data-gallery-thumb="${id}"
                data-image-index="${imageIndex}"
                aria-label="View image ${imageIndex + 1}"
                style="padding:0;border:2px solid ${index === imageIndex ? "#b99a62" : "#ddd"};border-radius:5px;background:white;overflow:hidden;width:38px;height:42px;cursor:pointer"
              >
                <img
                  src="${escapeHTML(url)}"
                  alt=""
                  style="width:100%;height:100%;object-fit:cover"
                >
              </button>
            `).join("")}
          </div>
        ` : ""}

        <div class="product-info">
          <h3>${escapeHTML(t(product.name_en, product.name_bn))}</h3>

          <p class="price">
            ${money(product.price)}
            ${product.compare_price ? `<s>${money(product.compare_price)}</s>` : ""}
          </p>

          <p>${Number(product.stock) > 0 ? "In stock" : "Out of stock"}</p>
        </div>

      </article>
    `;
  }).join("") || '<p class="loading">No products found.</p>';

  /* ADD TO BAG = OPEN PRODUCT DETAILS */

  document.querySelectorAll("[data-add]").forEach(button => {
    button.onclick = () => {
      openProductLightbox(Number(button.dataset.add));
    };
  });

  /* WISHLIST */

  document.querySelectorAll("[data-wishlist-toggle]").forEach(button => {
    button.onclick = () => {
      toggleWishlist(Number(button.dataset.wishlistToggle));
    };
  });

  /* CHANGE GALLERY IMAGE */

  function changeGalleryImage(id, nextIndex) {
    const product = products.find(item => Number(item.id) === id);
    if (!product) return;

    const images = getProductImages(product);
    if (!images.length) return;

    const index = (nextIndex + images.length) % images.length;

    galleryIndexes.set(id, index);

    const mainImage = document.querySelector(
      `[data-gallery-image="${id}"]`
    );

    if (mainImage) {
      mainImage.classList.add("gallery-changing");

      setTimeout(() => {
        mainImage.src = images[index];

        mainImage.onload = () => {
          mainImage.classList.remove("gallery-changing");
        };

        mainImage.onerror = () => {
          mainImage.src = imgFallback;
          mainImage.classList.remove("gallery-changing");
        };
      }, 110);
    }

    document.querySelectorAll(`[data-gallery-thumb="${id}"]`)
      .forEach(button => {
        const active = Number(button.dataset.imageIndex) === index;
        button.style.borderColor = active ? "#b99a62" : "#ddd";
      });
  }

  /* PREVIOUS IMAGE */

  document.querySelectorAll("[data-gallery-prev]").forEach(button => {
    button.onclick = () => {
      const id = Number(button.dataset.galleryPrev);
      changeGalleryImage(id, (galleryIndexes.get(id) || 0) - 1);
    };
  });

  /* NEXT IMAGE */

  document.querySelectorAll("[data-gallery-next]").forEach(button => {
    button.onclick = () => {
      const id = Number(button.dataset.galleryNext);
      changeGalleryImage(id, (galleryIndexes.get(id) || 0) + 1);
    };
  });

  /* THUMBNAIL CLICK */

  document.querySelectorAll("[data-gallery-thumb]").forEach(button => {
    button.onclick = () => {
      changeGalleryImage(
        Number(button.dataset.galleryThumb),
        Number(button.dataset.imageIndex)
      );
    };
  });

  /* MAIN IMAGE CLICK = OPEN DETAILS */

  document.querySelectorAll("[data-gallery-zoom]").forEach(image => {
    image.onclick = () => {
      openProductLightbox(Number(image.dataset.galleryZoom));
    };
  });
}

/* =====================================================
   ADD TO CART WITH SIZE AND COLOR
===================================================== */

function addCartVariant(id, quantity = 1, selectedSize = "", selectedColor = "") {
  const product = products.find(item => Number(item.id) === Number(id));

  if (!product) {
    return toast("Product not found");
  }

  const stock = Number(product.stock || 0);

  if (stock < 1) {
    return toast("পণ্যটি স্টকে নেই");
  }

  const amount = Math.max(1, Math.min(20, Number(quantity) || 1));

  const sameItem = cart.find(row =>
    Number(row.productId) === id &&
    String(row.selectedSize || "") === String(selectedSize || "") &&
    String(row.selectedColor || "") === String(selectedColor || "")
  );

  const alreadyInCart = sameItem
    ? Number(sameItem.quantity || 0)
    : 0;

  if (alreadyInCart + amount > stock) {
    return toast("স্টকে পর্যাপ্ত পণ্য নেই");
  }

  if (sameItem) {
    sameItem.quantity = alreadyInCart + amount;
  } else {
    cart.push({
      productId: id,
      quantity: amount,
      selectedSize: selectedSize || "",
      selectedColor: selectedColor || ""
    });
  }

  saveCart();
  renderCart();

  toast(lang === "bn" ? "ব্যাগে যোগ হয়েছে" : "Added to your bag");
}

/* OLD FUNCTION COMPATIBILITY */

function addCart(id) {
  openProductLightbox(Number(id));
}

/* =====================================================
   SHOPPING CART
===================================================== */

function renderCart() {
  if (!$("cartItems")) return;

  $("cartItems").innerHTML = cart.map((item, index) => {
    const product = products.find(
      p => Number(p.id) === Number(item.productId)
    );

    if (!product) return "";

    const options = [];

    if (item.selectedSize) {
      options.push("Size: " + escapeHTML(item.selectedSize));
    }

    if (item.selectedColor) {
      options.push("Color: " + escapeHTML(item.selectedColor));
    }

    return `
      <div class="cart-row">

        <img
          src="${escapeHTML(getProductImages(product)[0])}"
          alt=""
        >

        <div>
          <b>${escapeHTML(t(product.name_en, product.name_bn))}</b>

          ${options.length
            ? `<p style="font-size:12px;color:#777">${options.join(" · ")}</p>`
            : ""}

          <p>
            ${money(product.price)} × ${Number(item.quantity)}
          </p>

          <div style="display:flex;gap:8px;align-items:center">
            <button type="button" data-cart-minus="${index}">−</button>
            <span>${Number(item.quantity)}</span>
            <button type="button" data-cart-plus="${index}">+</button>
            <button type="button" data-remove="${index}">Remove</button>
          </div>
        </div>

        <b>${money(Number(product.price) * Number(item.quantity))}</b>

      </div>
    `;
  }).join("") || "<p>Your bag is currently empty.</p>";

  const total = cart.reduce((sum, item) => {
    const product = products.find(
      p => Number(p.id) === Number(item.productId)
    );

    return sum + Number(product?.price || 0) * Number(item.quantity || 0);
  }, 0);

  if ($("cartTotal")) {
    $("cartTotal").textContent = money(total);
  }

  
document.querySelectorAll("[data-remove]").forEach(button => {
  button.onclick = () => {
    const index = Number(button.dataset.remove);

    if (!Number.isInteger(index) || index < 0 || !cart[index]) return;

    showNooraaPopup({
      title: "Remove Product?",
      message: "Are you sure you want to remove this product from your basket?",
      icon: "🛍️",
      buttons: [
        {
          text: "KEEP PRODUCT",
          onClick: () => closeNooraaPopup()
        },
        {
          text: "REMOVE",
          onClick: () => {
            cart.splice(index, 1);
            saveCart();
            renderCart();
            closeNooraaPopup();
          }
        }
      ]
    });
  };
});

  document.querySelectorAll("[data-cart-minus]").forEach(button => {
    button.onclick = () => {
      const index = Number(button.dataset.cartMinus);
      const item = cart[index];

      if (!item) return;

      item.quantity = Number(item.quantity) - 1;

      if (item.quantity <= 0) {
        cart.splice(index, 1);
      }

      saveCart();
      renderCart();
    };
  });

  document.querySelectorAll("[data-cart-plus]").forEach(button => {
    button.onclick = () => {
      const index = Number(button.dataset.cartPlus);
      const item = cart[index];

      if (!item) return;

      const product = products.find(
        p => Number(p.id) === Number(item.productId)
      );

      const stock = Number(product?.stock || 0);

      if (Number(item.quantity) >= stock) {
        return toast("স্টকে পর্যাপ্ত পণ্য নেই");
      }

      item.quantity = Number(item.quantity) + 1;

      saveCart();
      renderCart();
    };
  });
}

/* =====================================================
   MODALS
===================================================== */

function openModal(id) {
  $(id)?.classList.add("open");
}

function closeModal(id) {
  $(id)?.classList.remove("open");
}

/* =====================================================
   LOGIN / REGISTER
===================================================== */

function setAuth(mode) {
  authMode = mode;

  if ($("authTitle")) {
    $("authTitle").textContent =
      mode === "login" ? "Sign in" : "Create account";
  }

  if ($("authSubmit")) {
    $("authSubmit").textContent =
      mode === "login" ? "Sign in" : "Create account";
  }

  $("nameField")?.classList.toggle("hidden", mode === "login");

  if ($("switchAuth")) {
    $("switchAuth").textContent =
      mode === "login"
        ? "Create an account"
        : "Already have an account? Sign in";
  }

  if ($("authMessage")) {
    $("authMessage").textContent = "";
  }
}

function openAccount() {
  if (currentUser) {
    openDashboard();
  } else {
    setAuth("login");
    openModal("authModal");
  }
}

if ($("accountBtn")) {
  $("accountBtn").onclick = openAccount;
}

if ($("switchAuth")) {
  $("switchAuth").onclick = () => {
    setAuth(authMode === "login" ? "register" : "login");
  };
}

if ($("authForm")) {
  $("authForm").onsubmit = async event => {
    event.preventDefault();

    try {
      const data = await api(
        "/api/" + (authMode === "login" ? "login" : "register"),
        {
          method: "POST",
          body: JSON.stringify({
            name: $("authName")?.value || "",
            email: $("authEmail").value.trim(),
            password: $("authPassword").value
          })
        }
      );

      if (authMode === "register") {
        toast("Account created. Please sign in.");
        setAuth("login");
        return;
      }

      if (!data.token || !data.user) {
        throw new Error("Login response is incomplete.");
      }

      token = data.token;
      currentUser = data.user;

      localStorage.setItem("nooraa-token", token);

      if (currentUser.role === "admin") {
        window.location.href = "/admin.html";
        return;
      }

      updateAccountButton();
      closeModal("authModal");

      await loadWishlistIds();

      toast("Welcome to NOORAA");

    } catch (error) {
      if ($("authMessage")) {
        $("authMessage").textContent = error.message;
      }
    }
  };
}

/* =====================================================
   CART DRAWER
===================================================== */

if ($("cartBtn")) {
  $("cartBtn").onclick = () => {
    $("cartDrawer")?.classList.add("open");
    renderCart();
  };
}

document.querySelectorAll("[data-close]").forEach(button => {
  button.onclick = () => closeModal(button.dataset.close);
});

/* =====================================================
   CHECKOUT
===================================================== */

if ($("checkoutBtn")) {
  $("checkoutBtn").onclick = async () => {
    if (!cart.length) {
      return toast("আপনার Cart খালি");
    }

    if (!token) {
      $("cartDrawer")?.classList.remove("open");
      setAuth("login");
      openModal("authModal");
      toast("অর্ডার করতে আগে Login করুন");
      return;
    }

    try {
      const me = await api("/api/me");
      const user = me.user || me;

      if ($("coName")) $("coName").value = user.name || "";
      if ($("coPhone")) $("coPhone").value = user.phone || "";

    } catch (error) {
      return toast(error.message);
    }

    $("cartDrawer")?.classList.remove("open");
    openModal("checkoutModal");
  };
}

/* =====================================================
   PLACE ORDER
===================================================== */

if ($("checkoutForm")) {
  $("checkoutForm").onsubmit = async event => {
    event.preventDefault();

    try {
      const result = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          customerName: $("coName").value,
          phone: $("coPhone").value,
          district: $("coDistrict").value,
          address: $("coAddress").value,
          paymentMethod: $("coPayment").value,
          items: cart
        })
      });

      cart = [];

      saveCart();
      renderCart();
      closeModal("checkoutModal");

      if ($("checkoutMessage")) {
        $("checkoutMessage").textContent = "";
      }

      toast("Order placed: " + result.orderCode);

      showOrderSuccess(result.orderCode, result.total);

    } catch (error) {
      if ($("checkoutMessage")) {
        $("checkoutMessage").textContent = error.message;
      }
    }
  };
}

/* =====================================================
   SEARCH
===================================================== */

if ($("searchInput")) {
  $("searchInput").oninput = () => {
    const query = $("searchInput").value.toLowerCase();

    renderProducts(products.filter(product =>
      ((product.name_en || "") + " " + (product.name_bn || ""))
        .toLowerCase()
        .includes(query)
    ));
  };
}

/* =====================================================
   SORT
===================================================== */

if ($("sortSelect")) {
  $("sortSelect").onchange = () => renderProducts();
}

/* =====================================================
   LANGUAGE
===================================================== */

if ($("langBtn")) {
  $("langBtn").onclick = () => {
    lang = lang === "en" ? "bn" : "en";

    $("langBtn").textContent = lang === "en" ? "বাংলা" : "English";

    document.querySelectorAll("[data-en]").forEach(element => {
      element.textContent = element.dataset[lang] || element.dataset.en;
    });

    updateAccountButton();
    renderCategories();
    renderProducts();
    renderCart();

    if (detailProductId !== null) {
      openProductLightbox(detailProductId);
    }
  };
}
/* =====================================================
   CUSTOMER DASHBOARD
===================================================== */

function showDashboardTab(tab) {
  dashboardTab = tab;

  document.querySelectorAll("[data-dashboard-tab]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.dashboardTab === tab
    );
  });

  ["profile", "orders", "addresses", "wishlist", "security"].forEach(name => {
    const panel = $("dashboard-" + name);

    if (panel) {
      panel.classList.toggle("hidden", name !== tab);
    }
  });

  if (tab === "profile") loadProfile();
  if (tab === "orders") loadMyOrders();
  if (tab === "addresses") loadAddresses();
  if (tab === "wishlist") loadWishlist();
}

async function openDashboard() {
  if (!token) {
    currentUser = null;
    updateAccountButton();
    setAuth("login");
    return openModal("authModal");
  }

  try {
    const data = await api("/api/me");
    currentUser = data.user || data;

    if (currentUser.role === "admin") {
      window.location.href = "/admin.html";
      return;
    }

    if ($("dashboardUserName")) {
      $("dashboardUserName").textContent = currentUser.name || "Customer";
    }

    if ($("dashboardUserEmail")) {
      $("dashboardUserEmail").textContent = currentUser.email || "";
    }

    updateAccountButton();
    showDashboardTab(dashboardTab);
    openModal("dashboardModal");

  } catch (error) {
    toast(error.message);
  }
}

document.querySelectorAll("[data-dashboard-tab]").forEach(button => {
  button.onclick = () => showDashboardTab(button.dataset.dashboardTab);
});

/* =====================================================
   PROFILE
===================================================== */

async function loadProfile() {
  try {
    const data = await api("/api/me");
    currentUser = data.user || data;

    if ($("profileName")) {
      $("profileName").value = currentUser.name || "";
    }

    if ($("profileEmail")) {
      $("profileEmail").value = currentUser.email || "";
    }

    if ($("profilePhone")) {
      $("profilePhone").value = currentUser.phone || "";
    }

    if ($("dashboardUserName")) {
      $("dashboardUserName").textContent = currentUser.name || "Customer";
    }

    if ($("dashboardUserEmail")) {
      $("dashboardUserEmail").textContent = currentUser.email || "";
    }

  } catch (error) {
    if ($("profileMessage")) {
      $("profileMessage").textContent = error.message;
    }
  }
}

if ($("profileForm")) {
  $("profileForm").onsubmit = async event => {
    event.preventDefault();

    try {
      const data = await api("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: $("profileName").value.trim(),
          phone: $("profilePhone").value.trim()
        })
      });

      currentUser = data.user || data;

      if ($("profileMessage")) {
        $("profileMessage").textContent = "Profile updated successfully.";
      }

      if ($("dashboardUserName")) {
        $("dashboardUserName").textContent = currentUser.name || "";
      }

      showNooraaPopup({
        title: "Profile Updated",
        message: "আপনার Profile সফলভাবে আপডেট হয়েছে।",
        icon: "✓",
        buttons: [
          {
            text: "CONTINUE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });

    } catch (error) {
      showNooraaPopup({
        title: "Update Failed",
        message: error.message,
        icon: "⚠️",
        buttons: [
          {
            text: "CLOSE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });
    }
  };
}


/* =========================
   MY ORDERS WITH TRACKING
   + CANCELLATION REQUEST
========================= */

async function loadMyOrders() {
  console.log("NOORAA LOAD MY ORDERS CALLED");
  const box = $("ordersList");
  if (!box) return;

  box.innerHTML = `
  <div class="loading">Loading your orders...</div>
`;
  try {
    const data = await Promise.race([
      api("/api/my-orders"),

      new Promise((_, reject) => {
        setTimeout(() => {
          reject(
            new Error("Request timed out after 15 seconds. Please check your connection or API.")
          );
        }, 15000);
      })
    ]);

    const orders = unwrap(data, "orders") || [];

    if (!orders.length) {
      box.innerHTML = `
        <div class="empty-state">
          No orders found.
        </div>
      `;
      return;
    }

    // Newest orders first
    orders.sort((a, b) =>
      new Date(b.created_at).getTime() -
      new Date(a.created_at).getTime()
    );

    box.innerHTML = orders.map((order, index) => {
      const serial = String(index + 1).padStart(2, "0");

      const status = String(
        order.status || "pending"
      ).toLowerCase();

      return `
        <article class="nooraa-order-card">

          <div class="nooraa-order-head">

            <span class="nooraa-order-serial">
              ${serial}
            </span>

            <div>
              <strong>
                ${escapeHTML(order.order_code || "Order")}
              </strong>

              <small>
                ${escapeHTML(order.created_at || "")}
              </small>
            </div>

            <span class="nooraa-order-status ${escapeHTML(status)}">
              ${escapeHTML(status.toUpperCase())}
            </span>

          </div>

          <div class="nooraa-order-summary">
            <span>Total</span>
            <strong>${money(order.total)}</strong>
          </div>

          <button
            type="button"
            class="nooraa-details-btn"
            data-order-details="${Number(order.id)}"
          >
            View Order Details
          </button>

        </article>
      `;
    }).join("");

    // Open order details
    box.querySelectorAll("[data-order-details]").forEach(button => {

      button.addEventListener("click", () => {

        const order = orders.find(item =>
          String(item.id) === button.dataset.orderDetails
        );

        if (order) {
          showOrderDetails(order);
        }

      });

    });

  } catch (error) {

    console.error("NOORAA Orders Error:", error);

    box.innerHTML = `
      <div class="empty-state"
        style="
          padding:20px;
          color:#a33;
          background:#fff;
          border:1px solid #eee2d5;
          border-radius:12px;
        ">

        <strong>Orders Loading Failed</strong>

        <p style="font-size:13px;line-height:1.6">
          ${escapeHTML(error.message || "Unknown error")}
        </p>

        <button
          type="button"
          class="nooraa-details-btn"
          id="nooraaRetryOrders"
        >
          Try Again
        </button>

      </div>
    `;

    $("nooraaRetryOrders")?.addEventListener("click", () => {
      loadMyOrders();
    });

  }
}

function showOrderDetails(order) {
  const oldPanel = $("nooraaOrderDetails");
  if (oldPanel) oldPanel.remove();

  const items = order.items || [];
  const history = order.history || order.status_history || [];
  const status = String(order.status || "pending").toLowerCase();

  const steps = [
    { key: "pending", label: "Order Placed" },
    { key: "confirmed", label: "Confirmed" },
    { key: "shipped", label: "Shipped" },
    { key: "delivered", label: "Delivered" }
  ];

  const cancelled = status === "cancelled";

  const panel = document.createElement("div");
  panel.id = "nooraaOrderDetails";
  panel.className = "nooraa-details-overlay";

  panel.innerHTML = `
    <section class="nooraa-details-panel">
      <button class="nooraa-close-details" id="closeNooraaDetails">×</button>

      <h2>Order Details</h2>
      <p class="nooraa-detail-code">
        ${escapeHTML(order.order_code || "")}
      </p>

      <div class="nooraa-detail-products">
        ${items.map(item => {
          const image = item.image_url || "";
          return `
            <div class="nooraa-detail-product">
              ${image ? `<img src="${escapeHTML(image)}" alt="">` : ""}
              <div>
                <strong>${escapeHTML(item.product_name || "")}</strong>
                <p>Size: ${escapeHTML(item.selected_size || "-")}</p>
                <p>Color: ${escapeHTML(item.selected_color || "-")}</p>
                <p>Quantity: ${Number(item.quantity || 0)}</p>
                <strong>${money(Number(item.unit_price || 0) * Number(item.quantity || 0))}</strong>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="nooraa-detail-info">
        <p><span>Order Date</span><strong>${escapeHTML(order.created_at || "-")}</strong></p>
        <p><span>Delivery Address</span><strong>${escapeHTML(order.address || "-")}</strong></p>
        <p><span>District</span><strong>${escapeHTML(order.district || "-")}</strong></p>
        <p><span>Payment</span><strong>${escapeHTML(order.payment_method || "-")}</strong></p>
        <p><span>Order Total</span><strong>${money(order.total)}</strong></p>
      </div>

      ${cancelled ? `
        <div class="nooraa-cancelled-box">
          <strong>Order Cancelled</strong>
          <p>${escapeHTML(order.cancellation_reason || "This order was cancelled by the admin.")}</p>
        </div>
      ` : `
        <h3>Tracking Timeline</h3>
        <div class="nooraa-timeline">
          ${steps.map(step => {
            const event = history.find(
              h => String(h.new_status || "").toLowerCase() === step.key
            );
            const completed = !!event;
            return `
              <div class="nooraa-timeline-item ${completed ? "completed" : ""}">
                <span class="nooraa-timeline-dot"></span>
                <div>
                  <strong>${step.label}</strong>
                  <small>${event ? escapeHTML(event.created_at || "") : "Waiting"}</small>
                </div>
              </div>
            `;
          }).join("")}
        </div>

        <h3>Status History</h3>
        <div class="nooraa-history-list">
          ${history.length ? history.map(event => `
            <div class="nooraa-history-item">
              <strong>${escapeHTML(String(event.new_status || "").toUpperCase())}</strong>
              <small>${escapeHTML(event.created_at || "")}</small>
              ${event.note ? `<p>${escapeHTML(event.note)}</p>` : ""}
            </div>
          `).join("") : `<p>No status history available.</p>`}
        </div>
      `}

      
${!cancelled &&
        order.cancellation_request_status !== "pending" &&
        order.cancellation_request_status !== "approved" &&
        order.cancellation_request_status !== "rejected" ? `
        <div class="nooraa-cancel-request">
          <h3>Request Order Cancellation</h3>
          <p>You cannot cancel an order directly. Submit a request for admin review.</p>

          <button
            type="button"
            id="nooraaOpenCancelPopup"
            class="nooraa-details-btn">
            Request Cancellation
          </button>
        </div>
      ` : order.cancellation_request_status === "pending" ? `
        <div class="nooraa-request-pending">
          Cancellation request submitted. Waiting for admin review.
          <p>Reason: ${escapeHTML(order.cancellation_request_reason || "")}</p>
        </div>
      ` : order.cancellation_request_status === "rejected" ? `
        <div class="nooraa-request-rejected">
          Your cancellation request was rejected by admin.
        </div>
            ` : ""}

    </section>
  `;

  document.body.appendChild(panel);

  $("closeNooraaDetails").addEventListener("click", () => panel.remove());

  
const openCancelPopup = $("nooraaOpenCancelPopup");

if (openCancelPopup) {
  openCancelPopup.addEventListener("click", () => {
   
    showNooraaPopup({
      title: "Cancel Order Request",
      icon: "📦",

      html: `
        <p>আপনি কেন অর্ডারটি বাতিল করতে চান?</p>

        <label for="nooraaCancelReason">Select a reason</label>

        <select id="nooraaCancelReason"
          style="width:100%;padding:12px;margin:10px 0;border:1px solid #ddd;border-radius:9px;background:white;">

          <option value="">Choose a reason</option>
          <option value="ভুল পণ্য অর্ডার করেছি">ভুল পণ্য অর্ডার করেছি</option>
          <option value="ভুল ঠিকানা দিয়েছি">ভুল ঠিকানা দিয়েছি</option>
          <option value="অন্য জায়গা থেকে কিনেছি">অন্য জায়গা থেকে কিনেছি</option>
          <option value="অর্ডারটি আর প্রয়োজন নেই">অর্ডারটি আর প্রয়োজন নেই</option>
          <option value="Other">Other</option>
        </select>

        <textarea id="nooraaCancelOther"
          placeholder="আপনার কারণ লিখুন..."
          style="display:none;width:100%;min-height:90px;padding:12px;margin-top:8px;border:1px solid #ddd;border-radius:9px;">
        </textarea>

        <p style="font-size:12px;color:#888;">
          আপনার Request Admin Review-এর জন্য পাঠানো হবে।
        </p>
      `,

      buttons: [
        {
          text: "GO BACK",
          onClick: () => closeNooraaPopup()
        },
        {
          text: "SUBMIT REQUEST",

function showOrderDetails(order) {
  const oldPanel = $("nooraaOrderDetails");
  if (oldPanel) oldPanel.remove();

  const items = order.items || [];
  const history = order.history || order.status_history || [];
  const status = String(order.status || "pending").toLowerCase();
  const requestStatus = String(
    order.cancellation_request_status || "none"
  ).toLowerCase();

  const steps = [
    { key: "pending", label: "Order Placed" },
    { key: "confirmed", label: "Confirmed" },
    { key: "shipped", label: "Shipped" },
    { key: "delivered", label: "Delivered" }
  ];

  const cancelled = status === "cancelled";

  const requestReason = [
    order.cancellation_request_reason || "",
    order.cancellation_request_other || ""
  ].filter(Boolean).join(" — ");

  const adminNote = order.cancellation_request_admin_note || "";
  const reviewedAt = order.cancellation_request_reviewed_at || "";
  const requestedAt = order.cancellation_request_requested_at || "";

  let cancellationDecisionHTML = "";

  if (cancelled || requestStatus === "approved") {
    cancellationDecisionHTML = `
      <div class="nooraa-cancelled-box">
        <strong>Order Cancelled</strong>
        <p>
          ${escapeHTML(
            order.cancellation_reason ||
            requestReason ||
            "This order was cancelled by the admin."
          )}
        </p>
        ${adminNote ? `
          <p><strong>Admin Note:</strong>
          ${escapeHTML(adminNote)}</p>
        ` : ""}
        ${reviewedAt ? `
          <p><strong>Decision Date:</strong>
          ${escapeHTML(reviewedAt)}</p>
        ` : ""}
      </div>
    `;
  } else if (requestStatus === "pending") {
    cancellationDecisionHTML = `
      <div class="nooraa-request-pending">
        <strong>Cancellation Request Submitted</strong>
        <p>Waiting for admin review.</p>
        <p><strong>Reason:</strong>
          ${escapeHTML(requestReason || "-")}
        </p>
        ${requestedAt ? `
          <p><strong>Request Date:</strong>
            ${escapeHTML(requestedAt)}
          </p>
        ` : ""}
      </div>
    `;
  } else if (requestStatus === "rejected") {
    cancellationDecisionHTML = `
      <div class="nooraa-request-rejected">
        <strong>Cancellation Request Rejected</strong>
        <p>Your cancellation request was rejected by admin.</p>
        <p><strong>Reason:</strong>
          ${escapeHTML(requestReason || "-")}
        </p>
        ${adminNote ? `
          <p><strong>Admin Note:</strong>
            ${escapeHTML(adminNote)}
          </p>
        ` : ""}
        ${reviewedAt ? `
          <p><strong>Decision Date:</strong>
            ${escapeHTML(reviewedAt)}
          </p>
        ` : ""}
      </div>
    `;
  }

  const panel = document.createElement("div");
  panel.id = "nooraaOrderDetails";
  panel.className = "nooraa-details-overlay";

  panel.innerHTML = `
    <section class="nooraa-details-panel">
      <button class="nooraa-close-details" id="closeNooraaDetails">×</button>

      <h2>Order Details</h2>

      <p class="nooraa-detail-code">
        ${escapeHTML(order.order_code || "")}
      </p>

      <div class="nooraa-detail-products">
        ${items.map(item => {
          const image = item.image_url || "";

          return `
            <div class="nooraa-detail-product">
              ${image ? `<img src="${escapeHTML(image)}" alt="">` : ""}

              <div>
                <strong>${escapeHTML(item.product_name || "")}</strong>
                <p>Size: ${escapeHTML(item.selected_size || "-")}</p>
                <p>Color: ${escapeHTML(item.selected_color || "-")}</p>
                <p>Quantity: ${Number(item.quantity || 0)}</p>
                <strong>
                  ${money(
                    Number(item.unit_price || 0) *
                    Number(item.quantity || 0)
                  )}
                </strong>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="nooraa-detail-info">
        <p>
          <span>Order Date</span>
          <strong>${escapeHTML(order.created_at || "-")}</strong>
        </p>

        <p>
          <span>Delivery Address</span>
          <strong>${escapeHTML(order.address || "-")}</strong>
        </p>

        <p>
          <span>District</span>
          <strong>${escapeHTML(order.district || "-")}</strong>
        </p>

        <p>
          <span>Payment</span>
          <strong>${escapeHTML(order.payment_method || "-")}</strong>
        </p>

        <p>
          <span>Order Total</span>
          <strong>${money(order.total)}</strong>
        </p>
      </div>

      ${cancellationDecisionHTML}

      ${`
        <h3>Tracking Timeline</h3>

        <div class="nooraa-timeline">
          ${steps.map(step => {
            const event = history.find(
              h => String(h.new_status || "").toLowerCase() === step.key
            );

            const completed = !!event;

            return `
              <div class="nooraa-timeline-item ${completed ? "completed" : ""}">
                <span class="nooraa-timeline-dot"></span>

                <div>
                  <strong>${step.label}</strong>
                  <small>
                    ${event
                      ? escapeHTML(event.created_at || "")
                      : "Waiting"}
                  </small>
                </div>
              </div>
            `;
          }).join("")}
        </div>

        <h3>Status History</h3>

        <div class="nooraa-history-list">
          ${history.length ? history.map(event => `
            <div class="nooraa-history-item">
              <strong>
                ${escapeHTML(String(event.new_status || "").toUpperCase())}
              </strong>

              <small>${escapeHTML(event.created_at || "")}</small>

              ${event.note
                ? `<p>${escapeHTML(event.note)}</p>`
                : ""}
            </div>
          `).join("") : `<p>No status history available.</p>`}
        </div>
            `}

      ${!cancelled &&
        requestStatus !== "pending" &&
        requestStatus !== "approved" &&
        requestStatus !== "rejected" ? `
        <div class="nooraa-cancel-request">
          <h3>Request Order Cancellation</h3>

          <p>
            You cannot cancel an order directly.
            Submit a request for admin review.
          </p>

          <button
            type="button"
            id="nooraaOpenCancelPopup"
            class="nooraa-details-btn">
            Request Cancellation
          </button>
        </div>
      ` : ""}

    </section>
  `;

  document.body.appendChild(panel);

  $("closeNooraaDetails").addEventListener("click", () => {
    panel.remove();
  });

  const openCancelPopup = $("nooraaOpenCancelPopup");

  if (openCancelPopup) {
    openCancelPopup.addEventListener("click", () => {

      showNooraaPopup({
        title: "Cancel Order Request",
        icon: "📦",

        html: `
          <p>আপনি কেন অর্ডারটি বাতিল করতে চান?</p>

          <label for="nooraaCancelReason">Select a reason</label>

          <select id="nooraaCancelReason"
            style="width:100%;padding:12px;margin:10px 0;border:1px solid #ddd;border-radius:9px;background:white;">

            <option value="">Choose a reason</option>
            <option value="ভুল পণ্য অর্ডার করেছি">ভুল পণ্য অর্ডার করেছি</option>
            <option value="ভুল ঠিকানা দিয়েছি">ভুল ঠিকানা দিয়েছি</option>
            <option value="অন্য জায়গা থেকে কিনেছি">অন্য জায়গা থেকে কিনেছি</option>
            <option value="অর্ডারটি আর প্রয়োজন নেই">অর্ডারটি আর প্রয়োজন নেই</option>
            <option value="Other">Other</option>
          </select>

          <textarea id="nooraaCancelOther"
            placeholder="আপনার কারণ লিখুন..."
            style="display:none;width:100%;min-height:90px;padding:12px;margin-top:8px;border:1px solid #ddd;border-radius:9px;">
          </textarea>

          <p style="font-size:12px;color:#888;">
            আপনার Request Admin Review-এর জন্য পাঠানো হবে।
          </p>
        `,

        buttons: [
          {
            text: "GO BACK",
            onClick: () => closeNooraaPopup()
          },
          {
            text: "SUBMIT REQUEST",
            onClick: async () => {
              const reason = $("nooraaCancelReason")?.value || "";
              const other = $("nooraaCancelOther")?.value.trim() || "";

              if (!reason) {
                showNooraaPopup({
                  title: "Select a Reason",
                  message: "অনুগ্রহ করে একটি কারণ নির্বাচন করুন।",
                  icon: "⚠️",
                  buttons: [{
                    text: "CLOSE",
                    onClick: () => closeNooraaPopup()
                  }]
                });
                return;
              }

              if (reason === "Other" && !other) {
                showNooraaPopup({
                  title: "Reason Required",
                  message: "অনুগ্রহ করে আপনার কারণ লিখুন।",
                  icon: "⚠️",
                  buttons: [{
                    text: "CLOSE",
                    onClick: () => closeNooraaPopup()
                  }]
                });
                return;
              }

              try {
                await api(
                  `/api/my-orders/${Number(order.id)}/cancellation-request`,
                  {
                    method: "POST",
                    body: JSON.stringify({
                      reason,
                      other_reason: reason === "Other" ? other : "",
                      otherReason: reason === "Other" ? other : ""
                    })
                  }
                );

                closeNooraaPopup();
                panel.remove();

                await loadMyOrders();

                showNooraaPopup({
                  title: "Request Submitted",
                  message: "আপনার Cancellation Request সফলভাবে Admin-এর কাছে পাঠানো হয়েছে।",
                  icon: "✓",
                  buttons: [{
                    text: "CONTINUE",
                    onClick: () => closeNooraaPopup()
                  }]
                });

              } catch (error) {
                showNooraaPopup({
                  title: "Request Failed",
                  message: error.message || "Could not submit request.",
                  icon: "⚠️",
                  buttons: [{
                    text: "CLOSE",
                    onClick: () => closeNooraaPopup()
                  }]
                });
              }
            }
          }
        ]
      });

      const reasonSelect = $("nooraaCancelReason");
      const otherInput = $("nooraaCancelOther");

      if (reasonSelect && otherInput) {
        reasonSelect.addEventListener("change", () => {
          otherInput.style.display =
            reasonSelect.value === "Other" ? "block" : "none";
        });
      }
    });
  }
}
           
/* =====================================================
   ORDER HISTORY STYLES
===================================================== */

(function addNooraaOrderStyles() {
  if ($("nooraaOrderStyles")) return;

  const style = document.createElement("style");
  style.id = "nooraaOrderStyles";

  style.textContent = `
    .nooraa-order-card {
      background:#fff;
      border:1px solid #eee6d8;
      border-radius:16px;
      padding:16px;
      margin:12px 0;
      box-shadow:0 5px 20px rgba(40,30,10,.05);
    }
    .nooraa-order-head {
      display:flex;
      align-items:center;
      gap:12px;
      flex-wrap:wrap;
    }
    .nooraa-order-serial {
      width:38px;height:38px;
      display:grid;place-items:center;
      background:#f5eddf;color:#98733c;
      border-radius:12px;font-weight:800;
    }
    .nooraa-order-head small,
    .nooraa-detail-code {
      display:block;color:#888;font-size:12px;margin-top:4px;
    }
    .nooraa-order-status {
      margin-left:auto;padding:6px 10px;
      border-radius:20px;background:#f5eddf;
      color:#80602d;font-size:11px;font-weight:700;
    }
    .nooraa-order-summary {
      display:flex;justify-content:space-between;
      padding:14px 0;margin-top:10px;
      border-top:1px solid #eee;
    }
    .nooraa-details-btn,
    .nooraa-cancel-request button {
      width:100%;padding:12px;border:0;
      border-radius:10px;background:#a98245;
      color:white;font-weight:700;cursor:pointer;
    }
    .nooraa-details-overlay {
      position:fixed;inset:0;z-index:99999;
      background:rgba(0,0,0,.55);
      display:flex;justify-content:center;align-items:center;
      padding:12px;
    }
    .nooraa-details-panel {
      background:#fffdf9;width:100%;max-width:560px;
      max-height:92vh;overflow:auto;
      border-radius:18px;padding:22px;
      position:relative;color:#29251f;
    }
    .nooraa-close-details {
      position:absolute;right:14px;top:10px;
      border:0;background:transparent;font-size:30px;
      cursor:pointer;color:#555;
    }
    .nooraa-detail-product {
      display:flex;gap:13px;padding:12px 0;
      border-bottom:1px solid #eee;
    }
    .nooraa-detail-product img {
      width:76px;height:88px;object-fit:cover;
      border-radius:10px;background:#f4f0e9;
    }
    .nooraa-detail-product p {margin:5px 0;color:#777;font-size:13px}
    .nooraa-detail-info {
      background:#f8f5ef;padding:12px;
      border-radius:12px;margin:15px 0;
    }
    .nooraa-detail-info p {
      display:flex;justify-content:space-between;
      gap:12px;font-size:13px;margin:9px 0;
    }
    .nooraa-detail-info strong {text-align:right}
    .nooraa-timeline {border-left:2px solid #e7dcc8;margin:15px 0 20px 8px;padding-left:18px}
    .nooraa-timeline-item {position:relative;padding:0 0 20px}
    .nooraa-timeline-dot {
      position:absolute;left:-25px;top:3px;
      width:12px;height:12px;border-radius:50%;
      background:#ddd;border:2px solid white;
      box-shadow:0 0 0 1px #ddd;
    }
    .nooraa-timeline-item.completed .nooraa-timeline-dot {
      background:#a98245;box-shadow:0 0 0 1px #a98245;
    }
    .nooraa-timeline-item small,
    .nooraa-history-item small {
      display:block;color:#888;margin-top:5px;font-size:12px;
    }
    .nooraa-history-item {
      padding:10px;border-bottom:1px solid #eee;
    }
    .nooraa-cancel-request {
      margin-top:20px;padding:15px;
      background:#f8f5ef;border-radius:12px;
    }
    .nooraa-cancel-request p {font-size:13px;color:#777}
    .nooraa-cancel-request select,
    .nooraa-cancel-request textarea {
      width:100%;padding:12px;margin:8px 0 12px;
      border:1px solid #ddd;border-radius:9px;
      background:white;font:inherit;
    }
    .nooraa-cancel-request textarea {min-height:85px}
    .nooraa-cancelled-box,
    .nooraa-request-pending,
    .nooraa-request-rejected {
      padding:14px;border-radius:12px;
      background:#f8f5ef;margin-top:16px;
    }
    .nooraa-cancelled-box {
  background:#fff0ed;
  border:1px solid #e8b7aa;
  color:#8c3425;
}

.nooraa-request-pending {
  background:#fff8e8;
  border:1px solid #ead39b;
  color:#80602d;
}

.nooraa-request-rejected {
  background:#fceeee;
  border:1px solid #e8c1c1;
  color:#963c3c;
}
    @media(max-width:480px) {
      .nooraa-details-panel {padding:18px 14px}
      .nooraa-detail-info p {font-size:12px}
    }
  `;

  document.head.appendChild(style);
})();


/* =====================================================
   SAVED ADDRESSES
===================================================== */

function resetAddressForm() {
  $("addressForm")?.reset();

  if ($("addressId")) $("addressId").value = "";

  if ($("addressSubmit")) {
    $("addressSubmit").textContent = "Save Address";
  }

  if ($("addressCancel")) {
    $("addressCancel").classList.add("hidden");
  }
}

async function loadAddresses() {
  if (!$("myAddressesList")) return;

  $("myAddressesList").innerHTML = "<p>Loading addresses...</p>";

  try {
    const data = await api("/api/addresses");
    const addresses = unwrap(data, "addresses");

    $("myAddressesList").innerHTML = addresses.map(address => `
      <article class="dashboard-address">
        <b>${escapeHTML(address.label || "Address")}</b>

        ${Number(address.is_default) ? "<span>Default</span>" : ""}

        <p>${escapeHTML(address.customer_name || "")}</p>
        <p>${escapeHTML(address.phone || "")}</p>
        <p>${escapeHTML(address.district || "")}</p>
        <p>${escapeHTML(address.address || "")}</p>

        <button type="button" data-edit-address="${Number(address.id)}">
          Edit
        </button>

        <button type="button" data-delete-address="${Number(address.id)}">
          Delete
        </button>
      </article>
    `).join("") || "<p>No saved addresses yet.</p>";

    document.querySelectorAll("[data-edit-address]").forEach(button => {
      button.onclick = () => {
        const address = addresses.find(
          item => Number(item.id) === Number(button.dataset.editAddress)
        );

        if (!address) return;

        $("addressId").value = address.id;
        $("addressLabel").value = address.label || "Home";
        $("addressName").value = address.customer_name || "";
        $("addressPhone").value = address.phone || "";
        $("addressDistrict").value = address.district || "";
        $("addressText").value = address.address || "";
        $("addressDefault").checked = Number(address.is_default) === 1;

        if ($("addressSubmit")) {
          $("addressSubmit").textContent = "Update Address";
        }

        $("addressCancel")?.classList.remove("hidden");

        $("addressForm")?.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      };
    });

    
document.querySelectorAll("[data-delete-address]").forEach(button => {
  button.onclick = () => {
    const addressId = Number(button.dataset.deleteAddress);

    if (!Number.isInteger(addressId) || addressId <= 0) return;

    showNooraaPopup({
      title: "Delete Address?",
      message: "আপনি কি নিশ্চিত যে এই ঠিকানাটি মুছে ফেলতে চান?",
      icon: "📍",
      buttons: [
        {
          text: "KEEP ADDRESS",
          onClick: () => closeNooraaPopup()
        },
        {
          text: "DELETE",
          onClick: async () => {
            closeNooraaPopup();

            try {
              await api("/api/addresses/" + addressId, {
                method: "DELETE"
              });

              await loadAddresses();

              showNooraaPopup({
                title: "Address Deleted",
                message: "আপনার ঠিকানাটি সফলভাবে মুছে ফেলা হয়েছে।",
                icon: "✓",
                buttons: [
                  {
                    text: "CONTINUE",
                    onClick: () => closeNooraaPopup()
                  }
                ]
              });

            } catch (error) {
              showNooraaPopup({
                title: "Delete Failed",
                message: error.message,
                icon: "⚠️",
                buttons: [
                  {
                    text: "CLOSE",
                    onClick: () => closeNooraaPopup()
                  }
                ]
              });
            }
          }
        }
      ]
    });
  };
});


  } catch (error) {
    $("myAddressesList").innerHTML =
      `<p>${escapeHTML(error.message)}</p>`;
  }
}

if ($("addressForm")) {
  $("addressForm").onsubmit = async event => {
    event.preventDefault();

    const id = $("addressId").value;

    const body = {
      label: $("addressLabel").value,
      customerName: $("addressName").value.trim(),
      phone: $("addressPhone").value.trim(),
      district: $("addressDistrict").value.trim(),
      address: $("addressText").value.trim(),
      isDefault: $("addressDefault").checked
    };

    try {
      await api(id ? "/api/addresses/" + Number(id) : "/api/addresses", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(body)
      });

      resetAddressForm();
      await loadAddresses();

      showNooraaPopup({
        title: id ? "Address Updated" : "Address Saved",
        message: id
          ? "আপনার ঠিকানা সফলভাবে আপডেট হয়েছে।"
          : "আপনার নতুন ঠিকানা সফলভাবে সংরক্ষণ করা হয়েছে।",
        icon: "📍",
        buttons: [
          {
            text: "CONTINUE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });

    } catch (error) {
      showNooraaPopup({
        title: "Address Failed",
        message: error.message,
        icon: "⚠️",
        buttons: [
          {
            text: "CLOSE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });
    }
  };
}


if ($("addressCancel")) {
  $("addressCancel").onclick = resetAddressForm;
}

/* =====================================================
   WISHLIST - LOAD SAVED IDS
===================================================== */

async function loadWishlistIds() {
  if (!token) {
    wishlistIds.clear();
    renderProducts();
    return;
  }

  try {
    const data = await api("/api/wishlist");
    const items = unwrap(data, "wishlist");

    const ids = items.map(item => {
      const product = item.product || item;

      return Number(
        product.product_id ||
        product.productId ||
        product.id
      );
    }).filter(id => Number.isInteger(id) && id > 0);

    wishlistIds = new Set(ids);

    renderProducts();

  } catch (error) {
    console.error("Wishlist loading error:", error);
  }
}

/* =====================================================
   WISHLIST - HOMEPAGE ADD / REMOVE
===================================================== */


async function toggleWishlist(id) {
  if (!token) {
    showNooraaPopup({
      title: "Login Required",
      message: "Wishlist ব্যবহার করতে প্রথমে আপনার অ্যাকাউন্টে Login করুন।",
      icon: "🔐",
      buttons: [
        {
          text: "LOGIN",
          onClick: () => {
            closeNooraaPopup();
            setAuth("login");
            openModal("authModal");
          }
        }
      ]
    });
    return;
  }

  const product = products.find(item => Number(item.id) === id);

  if (!product) {
    showNooraaPopup({
      title: "Product Not Found",
      message: "এই পণ্যটি খুঁজে পাওয়া যায়নি।",
      icon: "⚠️",
      buttons: [
        {
          text: "CLOSE",
          onClick: () => closeNooraaPopup()
        }
      ]
    });
    return;
  }

  const alreadySaved = wishlistIds.has(id);

  try {
    if (alreadySaved) {
      showNooraaPopup({
        title: "Remove from Wishlist?",
        message: "আপনি কি এই পণ্যটি Wishlist থেকে সরাতে চান?",
        icon: "♡",
        buttons: [
          {
            text: "KEEP",
            onClick: () => closeNooraaPopup()
          },
          {
            text: "REMOVE",
            onClick: async () => {
              closeNooraaPopup();

              try {
                await api("/api/wishlist/" + id, {
                  method: "DELETE"
                });

                wishlistIds.delete(id);
                renderProducts();

                if ($("myWishlistList") && dashboardTab === "wishlist") {
                  await loadWishlist();
                }

                updateDetailWishlistButton();

                showNooraaPopup({
                  title: "Removed Successfully",
                  message: "পণ্যটি আপনার Wishlist থেকে সরানো হয়েছে।",
                  icon: "✓",
                  buttons: [
                    {
                      text: "CONTINUE",
                      onClick: () => closeNooraaPopup()
                    }
                  ]
                });
              } catch (error) {
                toast(error.message);
              }
            }
          }
        ]
      });
      return;
    }

    await api("/api/wishlist", {
      method: "POST",
      body: JSON.stringify({ productId: id })
    });

    wishlistIds.add(id);
    renderProducts();

    if ($("myWishlistList") && dashboardTab === "wishlist") {
      await loadWishlist();
    }

    updateDetailWishlistButton();

    showNooraaPopup({
      title: "Added to Wishlist",
      message: "পণ্যটি সফলভাবে আপনার Wishlist-এ যোগ হয়েছে।",
      icon: "♥",
      buttons: [
        {
          text: "CONTINUE SHOPPING",
          onClick: () => closeNooraaPopup()
        }
      ]
    });

  } catch (error) {
    toast(error.message);
  }
}


/* =====================================================
   DASHBOARD WISHLIST
===================================================== */

async function loadWishlist() {
  if (!$("myWishlistList")) return;

  $("myWishlistList").innerHTML = "<p>Loading wishlist...</p>";

  try {
    const data = await api("/api/wishlist");
    const items = unwrap(data, "wishlist");

    wishlistIds = new Set(
      items.map(item => {
        const product = item.product || item;

        return Number(
          product.product_id ||
          product.productId ||
          product.id
        );
      }).filter(id => Number.isInteger(id) && id > 0)
    );

    $("myWishlistList").innerHTML = items.map(item => {
      const product = item.product || item;

      const id = Number(
        product.product_id ||
        product.productId ||
        product.id
      );

      return `
        <article class="dashboard-wishlist-item">
          <img
            src="${escapeHTML(getProductImages(product)[0])}"
            alt=""
          >

          <div>
            <b>${escapeHTML(
              t(
                product.name_en || product.product_name,
                product.name_bn
              )
            )}</b>

            <p>${money(product.price)}</p>

            <button type="button" data-wishlist-remove="${id}">
              Remove
            </button>

            <button type="button" data-wishlist-add="${id}">
              Add to Bag
            </button>
          </div>
        </article>
      `;
    }).join("") || "<p>Your wishlist is empty.</p>";

    renderProducts();

    document.querySelectorAll("[data-wishlist-remove]").forEach(button => {
      button.onclick = async () => {
        try {
          const id = Number(button.dataset.wishlistRemove);

          await api("/api/wishlist/" + id, {
            method: "DELETE"
          });

          wishlistIds.delete(id);

          toast("Removed from wishlist");

          await loadWishlist();

        } catch (error) {
          toast(error.message);
        }
      };
    });

    document.querySelectorAll("[data-wishlist-add]").forEach(button => {
      button.onclick = () => {
        openProductLightbox(Number(button.dataset.wishlistAdd));
      };
    });

  } catch (error) {
    $("myWishlistList").innerHTML =
      `<p>${escapeHTML(error.message)}</p>`;
  }
}

/* =====================================================
   CHANGE PASSWORD
===================================================== */


if ($("passwordForm")) {
  $("passwordForm").onsubmit = async event => {
    event.preventDefault();

    const currentPassword = $("currentPassword").value;
    const newPassword = $("newPassword").value;
    const confirmPassword = $("confirmPassword").value;

    if (newPassword.length < 8) {
      showNooraaPopup({
        title: "Invalid Password",
        message: "নতুন Password কমপক্ষে ৮ অক্ষরের হতে হবে।",
        icon: "⚠️",
        buttons: [
          {
            text: "CLOSE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      showNooraaPopup({
        title: "Password Mismatch",
        message: "নতুন Password এবং Confirm Password মিলছে না।",
        icon: "⚠️",
        buttons: [
          {
            text: "TRY AGAIN",
            onClick: () => closeNooraaPopup()
          }
        ]
      });
      return;
    }

    try {
      await api("/api/password", {
        method: "PATCH",
        body: JSON.stringify({
          currentPassword,
          newPassword
        })
      });

      $("passwordForm").reset();

      $("passwordMessage").textContent =
        "Password changed successfully.";

      showNooraaPopup({
        title: "Password Changed",
        message: "আপনার Password সফলভাবে পরিবর্তন করা হয়েছে।",
        icon: "🔒",
        buttons: [
          {
            text: "CONTINUE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });

    } catch (error) {
      showNooraaPopup({
        title: "Password Change Failed",
        message: error.message,
        icon: "⚠️",
        buttons: [
          {
            text: "CLOSE",
            onClick: () => closeNooraaPopup()
          }
        ]
      });
    }
  };
}


/* =====================================================
   LOGOUT
===================================================== */

if ($("dashboardLogout")) {
  $("dashboardLogout").onclick = () => {
    if (!confirm("আপনি কি Logout করতে চান?")) return;

    token = null;
    currentUser = null;
    wishlistIds.clear();

    localStorage.removeItem("nooraa-token");

    closeModal("dashboardModal");

    updateAccountButton();
    renderProducts();

    toast("You have logged out");
  };
}

/* =====================================================
   RESTORE LOGIN SESSION
===================================================== */

async function restoreSession() {
  if (!token) {
    updateAccountButton();
    return;
  }

  try {
    const data = await api("/api/me");

    currentUser = data.user || data;

    if (currentUser.role === "admin") {
      window.location.href = "/admin.html";
      return;
    }

    updateAccountButton();

    await loadWishlistIds();

  } catch (error) {
    token = null;
    currentUser = null;
    wishlistIds.clear();

    localStorage.removeItem("nooraa-token");

    updateAccountButton();
    renderProducts();
  }
}

/* =====================================================
   START WEBSITE
===================================================== */

saveCart();
renderCart();
updateAccountButton();

async function startWebsite() {
  await load();
  await restoreSession();
  renderProducts();
}

startWebsite();

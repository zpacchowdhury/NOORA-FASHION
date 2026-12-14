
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

/* BASIC HELPER */

const $ = id => document.getElementById(id);

const money = n =>
  "৳" + Number(n || 0).toLocaleString("en-BD", {
    maximumFractionDigits: 0
  });

const imgFallback =
  "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=700";

/* =====================================================
   PRODUCT GALLERY: FULLSCREEN ZOOM + SWIPE + ANIMATION
===================================================== */

/* GALLERY CSS */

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
      padding: 20px;
      background: rgba(12, 11, 10, .96);
      opacity: 0;
      visibility: hidden;
      transition: opacity .25s ease, visibility .25s ease;
      touch-action: pan-y;
    }

    .nooraa-lightbox.open {
      opacity: 1;
      visibility: visible;
    }

    .nooraa-lightbox-content {
      position: relative;
      width: 100%;
      max-width: 950px;
      height: 100%;
      max-height: 90vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .nooraa-lightbox-image {
      display: block;
      max-width: 100%;
      max-height: 85vh;
      width: auto;
      height: auto;
      object-fit: contain;
      border-radius: 5px;
      user-select: none;
      -webkit-user-drag: none;
      animation: nooraaZoomIn .28s ease;
    }

    @keyframes nooraaZoomIn {
      from {
        opacity: 0;
        transform: scale(.94);
      }
      to {
        opacity: 1;
        transform: scale(1);
      }
    }

    .nooraa-lightbox-close,
    .nooraa-lightbox-prev,
    .nooraa-lightbox-next {
      position: absolute;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 1px solid rgba(255,255,255,.35);
      border-radius: 50%;
      background: rgba(255,255,255,.13);
      color: #fff;
      cursor: pointer;
      transition: background .2s ease, transform .2s ease;
      -webkit-tap-highlight-color: transparent;
    }

    .nooraa-lightbox-close:hover,
    .nooraa-lightbox-prev:hover,
    .nooraa-lightbox-next:hover {
      background: rgba(255,255,255,.3);
      transform: scale(1.08);
    }

    .nooraa-lightbox-close {
      top: 12px;
      right: 12px;
      width: 44px;
      height: 44px;
      font-size: 29px;
      line-height: 1;
    }

    .nooraa-lightbox-prev,
    .nooraa-lightbox-next {
      top: 50%;
      width: 46px;
      height: 46px;
      font-size: 30px;
      transform: translateY(-50%);
    }

    .nooraa-lightbox-prev {
      left: 10px;
    }

    .nooraa-lightbox-next {
      right: 10px;
    }

    .nooraa-lightbox-prev:hover,
    .nooraa-lightbox-next:hover {
      transform: translateY(-50%) scale(1.08);
    }

    .nooraa-lightbox-count {
      position: absolute;
      bottom: 8px;
      left: 50%;
      transform: translateX(-50%);
      padding: 7px 14px;
      border-radius: 20px;
      background: rgba(0,0,0,.55);
      color: white;
      font-size: 13px;
      letter-spacing: 1px;
    }

    @media (max-width: 600px) {
      .nooraa-lightbox {
        padding: 10px;
      }

      .nooraa-lightbox-content {
        max-height: 92vh;
      }

      .nooraa-lightbox-image {
        max-height: 78vh;
        max-width: 94vw;
      }

      .nooraa-lightbox-prev,
      .nooraa-lightbox-next {
        width: 39px;
        height: 39px;
        font-size: 25px;
        background: rgba(0,0,0,.35);
      }

      .nooraa-lightbox-prev {
        left: 3px;
      }

      .nooraa-lightbox-next {
        right: 3px;
      }

      .nooraa-lightbox-close {
        top: 5px;
        right: 5px;
        width: 40px;
        height: 40px;
      }
    }
  `;

  document.head.appendChild(style);
})();

/* CREATE LIGHTBOX HTML */

(function createGalleryLightbox() {
  if ($("nooraaLightbox")) return;

  const lightbox = document.createElement("div");

  lightbox.id = "nooraaLightbox";
  lightbox.className = "nooraa-lightbox";
  lightbox.setAttribute("role", "dialog");
  lightbox.setAttribute("aria-modal", "true");
  lightbox.setAttribute("aria-label", "Product image viewer");

  lightbox.innerHTML = `
    <div class="nooraa-lightbox-content">

      <button
        type="button"
        class="nooraa-lightbox-close"
        data-lightbox-close
        aria-label="Close image viewer"
      >×</button>

      <button
        type="button"
        class="nooraa-lightbox-prev"
        data-lightbox-prev
        aria-label="Previous image"
      >‹</button>

      <img
        id="nooraaLightboxImage"
        class="nooraa-lightbox-image"
        src=""
        alt="Product image"
      >

      <button
        type="button"
        class="nooraa-lightbox-next"
        data-lightbox-next
        aria-label="Next image"
      >›</button>

      <div
        id="nooraaLightboxCount"
        class="nooraa-lightbox-count"
      >1 / 1</div>

    </div>
  `;

  document.body.appendChild(lightbox);
})();

/* LIGHTBOX STATE */

let lightboxProductId = null;
let lightboxIndex = 0;
let lightboxTouchStartX = 0;
let lightboxTouchStartY = 0;

/* SHOW LIGHTBOX IMAGE */

function showLightboxImage() {
  const product = products.find(
    item => Number(item.id) === Number(lightboxProductId)
  );

  if (!product) return;

  const images = getProductImages(product);

  if (!images.length) return;

  lightboxIndex =
    (lightboxIndex + images.length) % images.length;

  const image = $("nooraaLightboxImage");
  const count = $("nooraaLightboxCount");

  if (image) {
    image.style.animation = "none";
    image.src = images[lightboxIndex];

    image.alt =
      product.name_en ||
      product.name_bn ||
      "Product image";

    image.onload = () => {
      image.style.animation = "";
    };

    image.onerror = () => {
      image.src = imgFallback;
    };
  }

  if (count) {
    count.textContent =
      (lightboxIndex + 1) + " / " + images.length;
  }

  const prev = document.querySelector("[data-lightbox-prev]");
  const next = document.querySelector("[data-lightbox-next]");

  if (prev) prev.style.display = images.length > 1 ? "flex" : "none";
  if (next) next.style.display = images.length > 1 ? "flex" : "none";
}

/* OPEN LIGHTBOX */

function openProductLightbox(productId) {
  const product = products.find(
    item => Number(item.id) === Number(productId)
  );

  if (!product) return;

  lightboxProductId = Number(productId);
  lightboxIndex = galleryIndexes.get(lightboxProductId) || 0;

  showLightboxImage();

  $("nooraaLightbox")?.classList.add("open");
  document.body.style.overflow = "hidden";
}

/* CLOSE LIGHTBOX */

function closeProductLightbox() {
  $("nooraaLightbox")?.classList.remove("open");
  document.body.style.overflow = "";

  lightboxProductId = null;
}

/* CHANGE LIGHTBOX IMAGE */

function moveLightboxImage(direction) {
  if (lightboxProductId === null) return;

  const product = products.find(
    item => Number(item.id) === Number(lightboxProductId)
  );

  if (!product) return;

  const images = getProductImages(product);

  if (images.length <= 1) return;

  lightboxIndex =
    (lightboxIndex + direction + images.length) % images.length;

  galleryIndexes.set(lightboxProductId, lightboxIndex);

  showLightboxImage();

  /* Also update the homepage gallery */

  const mainImage = document.querySelector(
    `[data-gallery-image="${lightboxProductId}"]`
  );

  if (mainImage) {
    mainImage.src = images[lightboxIndex];
  }

  document.querySelectorAll(
    `[data-gallery-thumb="${lightboxProductId}"]`
  ).forEach(button => {
    const active =
      Number(button.dataset.imageIndex) === lightboxIndex;

    button.style.borderColor = active ? "#b99a62" : "#ddd";
  });
}

/* LIGHTBOX BUTTON EVENTS */

(function setupLightboxEvents() {
  const lightbox = $("nooraaLightbox");

  if (!lightbox) return;

  lightbox.addEventListener("click", event => {
    if (
      event.target === lightbox ||
      event.target.closest("[data-lightbox-close]")
    ) {
      closeProductLightbox();
      return;
    }

    if (event.target.closest("[data-lightbox-prev]")) {
      moveLightboxImage(-1);
      return;
    }

    if (event.target.closest("[data-lightbox-next]")) {
      moveLightboxImage(1);
    }
  });

  /* MOBILE SWIPE */

  lightbox.addEventListener("touchstart", event => {
    if (!lightbox.classList.contains("open")) return;

    const touch = event.touches[0];

    lightboxTouchStartX = touch.clientX;
    lightboxTouchStartY = touch.clientY;

  }, { passive: true });

  lightbox.addEventListener("touchend", event => {
    if (!lightbox.classList.contains("open")) return;

    const touch = event.changedTouches[0];

    const differenceX =
      touch.clientX - lightboxTouchStartX;

    const differenceY =
      touch.clientY - lightboxTouchStartY;

    /* Only horizontal swipe */

    if (
      Math.abs(differenceX) > 50 &&
      Math.abs(differenceX) > Math.abs(differenceY) * 1.2
    ) {
      if (differenceX < 0) {
        moveLightboxImage(1);
      } else {
        moveLightboxImage(-1);
      }
    }

  }, { passive: true });
})();

/* KEYBOARD CONTROLS */

document.addEventListener("keydown", event => {
  const lightbox = $("nooraaLightbox");

  if (!lightbox?.classList.contains("open")) return;

  if (event.key === "Escape") {
    closeProductLightbox();
  }

  if (event.key === "ArrowRight") {
    moveLightboxImage(1);
  }

  if (event.key === "ArrowLeft") {
    moveLightboxImage(-1);
  }
});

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
   HELPERS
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

function updateAccountButton() {
  if (!$("accountBtn")) return;

  $("accountBtn").textContent = currentUser
    ? (lang === "bn" ? "আমার অ্যাকাউন্ট" : "My account")
    : (lang === "bn" ? "লগইন" : "Login");
}

/* =====================================================
   PRODUCT GALLERY IMAGES
===================================================== */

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

  /* ADD TO CART */

  document.querySelectorAll("[data-add]").forEach(button => {
    button.onclick = () => addCart(Number(button.dataset.add));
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

  /* MAIN IMAGE CLICK = FULLSCREEN ZOOM */

  document.querySelectorAll("[data-gallery-zoom]").forEach(image => {
    image.onclick = () => {
      openProductLightbox(Number(image.dataset.galleryZoom));
    };
  });
}

/* =====================================================
   ADD TO CART
===================================================== */

function addCart(id) {
  const product = products.find(item => Number(item.id) === id);

  if (!product || Number(product.stock) < 1) {
    return toast("পণ্যটি স্টকে নেই");
  }

  const item = cart.find(row => Number(row.productId) === id);

  if (item) {
    item.quantity = Math.min(
      Number(item.quantity) + 1,
      Number(product.stock)
    );
  } else {
    cart.push({ productId: id, quantity: 1 });
  }

  saveCart();
  renderCart();
  toast("Added to your bag");
}

/* =====================================================
   SHOPPING CART
===================================================== */

function renderCart() {
  if (!$("cartItems")) return;

  $("cartItems").innerHTML = cart.map(item => {
    const product = products.find(
      p => Number(p.id) === Number(item.productId)
    );

    if (!product) return "";

    return `
      <div class="cart-row">
        <img src="${escapeHTML(getProductImages(product)[0])}" alt="">

        <div>
          <b>${escapeHTML(t(product.name_en, product.name_bn))}</b>
          <p>${money(product.price)} × ${Number(item.quantity)}</p>
          <button data-remove="${Number(product.id)}">Remove</button>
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
      const id = Number(button.dataset.remove);

      cart = cart.filter(item => Number(item.productId) !== id);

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

      alert(
        "ধন্যবাদ! আপনার Order ID: " +
        result.orderCode +
        " | মোট: " + money(result.total)
      );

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

      toast("Profile updated");

    } catch (error) {
      if ($("profileMessage")) {
        $("profileMessage").textContent = error.message;
      }
    }
  };
}

/* =====================================================
   MY ORDERS WITH TRACKING + CUSTOMER CANCELLATION
===================================================== */

async function loadMyOrders() {
  if (!$("myOrdersList")) return;

  $("myOrdersList").innerHTML = "<p>Loading orders...</p>";

  try {
    const data = await api("/api/my-orders");
    const orders = unwrap(data, "orders");

    if (!orders.length) {
      $("myOrdersList").innerHTML =
        "<p>You have not placed any orders yet.</p>";
      return;
    }

    const steps = [
      { key: "pending", label: "Order Placed" },
      { key: "confirmed", label: "Confirmed" },
      { key: "shipped", label: "Shipped" },
      { key: "delivered", label: "Delivered" }
    ];

    const statusRank = {
      pending: 0,
      confirmed: 1,
      shipped: 2,
      delivered: 3
    };

    $("myOrdersList").innerHTML = orders.map(order => {
      const items = Array.isArray(order.items) ? order.items : [];
      const status = String(order.status || "pending").toLowerCase();
      const cancelled = status === "cancelled";
      const pending = status === "pending";
      const currentRank = statusRank[status] ?? 0;

      const tracking = cancelled
        ? `<div class="tracking-cancelled">✕ Order Cancelled</div>`
        : `
          <div class="order-tracking">
            <div class="tracking-line">
              <div class="tracking-progress"
                   style="width:${(currentRank / 3) * 100}%"></div>
            </div>

            <div class="tracking-steps">
              ${steps.map((step, index) => `
                <div class="tracking-step ${index <= currentRank ? "completed" : ""}">
                  <span class="tracking-dot">
                    ${index <= currentRank ? "✓" : index + 1}
                  </span>
                  <small>${step.label}</small>
                </div>
              `).join("")}
            </div>
          </div>
        `;

      return `
        <article class="dashboard-order">

          <h4>Order ${escapeHTML(order.order_code || order.id)}</h4>

          <p>
            Status:
            <b class="${cancelled ? "status-cancelled" : ""}">
              ${escapeHTML(status.toUpperCase())}
            </b>
          </p>

          ${tracking}

          <p>Date: ${escapeHTML(order.created_at || "")}</p>

          <div class="order-products">
            ${items.map(item => `
              <p>
                ${escapeHTML(item.product_name || item.name || "Product")}
                × ${Number(item.quantity || 1)}
                — ${money(item.unit_price || item.price)}
              </p>
            `).join("") || "<p>Order item details unavailable.</p>"}
          </div>

          <p><b>Total: ${money(order.total)}</b></p>

          ${order.address
            ? `<p>Address: ${escapeHTML(order.address)}</p>`
            : ""}

          ${pending ? `
            <button
              type="button"
              class="cancel-order-btn"
              data-cancel-order="${Number(order.id)}"
            >
              Cancel Order
            </button>
          ` : ""}

        </article>
      `;
    }).join("");

    document.querySelectorAll("[data-cancel-order]").forEach(button => {
      button.onclick = async () => {
        const orderId = Number(button.dataset.cancelOrder);

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
          return toast("Invalid Order ID");
        }

        if (!confirm(
          "আপনি কি নিশ্চিত যে এই অর্ডারটি Cancel করতে চান?"
        )) {
          return;
        }

        button.disabled = true;
        button.textContent = "Cancelling...";

        try {
          const result = await api(
            "/api/my-orders/" + orderId + "/cancel",
            {
              method: "PATCH"
            }
          );

          toast(result.message || "Order cancelled successfully");

          await loadMyOrders();

        } catch (error) {
          toast(error.message);

          button.disabled = false;
          button.textContent = "Cancel Order";
        }
      };
    });

  } catch (error) {
    $("myOrdersList").innerHTML =
      `<p>${escapeHTML(error.message)}</p>`;
  }
}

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
      button.onclick = async () => {
        if (!confirm("আপনি কি এই ঠিকানাটি মুছে ফেলতে চান?")) return;

        try {
          await api("/api/addresses/" + Number(button.dataset.deleteAddress), {
            method: "DELETE"
          });

          toast("Address deleted");
          loadAddresses();

        } catch (error) {
          toast(error.message);
        }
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

      if ($("addressMessage")) {
        $("addressMessage").textContent = "Address saved successfully.";
      }

      resetAddressForm();
      loadAddresses();
      toast("Address saved");

    } catch (error) {
      if ($("addressMessage")) {
        $("addressMessage").textContent = error.message;
      }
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
    setAuth("login");
    openModal("authModal");
    toast("Wishlist ব্যবহার করতে Login করুন");
    return;
  }

  const product = products.find(item => Number(item.id) === id);

  if (!product) {
    return toast("Product not found");
  }

  const alreadySaved = wishlistIds.has(id);

  try {
    if (alreadySaved) {
      await api("/api/wishlist/" + id, {
        method: "DELETE"
      });

      wishlistIds.delete(id);
      toast("Removed from wishlist");

    } else {
      await api("/api/wishlist", {
        method: "POST",
        body: JSON.stringify({ productId: id })
      });

      wishlistIds.add(id);
      toast("Added to wishlist ❤️");
    }

    renderProducts();

    if ($("myWishlistList") && dashboardTab === "wishlist") {
      await loadWishlist();
    }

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
        addCart(Number(button.dataset.wishlistAdd));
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
      $("passwordMessage").textContent =
        "নতুন Password কমপক্ষে ৮ অক্ষরের হতে হবে।";
      return;
    }

    if (newPassword !== confirmPassword) {
      $("passwordMessage").textContent =
        "নতুন Password এবং Confirm Password মিলছে না।";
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

      toast("Password updated");

    } catch (error) {
      $("passwordMessage").textContent = error.message;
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

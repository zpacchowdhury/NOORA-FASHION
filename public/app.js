
/* =========================================
   NOORAA E-COMMERCE WEBSITE
   PART 1 OF 5 — BASIC SETUP & HELPERS
========================================= */

const API_BASE = "";

let products = [];
let categories = [];

let cart = JSON.parse(
  localStorage.getItem("nooraa-cart") || "[]"
);

let token = localStorage.getItem("nooraa-token");
let currentUser = null;

let authMode = "login";
let lang = "en";
let dashboardTab = "profile";

let wishlistIds = new Set();
let galleryIndexes = {};

/* =========================================
   BASIC SELECTOR
========================================= */

const $ = id => document.getElementById(id);

/* =========================================
   PRICE FORMAT
========================================= */

const money = amount => {
  const value = Number(amount || 0);

  return new Intl.NumberFormat("en-BD", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value) + " BDT";
};

/* =========================================
   IMAGE FALLBACK
========================================= */

const imgFallback =
  "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=900";

/* =========================================
   TOAST NOTIFICATION
========================================= */

function toast(message, type = "success") {
  let box = document.getElementById("nooraa-toast");

  if (!box) {
    box = document.createElement("div");
    box.id = "nooraa-toast";

    Object.assign(box.style, {
      position: "fixed",
      bottom: "25px",
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: "99999",
      padding: "13px 22px",
      borderRadius: "12px",
      color: "#fff",
      fontSize: "14px",
      fontWeight: "600",
      boxShadow: "0 8px 25px rgba(0,0,0,.18)",
      maxWidth: "90%",
      textAlign: "center",
      display: "none"
    });

    document.body.appendChild(box);
  }

  box.style.background =
    type === "error" ? "#a83232" :
    type === "warning" ? "#98712b" :
    "#25231f";

  box.textContent = message;
  box.style.display = "block";

  clearTimeout(box._timer);

  box._timer = setTimeout(() => {
    box.style.display = "none";
  }, 3000);
}

/* =========================================
   API REQUEST FUNCTION
========================================= */

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(
    API_BASE + path,
    {
      ...options,
      headers
    }
  );

  let data = {};

  try {
    data = await response.json();
  } catch (error) {
    data = {};
  }

  if (!response.ok) {
    throw new Error(
      data.error ||
      data.message ||
      "Something went wrong. Please try again."
    );
  }

  return data;
}

/* =========================================
   API RESPONSE HELPER
========================================= */

function unwrap(data) {
  if (Array.isArray(data)) return data;

  if (Array.isArray(data?.data)) {
    return data.data;
  }

  if (Array.isArray(data?.products)) {
    return data.products;
  }

  if (Array.isArray(data?.categories)) {
    return data.categories;
  }

  return [];
}

/* =========================================
   PRODUCT IMAGE GALLERY HELPER
========================================= */

function getProductImages(product) {
  if (!product) return [imgFallback];

  let images = [];

  if (Array.isArray(product.images)) {
    images = product.images;
  } else if (typeof product.images_json === "string") {
    try {
      images = JSON.parse(product.images_json);
    } catch (error) {
      images = [];
    }
  }

  if (!Array.isArray(images)) {
    images = [];
  }

  if (
    images.length === 0 &&
    product.image_url
  ) {
    images = [product.image_url];
  }

  images = images.filter(url =>
    typeof url === "string" &&
    /^https?:\/\//i.test(url)
  );

  return images.length ? images : [imgFallback];
}

/* =========================================
   DATE FORMAT HELPER
========================================= */

function formatDate(dateValue) {
  if (!dateValue) return "—";

  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return String(dateValue);
  }

  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

/* =========================================
   SAFE TEXT HELPER
========================================= */

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[character]
  );
}

/* =========================================
   LOCAL STORAGE HELPERS
========================================= */

function saveCart() {
  localStorage.setItem(
    "nooraa-cart",
    JSON.stringify(cart)
  );
}

function saveToken(value) {
  token = value || "";

  if (token) {
    localStorage.setItem("nooraa-token", token);
  } else {
    localStorage.removeItem("nooraa-token");
  }
}

/* =========================================
   END OF PART 1
   PART 2 WILL CONTINUE FROM HERE
========================================= */

/* =========================================
   PART 2 OF 5
   PRODUCT GALLERY, DETAILS, CART & CHECKOUT
========================================= */

/* =========================================
   PRODUCT GALLERY
========================================= */

function changeGalleryImage(productId, direction) {
  const product = products.find(
    p => String(p.id) === String(productId)
  );

  if (!product) return;

  const images = getProductImages(product);
  let index = galleryIndexes[productId] || 0;

  index += direction;

  if (index < 0) index = images.length - 1;
  if (index >= images.length) index = 0;

  galleryIndexes[productId] = index;

  const mainImage = document.getElementById(
    `gallery-main-${productId}`
  );

  if (mainImage) {
    mainImage.src = images[index];
  }

  document.querySelectorAll(
    `[data-gallery-thumb="${productId}"]`
  ).forEach((thumb, i) => {
    thumb.classList.toggle("active", i === index);
  });
}

function selectGalleryImage(productId, index) {
  const product = products.find(
    p => String(p.id) === String(productId)
  );

  if (!product) return;

  const images = getProductImages(product);

  if (index < 0 || index >= images.length) return;

  galleryIndexes[productId] = index;

  const mainImage = document.getElementById(
    `gallery-main-${productId}`
  );

  if (mainImage) {
    mainImage.src = images[index];
  }

  document.querySelectorAll(
    `[data-gallery-thumb="${productId}"]`
  ).forEach((thumb, i) => {
    thumb.classList.toggle("active", i === index);
  });
}

/* =========================================
   PRODUCT DETAILS STATE
========================================= */

let activeProduct = null;
let selectedSize = "";
let selectedColor = "";
let detailQuantity = 1;
let detailImageIndex = 0;

/* =========================================
   PRODUCT DETAILS PANEL
========================================= */

function closeProductDetails() {
  const panel = document.getElementById(
    "nooraa-product-details"
  );

  if (panel) panel.remove();

  activeProduct = null;
}

function openProductDetails(productId) {
  const product = products.find(
    p => String(p.id) === String(productId)
  );

  if (!product) {
    toast("Product not found", "error");
    return;
  }

  activeProduct = product;
  selectedSize = "";
  selectedColor = "";
  detailQuantity = 1;
  detailImageIndex = 0;

  const images = getProductImages(product);

  const sizes = Array.isArray(product.sizes)
    ? product.sizes
    : (() => {
        try {
          return JSON.parse(product.sizes_json || "[]");
        } catch {
          return [];
        }
      })();

  const colors = Array.isArray(product.colors)
    ? product.colors
    : (() => {
        try {
          return JSON.parse(product.colors_json || "[]");
        } catch {
          return [];
        }
      })();

  const sizeHTML = sizes.length
    ? `
      <div class="nooraa-option-group">
        <h4>Choose Size</h4>
        <div class="nooraa-option-list">
          ${sizes.map(size => `
            <button
              class="nooraa-option-btn"
              onclick="selectProductSize('${escapeHTML(size)}',this)"
            >${escapeHTML(size)}</button>
          `).join("")}
        </div>
      </div>
    `
    : "";

  const colorHTML = colors.length
    ? `
      <div class="nooraa-option-group">
        <h4>Choose Color</h4>
        <div class="nooraa-option-list">
          ${colors.map(color => `
            <button
              class="nooraa-option-btn"
              onclick="selectProductColor('${escapeHTML(color)}',this)"
            >${escapeHTML(color)}</button>
          `).join("")}
        </div>
      </div>
    `
    : "";

  const panel = document.createElement("div");

  panel.id = "nooraa-product-details";

  panel.innerHTML = `
    <div class="nooraa-detail-overlay"
         onclick="closeProductDetails()"></div>

    <div class="nooraa-detail-content">

      <button class="nooraa-detail-close"
              onclick="closeProductDetails()">×</button>

      <div class="nooraa-detail-gallery">

        <img
          id="nooraa-detail-main-image"
          src="${escapeHTML(images[0])}"
          alt="${escapeHTML(product.name_en || "Product")}"
        >

        <button class="nooraa-gallery-prev"
          onclick="changeDetailImage(-1)">‹</button>

        <button class="nooraa-gallery-next"
          onclick="changeDetailImage(1)">›</button>

        <div class="nooraa-detail-thumbnails">
          ${images.map((image, index) => `
            <img
              src="${escapeHTML(image)}"
              class="${index === 0 ? "active" : ""}"
              onclick="selectDetailImage(${index})"
              alt="Product image ${index + 1}"
            >
          `).join("")}
        </div>
      </div>

      <div class="nooraa-detail-info">

        <p class="nooraa-detail-label">NOORAA COLLECTION</p>

        <h2>${escapeHTML(
          product.name_en || product.name_bn || "Product"
        )}</h2>

        <div class="nooraa-detail-price">
          ${money(product.price)}
        </div>

        <p class="nooraa-detail-description">
          ${escapeHTML(
            product.description_en ||
            product.description_bn ||
            "Premium quality product."
          )}
        </p>

        ${sizeHTML}
        ${colorHTML}

        <div class="nooraa-quantity-control">
          <h4>Quantity</h4>

          <button onclick="changeDetailQuantity(-1)">−</button>

          <span id="nooraa-detail-quantity">1</span>

          <button onclick="changeDetailQuantity(1)">+</button>
        </div>

        <div class="nooraa-detail-actions">

          <button onclick="addDetailProductToCart()">
            ADD TO BASKET
          </button>

          <button onclick="toggleWishlist('${product.id}')">
            ♡ WISHLIST
          </button>

        </div>

      </div>
    </div>
  `;

  document.body.appendChild(panel);
}

function selectProductSize(size, button) {
  selectedSize = size;

  button.parentElement.querySelectorAll("button")
    .forEach(item => item.classList.remove("selected"));

  button.classList.add("selected");
}

function selectProductColor(color, button) {
  selectedColor = color;

  button.parentElement.querySelectorAll("button")
    .forEach(item => item.classList.remove("selected"));

  button.classList.add("selected");
}

function changeDetailQuantity(change) {
  detailQuantity = Math.max(
    1,
    detailQuantity + change
  );

  const display = document.getElementById(
    "nooraa-detail-quantity"
  );

  if (display) display.textContent = detailQuantity;
}

function selectDetailImage(index) {
  if (!activeProduct) return;

  const images = getProductImages(activeProduct);

  if (index < 0 || index >= images.length) return;

  detailImageIndex = index;

  const main = document.getElementById(
    "nooraa-detail-main-image"
  );

  if (main) main.src = images[index];

  document.querySelectorAll(
    ".nooraa-detail-thumbnails img"
  ).forEach((image, i) => {
    image.classList.toggle("active", i === index);
  });
}

function changeDetailImage(direction) {
  if (!activeProduct) return;

  const images = getProductImages(activeProduct);

  let index = detailImageIndex + direction;

  if (index < 0) index = images.length - 1;
  if (index >= images.length) index = 0;

  selectDetailImage(index);
}

/* =========================================
   CART FUNCTIONS
========================================= */

function addToCart(productId, quantity = 1) {
  const product = products.find(
    p => String(p.id) === String(productId)
  );

  if (!product) {
    toast("Product not found", "error");
    return;
  }

  addProductVariantToCart(
    product,
    "",
    "",
    quantity
  );
}

function addProductVariantToCart(
  product,
  size = "",
  color = "",
  quantity = 1
) {
  const stock = Number(product.stock ?? 999999);

  if (stock <= 0) {
    toast("This product is out of stock", "error");
    return;
  }

  const amount = Math.max(1, Number(quantity) || 1);

  const existing = cart.find(item =>
    String(item.product_id) === String(product.id) &&
    (item.selected_size || "") === size &&
    (item.selected_color || "") === color
  );

  if (existing) {
    if (Number(existing.quantity) + amount > stock) {
      toast("Not enough stock available", "warning");
      return;
    }

    existing.quantity = Number(existing.quantity) + amount;
  } else {
    if (amount > stock) {
      toast("Not enough stock available", "warning");
      return;
    }

    cart.push({
      product_id: product.id,
      product_name: product.name_en || product.name_bn,
      price: Number(product.price || 0),
      image_url: getProductImages(product)[0],
      quantity: amount,
      selected_size: size,
      selected_color: color
    });
  }

  saveCart();
  updateCartCount();

  toast("Added to basket successfully");
}

function addDetailProductToCart() {
  if (!activeProduct) return;

  const sizes = Array.isArray(activeProduct.sizes)
    ? activeProduct.sizes
    : (() => {
        try {
          return JSON.parse(activeProduct.sizes_json || "[]");
        } catch {
          return [];
        }
      })();

  const colors = Array.isArray(activeProduct.colors)
    ? activeProduct.colors
    : (() => {
        try {
          return JSON.parse(activeProduct.colors_json || "[]");
        } catch {
          return [];
        }
      })();

  if (sizes.length && !selectedSize) {
    toast("Please select a size", "warning");
    return;
  }

  if (colors.length && !selectedColor) {
    toast("Please select a color", "warning");
    return;
  }

  addProductVariantToCart(
    activeProduct,
    selectedSize,
    selectedColor,
    detailQuantity
  );

  closeProductDetails();
}

function updateCartCount() {
  const count = cart.reduce(
    (sum, item) => sum + Number(item.quantity || 0),
    0
  );

  document.querySelectorAll(
    "#cart-count, .cart-count"
  ).forEach(element => {
    element.textContent = count;
  });
}

function changeCartQuantity(index, change) {
  if (!cart[index]) return;

  const newQuantity =
    Number(cart[index].quantity) + change;

  if (newQuantity <= 0) {
    cart.splice(index, 1);
  } else {
    cart[index].quantity = newQuantity;
  }

  saveCart();
  renderCart();
  updateCartCount();
}

function removeCartItem(index) {
  if (!cart[index]) return;

  cart.splice(index, 1);

  saveCart();
  renderCart();
  updateCartCount();
}

function getCartTotal() {
  return cart.reduce(
    (sum, item) =>
      sum +
      Number(item.price || 0) *
      Number(item.quantity || 0),
    0
  );
}

/* =========================================
   CART DISPLAY
========================================= */

function renderCart() {
  const container =
    $("cart-items") ||
    $("cart-content") ||
    $("cart-list");

  if (!container) return;

  if (!cart.length) {
    container.innerHTML = `
      <div class="nooraa-empty-cart">
        <h3>Your basket is empty</h3>
        <p>Discover something beautiful at NOORAA.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = cart.map((item, index) => `
    <div class="nooraa-cart-item">

      <img
        src="${escapeHTML(item.image_url || imgFallback)}"
        alt="${escapeHTML(item.product_name)}"
      >

      <div class="nooraa-cart-info">

        <h3>${escapeHTML(item.product_name)}</h3>

        <p>${money(item.price)}</p>

        <p>
          ${item.selected_size
            ? "Size: " + escapeHTML(item.selected_size)
            : ""}
          ${item.selected_color
            ? " | Color: " + escapeHTML(item.selected_color)
            : ""}
        </p>

        <div class="nooraa-cart-quantity">
          <button onclick="changeCartQuantity(${index},-1)">−</button>
          <span>${Number(item.quantity)}</span>
          <button onclick="changeCartQuantity(${index},1)">+</button>
        </div>

      </div>

      <button onclick="removeCartItem(${index})">
        Remove
      </button>

    </div>
  `).join("");

  container.innerHTML += `
    <div class="nooraa-cart-total">
      <h3>Total: ${money(getCartTotal())}</h3>
    </div>
  `;
}

/* =========================================
   CHECKOUT
========================================= */

async function submitOrder(event) {
  if (event) event.preventDefault();

  if (!token) {
    toast("Please login before placing an order", "warning");
    return;
  }

  if (!cart.length) {
    toast("Your basket is empty", "warning");
    return;
  }

  const name =
    $("checkout-name")?.value?.trim() ||
    $("customer-name")?.value?.trim() || "";

  const phone =
    $("checkout-phone")?.value?.trim() ||
    $("customer-phone")?.value?.trim() || "";

  const address =
    $("checkout-address")?.value?.trim() ||
    $("customer-address")?.value?.trim() || "";

  const district =
    $("checkout-district")?.value?.trim() ||
    $("customer-district")?.value?.trim() || "";

  const payment =
    document.querySelector(
      'input[name="payment_method"]:checked'
    )?.value ||
    $("payment-method")?.value ||
    "cod";

  if (!name || !phone || !address || !district) {
    toast("Please complete all delivery details", "warning");
    return;
  }

  const orderItems = cart.map(item => ({
    product_id: item.product_id,
    quantity: Number(item.quantity),
    selected_size: item.selected_size || "",
    selected_color: item.selected_color || ""
  }));

  try {
    const result = await api("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        customer_name: name,
        phone,
        address,
        district,
        payment_method: payment,
        items: orderItems
      })
    });

    cart = [];
    saveCart();
    updateCartCount();
    renderCart();

    toast("Your order has been placed successfully");

    if (typeof showOrderSuccess === "function") {
      showOrderSuccess(result);
    } else {
      alert("Order placed successfully!");
    }

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   END OF PART 2
========================================= */

/* =========================================
   PART 3 OF 5
   LOGIN, REGISTER, PROFILE & DASHBOARD
========================================= */

/* =========================================
   AUTH MODE
========================================= */

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";

  const loginForm = $("login-form");
  const registerForm = $("register-form");

  if (loginForm) {
    loginForm.style.display =
      authMode === "login" ? "block" : "none";
  }

  if (registerForm) {
    registerForm.style.display =
      authMode === "register" ? "block" : "none";
  }

  document.querySelectorAll("[data-auth-mode]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.authMode === authMode
    );
  });
}

/* =========================================
   LOGIN
========================================= */

async function login(event) {
  if (event) event.preventDefault();

  const email =
    $("login-email")?.value?.trim() ||
    $("email")?.value?.trim() || "";

  const password =
    $("login-password")?.value ||
    $("password")?.value || "";

  if (!email || !password) {
    toast("Enter your email and password", "warning");
    return;
  }

  try {
    const result = await api("/api/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });

    const newToken =
      result.token ||
      result.accessToken ||
      result.data?.token;

    if (!newToken) {
      throw new Error("Login token was not received");
    }

    saveToken(newToken);

    currentUser =
      result.user ||
      result.data?.user ||
      null;

    await loadCurrentUser();

    toast("Login successful");

    if (typeof closeAuthModal === "function") {
      closeAuthModal();
    }

    if (typeof showPage === "function") {
      showPage("home");
    }

    updateAuthUI();

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   REGISTER
========================================= */

async function register(event) {
  if (event) event.preventDefault();

  const name =
    $("register-name")?.value?.trim() || "";

  const email =
    $("register-email")?.value?.trim() || "";

  const phone =
    $("register-phone")?.value?.trim() || "";

  const password =
    $("register-password")?.value || "";

  if (!name || !email || !password) {
    toast("Please complete the required fields", "warning");
    return;
  }

  if (password.length < 8) {
    toast("Password must be at least 8 characters", "warning");
    return;
  }

  try {
    const result = await api("/api/register", {
      method: "POST",
      body: JSON.stringify({
        name,
        email,
        phone,
        password
      })
    });

    const newToken =
      result.token ||
      result.accessToken ||
      result.data?.token;

    if (newToken) {
      saveToken(newToken);

      currentUser =
        result.user ||
        result.data?.user ||
        null;

      await loadCurrentUser();

      updateAuthUI();

      toast("Account created successfully");

      if (typeof closeAuthModal === "function") {
        closeAuthModal();
      }
    } else {
      toast("Registration successful. Please login.");
      setAuthMode("login");
    }

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   LOAD CURRENT USER
========================================= */

async function loadCurrentUser() {
  if (!token) {
    currentUser = null;
    return null;
  }

  try {
    const result = await api("/api/me");

    currentUser =
      result.user ||
      result.data?.user ||
      result;

    return currentUser;

  } catch (error) {
    currentUser = null;
    saveToken("");
    return null;
  }
}

/* =========================================
   UPDATE AUTH UI
========================================= */

function updateAuthUI() {
  const loggedIn = !!currentUser;

  document.querySelectorAll(".login-button").forEach(button => {
    button.style.display = loggedIn ? "none" : "";
  });

  document.querySelectorAll(".logout-button").forEach(button => {
    button.style.display = loggedIn ? "" : "none";
  });

  document.querySelectorAll(".user-name").forEach(element => {
    element.textContent =
      currentUser?.name ||
      currentUser?.full_name ||
      "Account";
  });

  document.querySelectorAll(".account-button").forEach(button => {
    button.style.display = loggedIn ? "" : "none";
  });
}

/* =========================================
   OPEN AUTH MODAL
========================================= */

function openAuthModal(mode = "login") {
  const modal =
    $("auth-modal") ||
    $("login-modal");

  if (modal) {
    modal.style.display = "flex";
    modal.classList.add("active");
  }

  setAuthMode(mode);
}

function closeAuthModal() {
  const modal =
    $("auth-modal") ||
    $("login-modal");

  if (modal) {
    modal.style.display = "none";
    modal.classList.remove("active");
  }
}

/* =========================================
   CUSTOMER DASHBOARD
========================================= */

function openDashboard(tab = "profile") {
  if (!token || !currentUser) {
    toast("Please login first", "warning");
    openAuthModal("login");
    return;
  }

  dashboardTab = tab;

  const dashboard =
    $("customer-dashboard") ||
    $("dashboard");

  if (dashboard) {
    dashboard.style.display = "block";
    dashboard.classList.add("active");
  }

  renderDashboard();
}

function closeDashboard() {
  const dashboard =
    $("customer-dashboard") ||
    $("dashboard");

  if (dashboard) {
    dashboard.style.display = "none";
    dashboard.classList.remove("active");
  }
}

function switchDashboardTab(tab) {
  dashboardTab = tab;

  document.querySelectorAll("[data-dashboard-tab]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.dashboardTab === tab
    );
  });

  renderDashboard();
}

/* =========================================
   DASHBOARD CONTENT
========================================= */

function renderDashboard() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  if (dashboardTab === "profile") {
    renderCustomerProfile(container);
    return;
  }

  if (dashboardTab === "orders") {
    if (typeof loadMyOrders === "function") {
      loadMyOrders();
    }
    return;
  }

  if (dashboardTab === "addresses") {
    if (typeof loadSavedAddresses === "function") {
      loadSavedAddresses();
    }
    return;
  }

  if (dashboardTab === "wishlist") {
    if (typeof loadWishlist === "function") {
      loadWishlist();
    }
    return;
  }

  if (dashboardTab === "password") {
    renderChangePassword(container);
    return;
  }
}

/* =========================================
   CUSTOMER PROFILE
========================================= */

function renderCustomerProfile(container) {
  const user = currentUser || {};

  container.innerHTML = `
    <div class="nooraa-profile-panel">

      <p class="nooraa-section-label">MY ACCOUNT</p>

      <h2>Personal Information</h2>

      <form onsubmit="updateProfile(event)">

        <label>Full Name</label>

        <input
          id="profile-name"
          type="text"
          value="${escapeHTML(user.name || user.full_name || "")}"
          required
        >

        <label>Email Address</label>

        <input
          type="email"
          value="${escapeHTML(user.email || "")}"
          disabled
        >

        <label>Phone Number</label>

        <input
          id="profile-phone"
          type="tel"
          value="${escapeHTML(user.phone || "")}"
        >

        <button type="submit">
          SAVE CHANGES
        </button>

      </form>

    </div>
  `;
}

/* =========================================
   UPDATE PROFILE
========================================= */

async function updateProfile(event) {
  if (event) event.preventDefault();

  const name = $("profile-name")?.value?.trim() || "";
  const phone = $("profile-phone")?.value?.trim() || "";

  if (!name) {
    toast("Name is required", "warning");
    return;
  }

  try {
    const result = await api("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ name, phone })
    });

    currentUser = {
      ...currentUser,
      ...(result.user || result.data?.user || { name, phone })
    };

    updateAuthUI();

    toast("Profile updated successfully");

    renderDashboard();

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   CHANGE PASSWORD FORM
========================================= */

function renderChangePassword(container) {
  container.innerHTML = `
    <div class="nooraa-profile-panel">

      <p class="nooraa-section-label">SECURITY</p>

      <h2>Change Password</h2>

      <form onsubmit="changePassword(event)">

        <label>Current Password</label>

        <input
          id="current-password"
          type="password"
          required
        >

        <label>New Password</label>

        <input
          id="new-password"
          type="password"
          minlength="8"
          required
        >

        <label>Confirm New Password</label>

        <input
          id="confirm-password"
          type="password"
          minlength="8"
          required
        >

        <button type="submit">
          UPDATE PASSWORD
        </button>

      </form>

    </div>
  `;
}

/* =========================================
   CHANGE PASSWORD
========================================= */

async function changePassword(event) {
  if (event) event.preventDefault();

  const currentPassword =
    $("current-password")?.value || "";

  const newPassword =
    $("new-password")?.value || "";

  const confirmPassword =
    $("confirm-password")?.value || "";

  if (newPassword.length < 8) {
    toast("New password must be at least 8 characters", "warning");
    return;
  }

  if (newPassword !== confirmPassword) {
    toast("New passwords do not match", "warning");
    return;
  }

  try {
    await api("/api/change-password", {
      method: "POST",
      body: JSON.stringify({
        currentPassword,
        newPassword
      })
    });

    toast("Password changed successfully");

    renderDashboard();

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   END OF PART 3
========================================= */

/* =========================================
   PART 4 OF 5
   PREMIUM ORDER HISTORY & CANCELLATION
========================================= */

let myOrders = [];
let activeOrderDetails = null;

/* =========================================
   ORDER STYLE
========================================= */

(function addOrderStyles() {
  if (document.getElementById("nooraa-order-styles")) return;

  const style = document.createElement("style");
  style.id = "nooraa-order-styles";

  style.textContent = `
    .nooraa-order-list {
      display:grid;
      gap:16px;
      width:100%;
    }

    .nooraa-order-card {
      background:#fff;
      border:1px solid #e9e3d8;
      border-radius:16px;
      padding:17px;
      cursor:pointer;
      transition:.25s;
    }

    .nooraa-order-card:hover {
      border-color:#b89a62;
      transform:translateY(-2px);
      box-shadow:0 8px 25px rgba(0,0,0,.06);
    }

    .nooraa-order-top {
      display:flex;
      justify-content:space-between;
      align-items:center;
      gap:12px;
      flex-wrap:wrap;
    }

    .nooraa-order-number {
      color:#a4864e;
      font-weight:700;
      font-size:13px;
    }

    .nooraa-order-status {
      display:inline-block;
      padding:6px 11px;
      border-radius:30px;
      background:#f4f0e8;
      color:#75613c;
      font-size:11px;
      font-weight:700;
      text-transform:uppercase;
    }

    .nooraa-order-middle {
      display:flex;
      gap:13px;
      align-items:center;
      margin-top:15px;
    }

    .nooraa-order-preview {
      width:65px;
      height:70px;
      object-fit:cover;
      border-radius:10px;
      background:#f5f2ec;
    }

    .nooraa-order-summary {
      flex:1;
      min-width:0;
    }

    .nooraa-order-summary h3 {
      margin:0 0 6px;
      font-size:15px;
      color:#292720;
    }

    .nooraa-order-summary p {
      margin:3px 0;
      color:#898477;
      font-size:12px;
    }

    .nooraa-order-bottom {
      display:flex;
      justify-content:space-between;
      gap:10px;
      border-top:1px solid #eee9e0;
      margin-top:15px;
      padding-top:13px;
      align-items:center;
    }

    .nooraa-order-total {
      color:#a4864e;
      font-weight:700;
    }

    .nooraa-order-detail {
      background:#fff;
      border:1px solid #eee8dc;
      border-radius:16px;
      padding:18px;
      width:100%;
    }

    .nooraa-order-back {
      border:0;
      background:#f3efe7;
      padding:10px 15px;
      border-radius:9px;
      cursor:pointer;
      margin-bottom:17px;
    }

    .nooraa-detail-section {
      border-top:1px solid #eee9e0;
      padding:18px 0;
    }

    .nooraa-detail-section h3 {
      font-size:16px;
      margin:0 0 14px;
      color:#292720;
    }

    .nooraa-order-product {
      display:flex;
      gap:12px;
      align-items:center;
      padding:11px 0;
      border-bottom:1px solid #f0ece5;
    }

    .nooraa-order-product img {
      width:66px;
      height:75px;
      border-radius:9px;
      object-fit:cover;
    }

    .nooraa-order-product-info {
      flex:1;
      min-width:0;
    }

    .nooraa-order-product-info h4 {
      margin:0 0 5px;
      font-size:14px;
    }

    .nooraa-order-product-info p {
      margin:4px 0;
      color:#827d72;
      font-size:12px;
    }

    .nooraa-order-price-row {
      display:flex;
      justify-content:space-between;
      gap:10px;
      margin:9px 0;
      font-size:13px;
    }

    .nooraa-order-price-row.total {
      border-top:1px solid #e9e3d8;
      padding-top:12px;
      margin-top:13px;
      font-weight:700;
      color:#a4864e;
      font-size:16px;
    }

    .nooraa-order-address {
      line-height:1.8;
      font-size:13px;
      color:#666154;
    }

    .nooraa-order-timeline {
      position:relative;
      padding-left:24px;
    }

    .nooraa-timeline-item {
      position:relative;
      padding:0 0 22px 17px;
      border-left:2px solid #e6dfd2;
    }

    .nooraa-timeline-item:last-child {
      border-left-color:transparent;
      padding-bottom:0;
    }

    .nooraa-timeline-item:before {
      content:"";
      position:absolute;
      width:11px;
      height:11px;
      border-radius:50%;
      background:#d6c7a7;
      left:-7px;
      top:3px;
      border:2px solid #fff;
      box-shadow:0 0 0 1px #d6c7a7;
    }

    .nooraa-timeline-item.done:before {
      background:#a4864e;
      box-shadow:0 0 0 1px #a4864e;
    }

    .nooraa-timeline-item h4 {
      margin:0 0 5px;
      font-size:13px;
    }

    .nooraa-timeline-item p {
      margin:0;
      color:#8a8376;
      font-size:11px;
    }

    .nooraa-cancel-box {
      background:#faf8f3;
      border:1px solid #e9e2d5;
      padding:16px;
      border-radius:12px;
    }

    .nooraa-cancel-box select,
    .nooraa-cancel-box textarea {
      display:block;
      width:100%;
      margin:10px 0;
      padding:12px;
      border:1px solid #ddd5c7;
      border-radius:9px;
      background:#fff;
      font:inherit;
    }

    .nooraa-cancel-box textarea {
      min-height:85px;
      resize:vertical;
    }

    .nooraa-cancel-box button {
      background:#a4864e;
      color:#fff;
      border:0;
      border-radius:9px;
      padding:12px 18px;
      font-weight:700;
      cursor:pointer;
    }

    .nooraa-request-status {
      background:#f4f0e8;
      border-radius:10px;
      padding:13px;
      font-size:13px;
      line-height:1.7;
    }

    .nooraa-order-empty {
      padding:35px 15px;
      text-align:center;
      background:#fff;
      border:1px solid #eee8dc;
      border-radius:14px;
    }

    @media(max-width:600px) {
      .nooraa-order-detail {
        padding:13px;
      }

      .nooraa-order-card {
        padding:13px;
      }

      .nooraa-order-product img {
        width:58px;
        height:66px;
      }
    }
  `;

  document.head.appendChild(style);
})();

/* =========================================
   DATE & STATUS HELPERS
========================================= */

function nooraaFormatDate(value) {
  if (!value) return "Not available";

  return formatDate(value);
}

function nooraaStatusLabel(status) {
  const labels = {
    pending: "Order Placed",
    confirmed: "Confirmed",
    shipped: "Shipped",
    delivered: "Delivered",
    cancelled: "Cancelled"
  };

  return labels[String(status || "").toLowerCase()] ||
    String(status || "Pending");
}

function nooraaGetOrderHistory(order) {
  return order.history ||
    order.status_history ||
    order.tracking_history ||
    [];
}

/* =========================================
   LOAD CUSTOMER ORDERS
========================================= */

async function loadMyOrders() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  container.innerHTML = `
    <div class="nooraa-order-empty">
      Loading your orders...
    </div>
  `;

  try {
    const result = await api("/api/my-orders");

    myOrders = unwrap(result);

    myOrders.sort((a, b) => {
      const dateA = new Date(
        a.created_at || a.createdAt || 0
      ).getTime();

      const dateB = new Date(
        b.created_at || b.createdAt || 0
      ).getTime();

      return dateB - dateA;
    });

    renderNooraaOrderList();

  } catch (error) {
    container.innerHTML = `
      <div class="nooraa-order-empty">
        <p>${escapeHTML(error.message)}</p>
        <button onclick="loadMyOrders()">Try Again</button>
      </div>
    `;
  }
}

/* =========================================
   ORDER LIST
========================================= */

function renderNooraaOrderList() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  if (!myOrders.length) {
    container.innerHTML = `
      <div class="nooraa-order-empty">
        <h3>No orders yet</h3>
        <p>Your orders will appear here.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="nooraa-order-list">
      ${myOrders.map((order, index) => {
        const firstItem = order.items?.[0] || {};

        const productName =
          firstItem.product_name || "NOORAA Product";

        const itemCount = (order.items || []).reduce(
          (sum, item) => sum + Number(item.quantity || 0),
          0
        );

        return `
          <div class="nooraa-order-card"
            onclick="openNooraaOrderDetails('${order.id}')">

            <div class="nooraa-order-top">
              <span class="nooraa-order-number">
                ORDER #${String(index + 1).padStart(2, "0")}
              </span>

              <span class="nooraa-order-status">
                ${escapeHTML(nooraaStatusLabel(order.status))}
              </span>
            </div>

            <div class="nooraa-order-middle">

              <img class="nooraa-order-preview"
                src="${escapeHTML(firstItem.image_url || imgFallback)}"
                alt="Product">

              <div class="nooraa-order-summary">
                <h3>${escapeHTML(productName)}</h3>

                <p>Order: ${escapeHTML(order.order_code || order.id)}</p>

                <p>${itemCount} item(s)</p>

                <p>${escapeHTML(nooraaFormatDate(order.created_at))}</p>
              </div>

            </div>

            <div class="nooraa-order-bottom">
              <span class="nooraa-order-total">
                ${money(order.total)}
              </span>

              <span>VIEW DETAILS →</span>
            </div>

          </div>
        `;
      }).join("")}
    </div>
  `;
}

/* =========================================
   OPEN ORDER DETAILS
========================================= */

function openNooraaOrderDetails(orderId) {
  const order = myOrders.find(
    item => String(item.id) === String(orderId)
  );

  if (!order) return;

  activeOrderDetails = order;

  renderNooraaOrderDetails(order);
}

/* =========================================
   TRACKING TIMELINE
========================================= */

function nooraaRenderTimeline(order) {
  const history = nooraaGetOrderHistory(order);

  const normalSteps = [
    "pending",
    "confirmed",
    "shipped",
    "delivered"
  ];

  const currentStatus = String(
    order.status || "pending"
  ).toLowerCase();

  const currentIndex = normalSteps.indexOf(currentStatus);

  let timelineHTML = normalSteps.map((status, index) => {
    const event = history.find(item =>
      String(item.new_status || item.status || "")
        .toLowerCase() === status
    );

    const done = currentIndex >= index;

    return `
      <div class="nooraa-timeline-item ${done ? "done" : ""}">
        <h4>${nooraaStatusLabel(status)}</h4>

        <p>
          ${event
            ? escapeHTML(nooraaFormatDate(event.created_at))
            : done
              ? "Date not recorded"
              : "Waiting"}
        </p>
      </div>
    `;
  }).join("");

  if (currentStatus === "cancelled") {
    const event = history.find(item =>
      String(item.new_status || "").toLowerCase() === "cancelled"
    );

    timelineHTML += `
      <div class="nooraa-timeline-item done">
        <h4>Cancelled</h4>
        <p>${escapeHTML(
          nooraaFormatDate(event?.created_at)
        )}</p>
      </div>
    `;
  }

  return `
    <div class="nooraa-order-timeline">
      ${timelineHTML}
    </div>
  `;
}

/* =========================================
   CANCELLATION REQUEST UI
========================================= */

function nooraaRenderCancellation(order) {
  const status = String(
    order.cancellation_request_status || "none"
  ).toLowerCase();

  const orderStatus = String(
    order.status || ""
  ).toLowerCase();

  if (orderStatus === "cancelled") {
    return `
      <div class="nooraa-request-status">
        <strong>Order Cancelled</strong>
        <p>
          Reason:
          ${escapeHTML(
            order.cancellation_reason ||
            order.cancellation_request_reason ||
            "Not provided"
          )}
        </p>
      </div>
    `;
  }

  if (status === "pending") {
    return `
      <div class="nooraa-request-status">
        <strong>Cancellation request submitted</strong>
        <p>Your request is waiting for Admin review.</p>
        <p>Reason: ${escapeHTML(
          order.cancellation_request_reason || ""
        )}</p>
      </div>
    `;
  }

  if (status === "rejected") {
    return `
      <div class="nooraa-request-status">
        <strong>Cancellation request rejected</strong>
        <p>Your order has not been cancelled.</p>
      </div>
    `;
  }

  return `
    <div class="nooraa-cancel-box">
      <h3>Request Order Cancellation</h3>

      <p>
        You cannot cancel an order directly.
        Submit a request for Admin review.
      </p>

      <select id="nooraa-cancel-reason">
        <option value="">Select a reason</option>
        <option value="wrong_product">ভুল পণ্য অর্ডার করেছি</option>
        <option value="wrong_address">ভুল ঠিকানা দিয়েছি</option>
        <option value="bought_elsewhere">অন্য জায়গা থেকে কিনেছি</option>
        <option value="not_needed">অর্ডারটি আর প্রয়োজন নেই</option>
        <option value="other">Other</option>
      </select>

      <textarea
        id="nooraa-cancel-other"
        placeholder="If Other, please explain your reason..."
        style="display:none"
      ></textarea>

      <button
        onclick="submitNooraaCancellationRequest('${order.id}')"
      >
        SUBMIT REQUEST
      </button>
    </div>
  `;
}

/* =========================================
   ORDER DETAILS DISPLAY
========================================= */

function renderNooraaOrderDetails(order) {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  const itemsHTML = (order.items || []).map(item => `
    <div class="nooraa-order-product">

      <img
        src="${escapeHTML(item.image_url || imgFallback)}"
        alt="${escapeHTML(item.product_name || "Product")}"
      >

      <div class="nooraa-order-product-info">
        <h4>${escapeHTML(item.product_name || "Product")}</h4>

        <p>Size: ${escapeHTML(item.selected_size || "—")}</p>

        <p>Color: ${escapeHTML(item.selected_color || "—")}</p>

        <p>Quantity: ${Number(item.quantity || 0)}</p>

        <p>${money(item.unit_price || item.price)}</p>
      </div>

    </div>
  `).join("");

  const history = nooraaGetOrderHistory(order);

  container.innerHTML = `
    <div class="nooraa-order-detail">

      <button class="nooraa-order-back"
        onclick="renderNooraaOrderList()">
        ← BACK TO ORDERS
      </button>

      <div class="nooraa-order-top">
        <div>
          <p class="nooraa-order-number">ORDER DETAILS</p>
          <h2>${escapeHTML(order.order_code || order.id)}</h2>
        </div>

        <span class="nooraa-order-status">
          ${escapeHTML(nooraaStatusLabel(order.status))}
        </span>
      </div>

      <div class="nooraa-detail-section">
        <h3>Ordered Products</h3>
        ${itemsHTML || "<p>No product details available.</p>"}
      </div>

      <div class="nooraa-detail-section">
        <h3>Payment Summary</h3>

        <div class="nooraa-order-price-row">
          <span>Subtotal</span>
          <span>${money(order.subtotal)}</span>
        </div>

        <div class="nooraa-order-price-row">
          <span>Delivery Fee</span>
          <span>${money(order.delivery_fee)}</span>
        </div>

        <div class="nooraa-order-price-row total">
          <span>Grand Total</span>
          <span>${money(order.total)}</span>
        </div>

        <p>Payment: ${escapeHTML(order.payment_method || "COD")}</p>
      </div>

      <div class="nooraa-detail-section">
        <h3>Delivery Information</h3>

        <div class="nooraa-order-address">
          <strong>${escapeHTML(order.customer_name || "")}</strong><br>
          ${escapeHTML(order.phone || "")}<br>
          ${escapeHTML(order.address || "")}<br>
          ${escapeHTML(order.district || "")}
        </div>

        <p>Order Date: ${escapeHTML(
          nooraaFormatDate(order.created_at)
        )}</p>
      </div>

      <div class="nooraa-detail-section">
        <h3>Tracking Timeline</h3>
        ${nooraaRenderTimeline(order)}
      </div>

      <div class="nooraa-detail-section">
        <h3>Complete Status History</h3>

        ${history.length
          ? history.map(event => `
            <div class="nooraa-order-price-row">
              <span>
                ${escapeHTML(
                  nooraaStatusLabel(
                    event.new_status || event.status
                  )
                )}
                ${event.note
                  ? "<br>" + escapeHTML(event.note)
                  : ""}
              </span>

              <span>
                ${escapeHTML(
                  nooraaFormatDate(event.created_at)
                )}
              </span>
            </div>
          `).join("")
          : "<p>No status history available.</p>"
        }
      </div>

      ${String(order.status).toLowerCase() !== "delivered"
        ? `
          <div class="nooraa-detail-section">
            <h3>Cancellation Request</h3>
            ${nooraaRenderCancellation(order)}
          </div>
        `
        : ""
      }

    </div>
  `;

  const reasonSelect = $("nooraa-cancel-reason");
  const otherField = $("nooraa-cancel-other");

  if (reasonSelect && otherField) {
    reasonSelect.addEventListener("change", () => {
      otherField.style.display =
        reasonSelect.value === "other" ? "block" : "none";
    });
  }
}

/* =========================================
   SUBMIT CANCELLATION REQUEST
========================================= */

async function submitNooraaCancellationRequest(orderId) {
  const reason = $("nooraa-cancel-reason")?.value || "";

  const otherReason =
    $("nooraa-cancel-other")?.value?.trim() || "";

  const allowedReasons = [
    "wrong_product",
    "wrong_address",
    "bought_elsewhere",
    "not_needed",
    "other"
  ];

  if (!allowedReasons.includes(reason)) {
    toast("Please select a cancellation reason", "warning");
    return;
  }

  if (reason === "other" && !otherReason) {
    toast("Please explain your reason", "warning");
    return;
  }

  try {
    await api(
      `/api/my-orders/${encodeURIComponent(orderId)}/cancellation-request`,
      {
        method: "POST",
        body: JSON.stringify({
          reason,
          otherReason
        })
      }
    );

    toast("Cancellation request submitted");

    await loadMyOrders();

    const updatedOrder = myOrders.find(
      item => String(item.id) === String(orderId)
    );

    if (updatedOrder) {
      openNooraaOrderDetails(orderId);
    }

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   END OF PART 4
========================================= */

/* =========================================
   PART 5 OF 5
   ADDRESSES, WISHLIST, LOGOUT & STARTUP
========================================= */

/* =========================================
   SAVED ADDRESSES
========================================= */

let savedAddresses = [];

async function loadSavedAddresses() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  container.innerHTML = `
    <div class="nooraa-order-empty">Loading addresses...</div>
  `;

  try {
    const result = await api("/api/addresses");

    savedAddresses = unwrap(result);

    renderSavedAddresses();

  } catch (error) {
    container.innerHTML = `
      <div class="nooraa-order-empty">
        ${escapeHTML(error.message)}
      </div>
    `;
  }
}

function renderSavedAddresses() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  container.innerHTML = `
    <div class="nooraa-profile-panel">

      <h2>My Addresses</h2>

      <button onclick="showAddressForm()">
        + ADD NEW ADDRESS
      </button>

      <div id="nooraa-address-list">
        ${
          savedAddresses.length
            ? savedAddresses.map(address => `
              <div class="nooraa-order-card">
                <h3>${escapeHTML(address.label || "Delivery Address")}</h3>
                <p>${escapeHTML(address.address || "")}</p>
                <p>${escapeHTML(address.district || "")}</p>
                <p>${escapeHTML(address.phone || "")}</p>

                <button onclick="deleteSavedAddress('${address.id}')">
                  Delete
                </button>
              </div>
            `).join("")
            : "<p>No saved addresses yet.</p>"
        }
      </div>

    </div>
  `;
}

function showAddressForm() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  container.insertAdjacentHTML("beforeend", `
    <form class="nooraa-order-card"
      onsubmit="saveNewAddress(event)">

      <h3>New Address</h3>

      <input id="address-label"
        placeholder="Address Label (Home / Office)" required>

      <input id="address-phone"
        placeholder="Phone Number" required>

      <textarea id="address-text"
        placeholder="Full Address" required></textarea>

      <input id="address-district"
        placeholder="District" required>

      <button type="submit">SAVE ADDRESS</button>

    </form>
  `);
}

async function saveNewAddress(event) {
  event.preventDefault();

  const label = $("address-label")?.value.trim() || "";
  const phone = $("address-phone")?.value.trim() || "";
  const address = $("address-text")?.value.trim() || "";
  const district = $("address-district")?.value.trim() || "";

  try {
    await api("/api/addresses", {
      method: "POST",
      body: JSON.stringify({
        label,
        phone,
        address,
        district
      })
    });

    toast("Address saved successfully");

    await loadSavedAddresses();

  } catch (error) {
    toast(error.message, "error");
  }
}

async function deleteSavedAddress(id) {
  if (!confirm("Delete this address?")) return;

  try {
    await api(`/api/addresses/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });

    toast("Address deleted");

    await loadSavedAddresses();

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   WISHLIST
========================================= */

async function loadWishlist() {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  container.innerHTML = `
    <div class="nooraa-order-empty">Loading wishlist...</div>
  `;

  try {
    const result = await api("/api/wishlist");

    const items = unwrap(result);

    wishlistIds = new Set(
      items.map(item => String(
        item.product_id || item.id
      ))
    );

    renderWishlist(items);

  } catch (error) {
    container.innerHTML = `
      <div class="nooraa-order-empty">
        ${escapeHTML(error.message)}
      </div>
    `;
  }
}

function renderWishlist(items = []) {
  const container =
    $("dashboard-content") ||
    $("customer-dashboard-content");

  if (!container) return;

  container.innerHTML = `
    <div class="nooraa-profile-panel">

      <h2>My Wishlist</h2>

      ${
        items.length
          ? `
            <div class="nooraa-order-list">
              ${items.map(item => {
                const productId = item.product_id || item.id;

                return `
                  <div class="nooraa-order-card">
                    <div class="nooraa-order-middle">

                      <img class="nooraa-order-preview"
                        src="${escapeHTML(item.image_url || imgFallback)}">

                      <div class="nooraa-order-summary">
                        <h3>${escapeHTML(item.name_en || item.product_name || "Product")}</h3>
                        <p>${money(item.price)}</p>
                      </div>

                    </div>

                    <button onclick="openProductDetails('${productId}')">
                      VIEW PRODUCT
                    </button>

                    <button onclick="toggleWishlist('${productId}')">
                      REMOVE
                    </button>

                  </div>
                `;
              }).join("")}
            </div>
          `
          : "<p>Your wishlist is empty.</p>"
      }

    </div>
  `;
}

async function toggleWishlist(productId) {
  if (!token) {
    toast("Please login to use wishlist", "warning");
    openAuthModal("login");
    return;
  }

  const id = String(productId);

  try {
    if (wishlistIds.has(id)) {
      await api(`/api/wishlist/${encodeURIComponent(id)}`, {
        method: "DELETE"
      });

      wishlistIds.delete(id);

      toast("Removed from wishlist");

    } else {
      await api("/api/wishlist", {
        method: "POST",
        body: JSON.stringify({
          product_id: productId
        })
      });

      wishlistIds.add(id);

      toast("Added to wishlist");
    }

    if (dashboardTab === "wishlist") {
      await loadWishlist();
    }

  } catch (error) {
    toast(error.message, "error");
  }
}

/* =========================================
   LOGOUT
========================================= */

function logout() {
  saveToken("");

  currentUser = null;
  myOrders = [];
  savedAddresses = [];
  wishlistIds.clear();

  cart = [];

  saveCart();
  updateCartCount();
  updateAuthUI();

  closeDashboard();
  closeProductDetails();

  toast("You have been logged out");

  if (typeof showPage === "function") {
    showPage("home");
  }
}

/* =========================================
   RESTORE LOGIN SESSION
========================================= */

async function restoreSession() {
  if (!token) {
    currentUser = null;
    updateAuthUI();
    return;
  }

  await loadCurrentUser();

  updateAuthUI();
}

/* =========================================
   LANGUAGE SWITCH
========================================= */

function setLanguage(language) {
  lang = language === "bn" ? "bn" : "en";

  localStorage.setItem("nooraa-language", lang);

  document.documentElement.lang = lang;

  document.querySelectorAll("[data-lang]").forEach(element => {
    const value = element.dataset.lang;

    if (element.dataset[lang]) {
      element.textContent = element.dataset[lang];
    }
  });

  document.querySelectorAll("[data-language]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.language === lang
    );
  });
}

/* =========================================
   GLOBAL EVENT LISTENERS
========================================= */

document.addEventListener("click", event => {
  const authButton = event.target.closest("[data-open-auth]");

  if (authButton) {
    openAuthModal(authButton.dataset.openAuth || "login");
  }

  const dashboardButton = event.target.closest(
    "[data-open-dashboard]"
  );

  if (dashboardButton) {
    openDashboard(
      dashboardButton.dataset.openDashboard || "profile"
    );
  }

  const tabButton = event.target.closest(
    "[data-dashboard-tab]"
  );

  if (tabButton) {
    switchDashboardTab(tabButton.dataset.dashboardTab);
  }

  const languageButton = event.target.closest(
    "[data-language]"
  );

  if (languageButton) {
    setLanguage(languageButton.dataset.language);
  }
});

/* =========================================
   FORM EVENT LISTENERS
========================================= */

document.addEventListener("submit", event => {
  const form = event.target;

  if (form.id === "login-form") {
    login(event);
  }

  if (form.id === "register-form") {
    register(event);
  }

  if (form.id === "checkout-form") {
    submitOrder(event);
  }
});

/* =========================================
   WEBSITE STARTUP
========================================= */

async function initializeNooraa() {
  cart = JSON.parse(
    localStorage.getItem("nooraa-cart") || "[]"
  );

  lang = localStorage.getItem("nooraa-language") || "en";

  updateCartCount();
  setLanguage(lang);

  await restoreSession();

  if (typeof loadCategories === "function") {
    try {
      await loadCategories();
    } catch (error) {
      console.error("Category loading failed:", error);
    }
  }

  if (typeof loadProducts === "function") {
    try {
      await loadProducts();
    } catch (error) {
      console.error("Product loading failed:", error);
    }
  }

  if (typeof renderProducts === "function") {
    renderProducts();
  }

  console.log("NOORAA website initialized");
}

/* =========================================
   START WEBSITE
========================================= */

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initializeNooraa,
    { once: true }
  );
} else {
  initializeNooraa();
}

/* =========================================
   END OF PART 5
========================================= */

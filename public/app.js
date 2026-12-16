
const API_BASE = "";

let products = [];
let categories = [];
let cart = JSON.parse(localStorage.getItem("nooraa-cart") || "[]");
let token = localStorage.getItem("nooraa-token");
let currentUser = null;
let language = localStorage.getItem("nooraa-language") || "en";
let authMode = "login";

const $ = id => document.getElementById(id);

// ===============================
// API CONNECTION
// ===============================

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(API_BASE + path, {
      ...options,
      headers
    });
  } catch (error) {
    throw new Error(
      "Server connection failed. Please check your internet and try again."
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
  data.details ||
  data.error ||
  data.message ||
  `Request failed (${response.status})`
);
  }

  return data;
}

// ===============================
// HELPERS
// ===============================

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function money(value) {
  return "৳" + Number(value || 0).toLocaleString("en-BD", {
    maximumFractionDigits: 2
  });
}

function productName(product) {
  return language === "bn"
    ? product.name_bn || product.name_en || "Product"
    : product.name_en || product.name_bn || "Product";
}

function productPrice(product) {
  return Number(product.sale_price || product.price || 0);
}

function getUser(data) {
  return data?.user || data?.customer || data?.data?.user || null;
}

// ===============================
// CART
// ===============================

function saveCart() {
  localStorage.setItem("nooraa-cart", JSON.stringify(cart));
  renderCart();
}

function renderCart() {
  const count = cart.reduce(
    (sum, item) => sum + Number(item.quantity || 1), 0
  );

  const total = cart.reduce(
    (sum, item) =>
      sum + Number(item.price || 0) * Number(item.quantity || 1),
    0
  );

  if ($("cartCount")) {
    $("cartCount").textContent = count;
  }

  if ($("cartTotal")) {
    $("cartTotal").textContent = money(total);
  }

  const container = $("cartItems");
  if (!container) return;

  if (!cart.length) {
    container.innerHTML = `
      <p class="empty-message">
        ${language === "bn"
          ? "আপনার কার্ট খালি।"
          : "Your shopping bag is empty."}
      </p>`;
    return;
  }

  container.innerHTML = cart.map((item, index) => `
    <div class="cart-item">
      <img src="${escapeHTML(item.image_url || "")}"
           alt="${escapeHTML(item.name)}"
           onerror="this.style.display='none'">

      <div class="cart-item-info">
        <h4>${escapeHTML(item.name)}</h4>
        <p>${money(item.price)} × ${item.quantity}</p>

        <button type="button" data-remove="${index}">
          ${language === "bn" ? "সরিয়ে ফেলুন" : "Remove"}
        </button>
      </div>
    </div>
  `).join("");
}

function addToCart(id) {
  const product = products.find(
    p => String(p.id) === String(id)
  );

  if (!product) return;

  if (Number(product.stock) <= 0) {
    alert(language === "bn"
      ? "এই পণ্যটি স্টকে নেই।"
      : "This product is out of stock.");
    return;
  }

  const existing = cart.find(
    item => String(item.id) === String(id)
  );

  if (existing) {
    if (existing.quantity >= Number(product.stock)) {
      alert(language === "bn"
        ? "পর্যাপ্ত স্টক নেই।"
        : "Not enough stock.");
      return;
    }

    existing.quantity++;
  } else {
    cart.push({
      id: product.id,
      name: productName(product),
      price: productPrice(product),
      image_url: product.image_url || "",
      quantity: 1
    });
  }

  saveCart();
  openCart();
}

// ===============================
// PRODUCTS
// ===============================

function renderProducts() {
  const grid = $("productGrid");
  if (!grid) return;

  const search = ($("searchInput")?.value || "")
    .trim()
    .toLowerCase();

  const category = $("categoryFilter")?.value || "";
  const sort = $("sortFilter")?.value || "latest";

  let filtered = products.filter(product => {
    const name = (
      `${product.name_en || ""} ${product.name_bn || ""}`
    ).toLowerCase();

    const brand = String(product.brand || "").toLowerCase();

    const categoryName = String(
      product.category_name || product.category || ""
    ).toLowerCase();

    const matchesSearch =
      name.includes(search) || brand.includes(search);

    const matchesCategory = !category ||
      categoryName === category.toLowerCase() ||
      String(product.category_id || "") === category ||
      categoryName.includes(category.toLowerCase());

    return matchesSearch && matchesCategory;
  });

  if (sort === "low") {
    filtered.sort(
      (a, b) => productPrice(a) - productPrice(b)
    );
  } else if (sort === "high") {
    filtered.sort(
      (a, b) => productPrice(b) - productPrice(a)
    );
  } else {
    filtered.sort((a, b) =>
      String(b.created_at || "").localeCompare(
        String(a.created_at || "")
      )
    );
  }

  if (!filtered.length) {
    grid.innerHTML = `
      <div class="empty-message">
        ${language === "bn"
          ? "কোনো পণ্য পাওয়া যায়নি।"
          : "No products found."}
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map(product => {
    const name = productName(product);
    const price = productPrice(product);
    const oldPrice = Number(product.compare_price || 0);
    const image = product.image_url || "";

    return `
      <article class="product-card">

        <img class="product-image"
             src="${escapeHTML(image)}"
             alt="${escapeHTML(name)}"
             loading="lazy"
             onerror="this.style.background='#eee8dc';this.removeAttribute('src')">

        <div class="product-info">

          <h3>${escapeHTML(name)}</h3>

          <div>
            <span class="product-price">
              ${money(price)}
            </span>

            ${oldPrice > price
              ? `<span class="product-old-price">
                   ${money(oldPrice)}
                 </span>`
              : ""}
          </div>

          <button class="primary-btn"
                  type="button"
                  data-add="${escapeHTML(product.id)}">
            ${language === "bn"
              ? "কার্টে যোগ করুন"
              : "ADD TO BAG"}
          </button>

        </div>
      </article>
    `;
  }).join("");
}

async function loadProducts() {
  const grid = $("productGrid");

  try {
    const data = await api("/api/products");

    products = Array.isArray(data)
      ? data
      : data.products || [];

    renderProducts();

  } catch (error) {
    console.error("Products Error:", error);

    if (grid) {
      grid.innerHTML = `
        <div class="empty-message">
          ${language === "bn"
            ? "পণ্য লোড করা যায়নি। আবার চেষ্টা করুন।"
            : "Could not load products. Please try again."}
        </div>`;
    }
  }
}

async function loadCategories() {
  try {
    const data = await api("/api/categories");

    categories = Array.isArray(data)
      ? data
      : data.categories || [];

  } catch (error) {
    console.error("Categories Error:", error);
  }
}

// ===============================
// CART DRAWER
// ===============================

function openCart() {
  $("cartDrawer")?.classList.add("show");
  $("cartOverlay")?.classList.add("show");
}

function closeCart() {
  $("cartDrawer")?.classList.remove("show");
  $("cartOverlay")?.classList.remove("show");
}

// ===============================
// LOGIN MODAL
// ===============================

function openLogin() {
  $("loginModal")?.classList.add("show");
}

function closeLogin() {
  $("loginModal")?.classList.remove("show");
}

function setAuthMode(mode) {
  authMode = mode;

  const isRegister = mode === "register";

  const title = $("authTitle");
  const name = $("authName");
  const submit = $("authSubmit");
  const switchButton = $("switchAuth");
  const message = $("authMessage");

  if (title) {
    title.textContent = isRegister
      ? (language === "bn"
          ? "নতুন অ্যাকাউন্ট তৈরি করুন"
          : "Create Account")
      : (language === "bn"
          ? "আবার স্বাগতম"
          : "Welcome Back");
  }

  if (name) {
    name.hidden = !isRegister;
    name.required = isRegister;
  }

  if (submit) {
    submit.textContent = isRegister
      ? (language === "bn" ? "রেজিস্টার করুন" : "REGISTER")
      : (language === "bn" ? "লগইন করুন" : "LOGIN");
  }

  if (switchButton) {
    switchButton.textContent = isRegister
      ? (language === "bn"
          ? "আগে থেকেই অ্যাকাউন্ট আছে? লগইন করুন"
          : "Already have an account? Login")
      : (language === "bn"
          ? "নতুন অ্যাকাউন্ট তৈরি করুন"
          : "Create an account");
  }

  if (message) {
    message.textContent = "";
  }
}

// ===============================
// LOGIN & REGISTER
// ===============================

async function handleAuth(event) {
  event.preventDefault();

  const name = $("authName")?.value.trim() || "";
  const email = $("authEmail")?.value.trim() || "";
  const password = $("authPassword")?.value || "";

  const button = $("authSubmit");
  const message = $("authMessage");

  if (!email || !password) {
    if (message) {
      message.textContent = language === "bn"
        ? "ইমেইল ও পাসওয়ার্ড দিন।"
        : "Please enter your email and password.";
    }
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = language === "bn"
      ? "অপেক্ষা করুন..."
      : "PLEASE WAIT...";
  }

  if (message) {
    message.textContent = "";
  }

  try {
    const endpoint = authMode === "register"
      ? "/api/register"
      : "/api/login";

    const body = authMode === "register"
      ? { name, email, password }
      : { email, password };

    const data = await api(endpoint, {
      method: "POST",
      body: JSON.stringify(body)
    });

    const newToken = data.token || data.accessToken;

    if (!newToken) {
      throw new Error(
        "Server did not return a login token."
      );
    }

    token = newToken;
    localStorage.setItem("nooraa-token", token);

    currentUser = getUser(data);

    if (!currentUser) {
      const me = await api("/api/me");
      currentUser = me.user || me;
    }

    if (!currentUser || !currentUser.role) {
      throw new Error(
        "User information could not be verified."
      );
    }

    closeLogin();
    updateLoginButton();

    if (String(currentUser.role).toLowerCase() === "admin") {
      window.location.href = "admin.html";
      return;
    }

    showToast(
  language === "bn"
    ? "লগইন সফল হয়েছে।"
    : "Login successful.",
  "success"
);

  } catch (error) {
    console.error("Authentication Error:", error);

    token = null;
    currentUser = null;

    localStorage.removeItem("nooraa-token");

    if (message) {
      message.textContent = error.message ||
        (language === "bn"
          ? "লগইন করা যায়নি। আবার চেষ্টা করুন।"
          : "Login failed. Please try again.");
    }

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = authMode === "register"
        ? (language === "bn" ? "রেজিস্টার করুন" : "REGISTER")
        : (language === "bn" ? "লগইন করুন" : "LOGIN");
    }
  }
}

// ===============================
// CHECK LOGIN SESSION
// ===============================

async function checkLogin() {
  if (!token) {
    currentUser = null;
    updateLoginButton();
    return;
  }

  try {
    const data = await api("/api/me");

    currentUser = data.user || data;

    if (!currentUser || !currentUser.role) {
      throw new Error("Invalid user session.");
    }

    updateLoginButton();

    if (String(currentUser.role).toLowerCase() === "admin") {
      window.location.href = "admin.html";
      return;
    }

  } catch (error) {
    console.error("Session Error:", error);

    token = null;
    currentUser = null;

    localStorage.removeItem("nooraa-token");

    updateLoginButton();
  }
}

// ===============================
// LOGIN BUTTON
// ===============================

function updateLoginButton() {
  const button = $("loginBtn");
  if (!button) return;

  button.textContent = "♙";

  button.title = currentUser
    ? currentUser.name || currentUser.email || "Account"
    : "Login";
}

// ===============================
// LANGUAGE
// ===============================

function setLanguage(nextLanguage) {
  language = nextLanguage;

  localStorage.setItem("nooraa-language", language);

  document.documentElement.lang = language;

  document.querySelectorAll("[data-en][data-bn]")
    .forEach(element => {
      element.innerHTML = element.dataset[language];
    });

  document.querySelectorAll(
    "[data-en-placeholder][data-bn-placeholder]"
  ).forEach(element => {
    element.placeholder = language === "bn"
      ? element.dataset.bnPlaceholder
      : element.dataset.enPlaceholder;
  });

  if ($("languageBtn")) {
    $("languageBtn").textContent =
      language === "en" ? "BN" : "EN";
  }

  setAuthMode(authMode);
  renderProducts();
  renderCart();
}

// ===============================
// EVENT LISTENERS
// ===============================

function bindEvents() {

  $("menuBtn")?.addEventListener("click", () => {
    $("navLinks")?.classList.toggle("open");
  });

  $("navLinks")?.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
      $("navLinks")?.classList.remove("open");
    });
  });

  $("languageBtn")?.addEventListener("click", () => {
    setLanguage(language === "en" ? "bn" : "en");
  });

  $("loginBtn")?.addEventListener("click", () => {

    if (currentUser) {

      if (String(currentUser.role).toLowerCase() === "admin") {
        window.location.href = "admin.html";
        return;
      }

      const logout = confirm(
        language === "bn"
          ? "লগআউট করবেন?"
          : "Do you want to log out?"
      );

      if (logout) {
        token = null;
        currentUser = null;

        localStorage.removeItem("nooraa-token");

        updateLoginButton();
      }

    } else {
      setAuthMode("login");
      openLogin();
    }
  });

  $("closeLogin")?.addEventListener("click", closeLogin);

  $("loginModal")?.addEventListener("click", event => {
    if (event.target.id === "loginModal") {
      closeLogin();
    }
  });

  $("switchAuth")?.addEventListener("click", () => {
    setAuthMode(
      authMode === "login" ? "register" : "login"
    );
  });

  $("authForm")?.addEventListener("submit", handleAuth);

  $("authPassword")?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      $("authForm")?.requestSubmit();
    }
  });

  $("cartBtn")?.addEventListener("click", openCart);

  $("closeCart")?.addEventListener("click", closeCart);

  $("cartOverlay")?.addEventListener("click", closeCart);

  $("cartItems")?.addEventListener("click", event => {
    const button = event.target.closest("[data-remove]");

    if (!button) return;

    cart.splice(Number(button.dataset.remove), 1);
    saveCart();
  });

  $("productGrid")?.addEventListener("click", event => {
    const button = event.target.closest("[data-add]");

    if (button) {
      addToCart(button.dataset.add);
    }
  });

  $("searchInput")?.addEventListener("input", renderProducts);

  $("categoryFilter")?.addEventListener("change", renderProducts);

  $("sortFilter")?.addEventListener("change", renderProducts);

  document.querySelectorAll(".category-card").forEach(card => {
    card.addEventListener("click", () => {
      const category = card.dataset.category;

      if ($("categoryFilter")) {
        $("categoryFilter").value = category;
        renderProducts();
      }
    });
  });

  // Checkout placeholder: real order submission
  // must be connected to the verified backend request format.
  $("checkoutBtn")?.addEventListener("click", () => {

    if (!cart.length) {
      alert(language === "bn"
        ? "আপনার কার্ট খালি।"
        : "Your cart is empty.");
      return;
    }

    if (!token || !currentUser) {
      closeCart();
      setAuthMode("login");
      openLogin();

      alert(language === "bn"
        ? "অর্ডার করতে প্রথমে লগইন করুন।"
        : "Please log in before checkout.");

      return;
    }

    alert(language === "bn"
      ? "আপনার কার্ট প্রস্তুত। Checkout ও Order Form সংযোগের কাজ বাকি আছে।"
      : "Your cart is ready. Checkout and Order Form connection is still pending.");
  });
}

// ===============================
// START WEBSITE
// ===============================

async function init() {
  bindEvents();

  setLanguage(language);

  renderCart();
  updateLoginButton();

  await Promise.all([
    loadCategories(),
    loadProducts()
  ]);

  await checkLogin();
}

document.addEventListener("DOMContentLoaded", init);
function showToast(message, type = "success") {
  let toast = document.getElementById("nooraa-toast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "nooraa-toast";
    document.body.appendChild(toast);
  }

  toast.textContent =
    (type === "success" ? "✓  " : "⚠  ") + message;

  Object.assign(toast.style, {
    position: "fixed",
    top: "25px",
    left: "50%",
    transform: "translate(-50%, -20px)",
    background: type === "success" ? "#176b45" : "#9b3535",
    color: "#fff",
    padding: "15px 25px",
    borderRadius: "12px",
    fontSize: "15px",
    fontWeight: "600",
    boxShadow: "0 8px 30px rgba(0,0,0,.2)",
    zIndex: "999999",
    opacity: "0",
    transition: "all .3s ease",
    textAlign: "center",
    maxWidth: "90%",
    width: "max-content"
  });

  requestAnimationFrame(() => {
    toast.style.opacity = "1";
    toast.style.transform = "translate(-50%, 0)";
  });

  clearTimeout(window.nooraaToastTimer);

  window.nooraaToastTimer = setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translate(-50%, -20px)";
  }, 3000);
}

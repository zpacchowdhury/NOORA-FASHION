
const API_BASE = "";

let products = [];
let categories = [];
let cart = JSON.parse(localStorage.getItem("nooraa-cart") || "[]");
let token = localStorage.getItem("nooraa-token");
let currentUser = null;
let authMode = "login";
let lang = "en";

const $ = id => document.getElementById(id);

const money = n =>
  "৳" + Number(n || 0).toLocaleString("en-BD", {
    maximumFractionDigits: 0
  });

const imgFallback =
  "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=700";

function toast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2400);
}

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
      localStorage.removeItem("nooraa-token");
    }
    throw new Error(data.error || "Request failed");
  }

  return data;
}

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

async function load() {
  try {
    const result = await Promise.all([
      api("/api/categories"),
      api("/api/products")
    ]);

    categories = Array.isArray(result[0])
      ? result[0]
      : result[0].categories || [];

    products = Array.isArray(result[1])
      ? result[1]
      : result[1].products || [];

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
        product.slug === slug ||
        product.category_slug === slug
      ));
    };
  });
}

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

  $("productGrid").innerHTML = sorted.map(product => `
    <article class="product-card">
      <div class="product-image">
        <img
          src="${escapeHTML(product.image_url || imgFallback)}"
          alt="${escapeHTML(product.name_en || "Product")}"
          loading="lazy"
          onerror="this.src='${imgFallback}'"
        >
        <button class="quick-add" data-add="${Number(product.id)}">
          ADD TO BAG +
        </button>
      </div>

      <div class="product-info">
        <h3>${escapeHTML(t(product.name_en, product.name_bn))}</h3>
        <p class="price">
          ${money(product.price)}
          ${product.compare_price
            ? `<s>${money(product.compare_price)}</s>`
            : ""}
        </p>
        <p>${Number(product.stock) > 0 ? "In stock" : "Out of stock"}</p>
      </div>
    </article>
  `).join("") || '<p class="loading">No products found.</p>';

  document.querySelectorAll("[data-add]").forEach(button => {
    button.onclick = () => addCart(Number(button.dataset.add));
  });
}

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
    cart.push({
      productId: id,
      quantity: 1
    });
  }

  saveCart();
  renderCart();
  toast("Added to your bag");
}

function renderCart() {
  if (!$("cartItems")) return;

  $("cartItems").innerHTML = cart.map(item => {
    const product = products.find(
      p => Number(p.id) === Number(item.productId)
    );

    if (!product) return "";

    return `
      <div class="cart-row">
        <img src="${escapeHTML(product.image_url || imgFallback)}" alt="">
        <div>
          <b>${escapeHTML(product.name_en || "Product")}</b>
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

    return sum +
      (Number(product?.price || 0) * Number(item.quantity || 0));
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

function openModal(id) {
  $(id)?.classList.add("open");
}

function closeModal(id) {
  $(id)?.classList.remove("open");
}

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

if ($("accountBtn")) {
  $("accountBtn").onclick = () => {
    setAuth("login");
    openModal("authModal");
  };
}

if ($("switchAuth")) {
  $("switchAuth").onclick = () => {
    setAuth(authMode === "login" ? "register" : "login");
  };
}

/* LOGIN AND REGISTER */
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

      /* ADMIN LOGIN REDIRECT */
      if (currentUser.role === "admin") {
        window.location.href = "/admin.html";
        return;
      }

      if ($("accountBtn")) {
        $("accountBtn").textContent = "My account";
      }

      closeModal("authModal");
      toast("Welcome to NOORAA");

    } catch (error) {
      if ($("authMessage")) {
        $("authMessage").textContent = error.message;
      }
    }
  };
}

/* CART */
if ($("cartBtn")) {
  $("cartBtn").onclick = () => {
    $("cartDrawer")?.classList.add("open");
    renderCart();
  };
}

document.querySelectorAll("[data-close]").forEach(button => {
  button.onclick = () => closeModal(button.dataset.close);
});

/* CHECKOUT */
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

      if ($("coName")) {
        $("coName").value = user.name || "";
      }
    } catch (error) {
      return toast(error.message);
    }

    $("cartDrawer")?.classList.remove("open");
    openModal("checkoutModal");
  };
}

/* PLACE ORDER */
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
        " | মোট: " +
        money(result.total)
      );

    } catch (error) {
      if ($("checkoutMessage")) {
        $("checkoutMessage").textContent = error.message;
      }
    }
  };
}

/* SEARCH */
if ($("searchInput")) {
  $("searchInput").oninput = () => {
    const query = $("searchInput").value.toLowerCase();

    renderProducts(products.filter(product =>
      (
        (product.name_en || "") +
        " " +
        (product.name_bn || "")
      ).toLowerCase().includes(query)
    ));
  };
}

/* SORT */
if ($("sortSelect")) {
  $("sortSelect").onchange = () => renderProducts();
}

/* LANGUAGE */
if ($("langBtn")) {
  $("langBtn").onclick = () => {
    lang = lang === "en" ? "bn" : "en";

    $("langBtn").textContent =
      lang === "en" ? "বাংলা" : "English";

    document.querySelectorAll("[data-en]").forEach(element => {
      element.textContent = element.dataset[lang] || element.dataset.en;
    });

    renderCategories();
    renderProducts();
  };
}

/* RESTORE EXISTING LOGIN SESSION */
async function restoreSession() {
  if (!token) return;

  try {
    const data = await api("/api/me");
    currentUser = data.user || data;

    if (currentUser.role === "admin") {
      window.location.href = "/admin.html";
      return;
    }

    if ($("accountBtn")) {
      $("accountBtn").textContent = "My account";
    }
  } catch (error) {
    token = null;
    currentUser = null;
    localStorage.removeItem("nooraa-token");
  }
}

/* START WEBSITE */
saveCart();
renderCart();
load();
restoreSession();
         

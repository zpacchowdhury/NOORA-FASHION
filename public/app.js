
const API_BASE = "";

let products = [];
let categories = [];
let cart = JSON.parse(localStorage.getItem("nooraa-cart") || "[]");
let token = localStorage.getItem("nooraa-token");
let currentUser = null;
let language = localStorage.getItem("nooraa-language") || "en";
let authMode = "login";
let pendingProduct = null;

const $ = id => document.getElementById(id);

// ======================================
// LUXURY POPUP SYSTEM
// ======================================

let toastTimer = null;

function showToast(message, type = "success", duration = 3000) {
  let toast = $("nooraa-toast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "nooraa-toast";
    document.body.appendChild(toast);
  }

  const settings = {
    success: { icon: "✓", color: "#c5a45b" },
    error: { icon: "✕", color: "#d66b6b" },
    warning: { icon: "!", color: "#d8a94d" },
    info: { icon: "i", color: "#8da9c8" }
  };

  const style = settings[type] || settings.info;

  toast.innerHTML = `
    <span class="nooraa-toast-icon">${style.icon}</span>
    <span class="nooraa-toast-message"></span>
    <button class="nooraa-toast-close" type="button"
      aria-label="Close">×</button>
  `;

  toast.querySelector(".nooraa-toast-message").textContent = message;

  Object.assign(toast.style, {
    position: "fixed",
    top: "22px",
    left: "50%",
    transform: "translate(-50%, -25px)",
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "15px 18px",
    width: "max-content",
    maxWidth: "calc(100% - 28px)",
    background: "#171714",
    color: "#fff",
    border: `1px solid ${style.color}`,
    borderRadius: "10px",
    boxShadow: "0 12px 40px rgba(0,0,0,.35)",
    zIndex: "999999",
    opacity: "0",
    transition: "opacity .3s ease, transform .3s ease",
    fontSize: "14px",
    fontFamily: "Arial,sans-serif"
  });

  Object.assign(toast.querySelector(".nooraa-toast-icon").style, {
    width: "27px",
    height: "27px",
    minWidth: "27px",
    borderRadius: "50%",
    background: style.color,
    color: "#171714",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: "bold"
  });

  Object.assign(toast.querySelector(".nooraa-toast-close").style, {
    border: "0",
    background: "transparent",
    color: "#aaa",
    fontSize: "22px",
    cursor: "pointer",
    marginLeft: "5px"
  });

  const hide = () => {
    toast.style.opacity = "0";
    toast.style.transform = "translate(-50%, -25px)";
  };

  toast.querySelector(".nooraa-toast-close").onclick = () => {
    clearTimeout(toastTimer);
    hide();
  };

  clearTimeout(toastTimer);

  requestAnimationFrame(() => {
    toast.style.opacity = "1";
    toast.style.transform = "translate(-50%, 0)";
  });

  if (duration > 0) {
    toastTimer = setTimeout(hide, duration);
  }
}

// ======================================
// CUSTOM CONFIRM POPUP
// ======================================

function showConfirm(message, title) {
  return new Promise(resolve => {
    $("nooraa-confirm")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "nooraa-confirm";

    const isBn = language === "bn";

    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      background: "rgba(0,0,0,.72)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "20px",
      zIndex: "1000000",
      opacity: "0",
      transition: "opacity .25s ease"
    });

    const box = document.createElement("div");

    Object.assign(box.style, {
      width: "100%",
      maxWidth: "360px",
      background: "#191916",
      color: "#fff",
      border: "1px solid #b99a55",
      borderRadius: "14px",
      padding: "28px 22px",
      textAlign: "center",
      boxShadow: "0 15px 50px rgba(0,0,0,.4)",
      transform: "scale(.94)",
      transition: "transform .25s ease"
    });

    const heading = document.createElement("h3");
    heading.textContent = title || (isBn ? "নিশ্চিত করুন" : "Please Confirm");

    Object.assign(heading.style, {
      color: "#c5a45b",
      margin: "0 0 14px",
      fontSize: "20px"
    });

    const text = document.createElement("p");
    text.textContent = message;

    Object.assign(text.style, {
      color: "#ddd",
      lineHeight: "1.7",
      fontSize: "14px",
      marginBottom: "24px"
    });

    const actions = document.createElement("div");

    Object.assign(actions.style, {
      display: "flex",
      gap: "12px",
      justifyContent: "center"
    });

    const cancel = document.createElement("button");
    cancel.textContent = isBn ? "বাতিল" : "Cancel";

    const confirm = document.createElement("button");
    confirm.textContent = isBn ? "হ্যাঁ, নিশ্চিত" : "Confirm";

    [cancel, confirm].forEach(button => {
      Object.assign(button.style, {
        flex: "1",
        padding: "12px 8px",
        borderRadius: "7px",
        cursor: "pointer",
        fontSize: "13px",
        fontWeight: "600"
      });
    });

    Object.assign(cancel.style, {
      background: "transparent",
      border: "1px solid #777",
      color: "#fff"
    });

    Object.assign(confirm.style, {
      background: "#b99a55",
      border: "1px solid #b99a55",
      color: "#171714"
    });

    let finished = false;

    function close(result) {
      if (finished) return;
      finished = true;

      overlay.style.opacity = "0";
      box.style.transform = "scale(.94)";

      setTimeout(() => overlay.remove(), 250);
      resolve(result);
    }

    cancel.onclick = () => close(false);
    confirm.onclick = () => close(true);

    overlay.onclick = event => {
      if (event.target === overlay) close(false);
    };

    actions.append(cancel, confirm);
    box.append(heading, text, actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    requestAnimationFrame(() => {
      overlay.style.opacity = "1";
      box.style.transform = "scale(1)";
    });
  });
}

// ======================================
// API CONNECTION
// ======================================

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
      language === "bn"
        ? "সার্ভারের সাথে সংযোগ করা যায়নি। ইন্টারনেট পরীক্ষা করুন।"
        : "Server connection failed. Please check your internet."
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data.error ||
      data.message ||
      `Request failed (${response.status})`
    );
  }

  return data;
}

// ======================================
// HELPERS
// ======================================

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

// ======================================
// CART
// ======================================

function saveCart() {
  localStorage.setItem("nooraa-cart", JSON.stringify(cart));
  renderCart();
}

function renderCart(){
 const count=cart.reduce((s,x)=>s+Number(x.quantity||1),0),total=cart.reduce((s,x)=>s+Number(x.price||0)*Number(x.quantity||1),0);
 if($("cartCount"))$("cartCount").textContent=count;if($("cartTotal"))$("cartTotal").textContent=money(total);
 const box=$("cartItems");if(!box)return;
 if(!cart.length){box.innerHTML='<div class="empty-message">Your shopping bag is empty.</div>';return;}
 box.innerHTML=cart.map((item,i)=>'<div class="cart-item cart-item-premium"><img src="'+escapeHTML(item.image_url||"")+'" alt="'+escapeHTML(item.name)+'" onerror="this.style.display=\'none\'"><div class="cart-item-info"><h4 class="cart-item-title" data-view="'+escapeHTML(item.id)+'">'+escapeHTML(item.name)+'</h4><p>'+money(item.price)+' × '+Number(item.quantity||1)+'</p><small>'+(item.size?"Size: "+escapeHTML(item.size):"")+(item.color?" · Color: "+escapeHTML(item.color):"")+'</small><div class="cart-item-actions"><div class="quantity-control"><button type="button" data-qty="'+i+'" data-step="-1">−</button><strong>'+Number(item.quantity||1)+'</strong><button type="button" data-qty="'+i+'" data-step="1">+</button></div><button type="button" data-edit-cart="'+i+'" class="cart-edit-btn">Edit</button><button type="button" data-remove="'+i+'" class="cart-remove-btn">Remove</button></div></div></div>').join("");
}
function addToCart(id) {
  const product = products.find(p => String(p.id) === String(id));
  if (!product) { showToast(language === "bn" ? "পণ্যটি পাওয়া যায়নি।" : "Product not found.", "error"); return; }
  if (Number(product.stock) <= 0) { showToast(language === "bn" ? "এই পণ্যটি স্টকে নেই।" : "This product is out of stock.", "warning"); return; }
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  const colors = Array.isArray(product.colors) ? product.colors : [];
  if (sizes.length || colors.length) {
    pendingProduct = product;
    $("optionsProductName").textContent = productName(product);
    const fields = [];
    if (sizes.length) fields.push('<label for="productSize">Size</label><select id="productSize" required><option value="">Choose size</option>' + sizes.map(v => '<option value="' + escapeHTML(v) + '">' + escapeHTML(v) + '</option>').join("") + '</select>');
    if (colors.length) fields.push('<label for="productColor">Color</label><select id="productColor" required><option value="">Choose color</option>' + colors.map(v => '<option value="' + escapeHTML(v) + '">' + escapeHTML(v) + '</option>').join("") + '</select>');
    $("productOptionFields").innerHTML = fields.join("");
    $("productOptionsModal").classList.add("show");
    return;
  }
  addProductToCart(product, "", "");
}

function addProductToCart(product, size, color) {
  const totalForProduct = cart.filter(item => String(item.id) === String(product.id)).reduce((sum,item) => sum + Number(item.quantity || 0),0);
  if (totalForProduct >= Number(product.stock)) {
    showToast(language === "bn" ? "পর্যাপ্ত স্টক নেই।" : "Not enough stock.", "warning");
    return;
  }
  const existing = cart.find(item => String(item.id) === String(product.id) && String(item.size || "") === size && String(item.color || "") === color);
  if (existing) existing.quantity++;
  else cart.push({id:product.id,name:productName(product),price:productPrice(product),image_url:product.image_url||"",quantity:1,size,color});
  saveCart();
  $("productOptionsModal")?.classList.remove("show");
  pendingProduct = null;
  showToast(language === "bn" ? "পণ্যটি কার্টে যোগ হয়েছে।" : "Product added to your bag.", "success");
  openCart();
}

function openCheckout() {
  if (!cart.length) { showToast(language === "bn" ? "আপনার কার্ট খালি।" : "Your shopping bag is empty.", "warning"); return; }
  if (!token || !currentUser) {
    closeCart(); setAuthMode("login"); openLogin();
    showToast(language === "bn" ? "অর্ডার করতে প্রথমে লগইন করুন।" : "Please log in before checkout.", "warning");
    return;
  }
  $("checkoutName").value = currentUser.name || currentUser.full_name || "";
  $("checkoutPhone").value = currentUser.phone || "";
  $("checkoutTotal").textContent = money(cart.reduce((sum,item)=>sum+Number(item.price||0)*Number(item.quantity||1),0));
  closeCart();
  $("checkoutModal").classList.add("show");
}

let checkoutStep=1;
function showCheckoutStep(step){
 checkoutStep=step;
 document.querySelectorAll("[data-checkout-step]").forEach(el=>{el.hidden=Number(el.dataset.checkoutStep)!==step;});
 const label=$("checkoutStepLabel"),bar=$("checkoutProgressBar");
 if(label)label.textContent=(language==="bn"?"ধাপ ":"STEP ")+step+(language==="bn"?" / ৩":" OF 3");
 if(bar)bar.style.width=(step/3*100)+"%";
 if(step===3){
  const review=$("checkoutReview");
  if(review)review.innerHTML=cart.map(item=>'<div class="checkout-review-row"><span>'+escapeHTML(item.name)+' × '+Number(item.quantity||1)+'</span><strong>'+money(Number(item.price||0)*Number(item.quantity||1))+'</strong></div>').join("");
 }
}
function validateCheckoutStep(step){
 const section=document.querySelector('[data-checkout-step="'+step+'"]');
 if(!section)return true;
 const fields=[...section.querySelectorAll("input,textarea,select")];
 for(const field of fields){if(!field.checkValidity()){field.reportValidity();return false;}}
 return true;
}
function openCheckout() {
 if(!cart.length){showToast(language==="bn"?"আপনার কার্ট খালি।":"Your shopping bag is empty.","warning");return;}
 if(!token||!currentUser){closeCart();setAuthMode("login");openLogin();showToast(language==="bn"?"অর্ডার করতে প্রথমে লগইন করুন।":"Please log in before checkout.","warning");return;}
 $("checkoutName").value=currentUser.name||currentUser.full_name||"";
 $("checkoutPhone").value=currentUser.phone||"";
 $("checkoutTotal").textContent=money(cart.reduce((sum,item)=>sum+Number(item.price||0)*Number(item.quantity||1),0));
 closeCart();showCheckoutStep(1);$("checkoutModal").classList.add("show");
}
async function submitCheckout(event){
 event.preventDefault();
 if(!validateCheckoutStep(3))return;
 if(!cart.length){showToast("Your cart is empty.","warning");return;}
 const button=$("placeOrderBtn");button.disabled=true;button.textContent=language==="bn"?"অর্ডার পাঠানো হচ্ছে...":"PLACING ORDER...";
 try{
  const result=await api("/api/orders",{method:"POST",body:JSON.stringify({
   customer_name:$("checkoutName").value.trim(),phone:$("checkoutPhone").value.trim(),
   address:$("checkoutAddress").value.trim(),district:$("checkoutDistrict").value.trim(),
   payment_method:$("checkoutPayment").value,
   items:cart.map(item=>({product_id:item.id,quantity:Number(item.quantity),selected_size:item.size||"",selected_color:item.color||""}))
  })});
  cart=[];saveCart();$("checkoutForm").reset();$("checkoutModal").classList.remove("show");
  showToast((language==="bn"?"অর্ডার সফল হয়েছে। অর্ডার নম্বর: ":"Order placed successfully. Order number: ")+(result.order_code||result.order_id),"success",6000);
 }catch(error){showToast(error.message||"Order could not be placed.","error",6000);}
 finally{button.disabled=false;button.textContent=language==="bn"?"অর্ডার নিশ্চিত করুন":"PLACE ORDER";}
}
let editingCartIndex=-1;
function openCartEditor(i){
 const item=cart[i];if(!item)return;editingCartIndex=i;const p=products.find(x=>String(x.id)===String(item.id));
 const sizes=Array.isArray(p?.sizes)?p.sizes:[],colors=Array.isArray(p?.colors)?p.colors:[];
 let html='<p class="cart-edit-product">'+escapeHTML(item.name)+'</p>';
 if(sizes.length)html+='<label>Size</label><select id="editCartSize">'+sizes.map(v=>'<option '+(v===item.size?"selected":"")+' value="'+escapeHTML(v)+'">'+escapeHTML(v)+'</option>').join("")+'</select>';
 if(colors.length)html+='<label>Color</label><select id="editCartColor">'+colors.map(v=>'<option '+(v===item.color?"selected":"")+' value="'+escapeHTML(v)+'">'+escapeHTML(v)+'</option>').join("")+'</select>';
 html+='<label>Quantity</label><input id="editCartQty" type="number" min="1" max="'+Number(p?.stock||99)+'" value="'+Number(item.quantity||1)+'">';
 $("cartEditFields").innerHTML=html;$("cartEditModal").classList.add("show");
}
function saveCartEditor(){
 const item=cart[editingCartIndex];if(!item)return;const p=products.find(x=>String(x.id)===String(item.id)),qty=Number($("editCartQty").value);
 if(!Number.isInteger(qty)||qty<1||qty>Number(p?.stock??99)){showToast("Please enter a valid quantity within stock.","warning");return;}
 item.quantity=qty;item.size=$("editCartSize")?.value??item.size??"";item.color=$("editCartColor")?.value??item.color??"";
 saveCart();$("cartEditModal").classList.remove("show");editingCartIndex=-1;showToast("Cart updated successfully.","success");
}
function openProductDetails(id){
 const p=products.find(x=>String(x.id)===String(id));if(!p)return;
 const body=$("productDetailBody");body.innerHTML="";
 const layout=document.createElement("div");layout.className="product-detail-layout";
 const gallery=document.createElement("div");gallery.className="product-detail-gallery";
 const main=document.createElement("img");main.className="product-detail-main-image";main.alt=productName(p);
 const rawImages=Array.isArray(p.images)?p.images:(Array.isArray(p.gallery)?p.gallery:[]);
 let images=[p.image_url,...rawImages].filter(Boolean).map(x=>typeof x==="string"?x:(x.url||x.image_url||"")).filter(Boolean);
 images=[...new Set(images)];
 if(!images.length)images=[""];
 main.src=images[0];
 gallery.append(main);
 if(images.length>1){
  const thumbs=document.createElement("div");thumbs.className="product-detail-thumbnails";
  images.forEach((src,index)=>{const t=document.createElement("button");t.type="button";t.className="product-detail-thumb"+(index===0?" active":"");t.setAttribute("aria-label","View product image "+(index+1));const im=document.createElement("img");im.src=src;im.alt=productName(p)+" "+(index+1);t.append(im);t.addEventListener("click",()=>{main.src=src;thumbs.querySelectorAll("button").forEach(b=>b.classList.remove("active"));t.classList.add("active");});thumbs.append(t);});
  gallery.append(thumbs);
 }
 const info=document.createElement("div");info.className="product-detail-info";
 const title=document.createElement("h2");title.textContent=productName(p);
 const price=document.createElement("strong");price.className="detail-price";price.textContent=money(productPrice(p));
 const desc=document.createElement("p");desc.className="detail-description";desc.textContent=language==="bn"?(p.description_bn||p.description_en||""):(p.description_en||p.description_bn||"");
 const attrs=document.createElement("p");attrs.className="detail-meta";attrs.textContent=(language==="bn"?"সাইজ: ":"Sizes: ")+(Array.isArray(p.sizes)?p.sizes.join(", "):"—")+" | "+(language==="bn"?"রং: ":"Colors: ")+(Array.isArray(p.colors)?p.colors.join(", "):"—");
 const stock=document.createElement("p");stock.className="detail-stock";stock.textContent=Number(p.stock)>0?(language==="bn"?"স্টকে আছে":"In stock"):(language==="bn"?"স্টক শেষ":"Out of stock");
 const count=document.createElement("p");count.className="detail-image-count";count.textContent=images.length+" "+(language==="bn"?"টি ছবি":"product images");
 const button=document.createElement("button");button.className="primary-btn full-btn";button.type="button";button.textContent=language==="bn"?"কার্টে যোগ করুন":"ADD TO BAG";button.disabled=Number(p.stock)<=0;button.addEventListener("click",()=>{$("productDetailModal").classList.remove("show");addToCart(p.id);});
 info.append(title,price,desc,attrs,stock,count,button);layout.append(gallery,info);body.append(layout);$("productDetailModal").classList.add("show");
}
// ======================================
// PRODUCTS
// ======================================

function renderProducts() {
 const grid=$("productGrid"); if(!grid)return;
 const search=($("searchInput")?.value||"").trim().toLowerCase();
 const category=$("categoryFilter")?.value||"", sort=$("sortFilter")?.value||"latest";
 let filtered=products.filter(p=>{
  const name=(String(p.name_en||"")+" "+String(p.name_bn||"")).toLowerCase();
  const brand=String(p.brand||"").toLowerCase();
  const catName=String(p.category_name_en||p.category_name_bn||p.category_name||p.category||"").toLowerCase();
  const selected=categories.find(x=>String(x.id)===category||String(x.slug)===category);
  const matches=!category||String(p.category_id||"")===category||catName===String(selected?.name_en||"").toLowerCase()||catName===String(selected?.name_bn||"").toLowerCase()||catName===category.toLowerCase();
  return (name.includes(search)||brand.includes(search))&&matches;
 });
 if(sort==="low")filtered.sort((x,y)=>productPrice(x)-productPrice(y));
 else if(sort==="high")filtered.sort((x,y)=>productPrice(y)-productPrice(x));
 else filtered.sort((x,y)=>String(y.created_at||"").localeCompare(String(x.created_at||"")));
 if(!filtered.length){grid.innerHTML='<div class="empty-message">'+(language==="bn"?"এই ক্যাটাগরিতে কোনো পণ্য পাওয়া যায়নি।":"No products found in this category.")+'</div>';return;}
 grid.innerHTML=filtered.map(p=>{
  const name=productName(p),price=productPrice(p),old=Number(p.compare_price||0),img=p.image_url||"";
  return '<article class="product-card"><button type="button" class="product-view-trigger" data-view="'+escapeHTML(p.id)+'"><img class="product-image" src="'+escapeHTML(img)+'" alt="'+escapeHTML(name)+'" loading="lazy"></button><div class="product-info"><button type="button" class="product-name-trigger" data-view="'+escapeHTML(p.id)+'"><h3>'+escapeHTML(name)+'</h3></button><div><span class="product-price">'+money(price)+'</span>'+(old>price?'<span class="product-old-price">'+money(old)+'</span>':'')+'</div><button class="primary-btn" type="button" data-add="'+escapeHTML(p.id)+'">'+(language==="bn"?"কার্টে যোগ করুন":"ADD TO BAG")+'</button></div></article>';
 }).join("");
}

function categoryPhoto(cat,index){
 const label=String(cat.name_en||cat.name_bn||cat.slug||"").toLowerCase();
 if(cat.image_url)return cat.image_url;
 if(/men|male/.test(label))return "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=900&auto=format&fit=crop";
 if(/women|female|dress/.test(label))return "https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=900&auto=format&fit=crop";
 if(/shoe|footwear/.test(label))return "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=900&auto=format&fit=crop";
 if(/bag|accessor/.test(label))return "https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=900&auto=format&fit=crop";
 if(/watch/.test(label))return "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=900&auto=format&fit=crop";
 if(/shirt|top/.test(label))return "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=900&auto=format&fit=crop";
 return ["https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=900&auto=format&fit=crop","https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=900&auto=format&fit=crop","https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=900&auto=format&fit=crop"][index%3];
}
function renderCategoryCards(){
 const grid=$("categoryGrid");if(!grid)return;
 if(!categories.length){grid.innerHTML='<div class="empty-message">No categories available.</div>';return;}
 grid.innerHTML=categories.map((cat,i)=>{
  const label=language==="bn"?(cat.name_bn||cat.name_en):(cat.name_en||cat.name_bn);
  const photo=categoryPhoto(cat,i);
  return '<button type="button" class="category-card category-card-dynamic" data-category-id="'+escapeHTML(cat.id)+'"><span class="category-art category-photo" style="background-image:url(&quot;'+escapeHTML(photo)+'&quot;)"><span class="category-photo-shade"></span></span><span class="category-card-name">'+escapeHTML(label)+'</span><span class="category-discover">'+(language==="bn"?"পণ্য দেখুন":"DISCOVER")+'</span></button>';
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

    showToast(
      language === "bn" ? "পণ্য লোড করা যায়নি।" : "Could not load products.",
      "error"
    );
  }
}

async function loadCategories() {
  try {
    const data = await api("/api/categories");

    categories = Array.isArray(data) ? data : data.categories || [];
    const select=$("categoryFilter");
    if(select){const current=select.value;select.innerHTML='<option value="">'+(language==="bn"?"সব ক্যাটাগরি":"All Categories")+'</option>'+categories.map(x=>'<option value="'+escapeHTML(x.id)+'">'+escapeHTML(language==="bn"?(x.name_bn||x.name_en):(x.name_en||x.name_bn))+'</option>').join("");if(categories.some(x=>String(x.id)===current))select.value=current;}
    renderCategoryCards();renderProducts();

  } catch (error) {
    console.error("Categories Error:", error);

    showToast(
      language === "bn"
        ? "ক্যাটাগরি লোড করা যায়নি।"
        : "Could not load categories.",
      "error"
    );
  }
}

// ======================================
// CART DRAWER
// ======================================

function openCart() {
  $("cartDrawer")?.classList.add("show");
  $("cartOverlay")?.classList.add("show");
}

function closeCart() {
  $("cartDrawer")?.classList.remove("show");
  $("cartOverlay")?.classList.remove("show");
}

// ======================================
// LOGIN MODAL
// ======================================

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
      ? (language === "bn" ? "নতুন অ্যাকাউন্ট তৈরি করুন" : "Create Account")
      : (language === "bn" ? "আবার স্বাগতম" : "Welcome Back");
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

  if (message) message.textContent = "";
}

// ======================================
// LOGIN & REGISTER
// ======================================

async function handleAuth(event) {
  event.preventDefault();

  const isRegister = authMode === "register";
  const name = $("authName")?.value.trim() || "";
  const email = $("authEmail")?.value.trim() || "";
  const password = $("authPassword")?.value || "";

  const button = $("authSubmit");
  const message = $("authMessage");

  if (isRegister && !name) {
    showToast(
      language === "bn" ? "আপনার নাম লিখুন।" : "Please enter your name.",
      "warning"
    );
    return;
  }

  if (!email || !password) {
    showToast(
      language === "bn"
        ? "ইমেইল ও পাসওয়ার্ড দিন।"
        : "Please enter your email and password.",
      "warning"
    );
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = language === "bn" ? "অপেক্ষা করুন..." : "PLEASE WAIT...";
  }

  if (message) message.textContent = "";

  try {
    const endpoint = isRegister ? "/api/register" : "/api/login";

    const body = isRegister
      ? { name, email, password }
      : { email, password };

    const data = await api(endpoint, {
      method: "POST",
      body: JSON.stringify(body)
    });

    const newToken = data.token || data.accessToken;

    if (!newToken) {
      throw new Error("Server did not return a login token.");
    }

    token = newToken;
    localStorage.setItem("nooraa-token", token);

    currentUser = getUser(data);

    if (!currentUser) {
      const me = await api("/api/me");
      currentUser = me.user || me;
    }

    if (!currentUser || !currentUser.role) {
      throw new Error("User information could not be verified.");
    }

    closeLogin();
    updateLoginButton();

    if (String(currentUser.role).toLowerCase() === "admin") {
      showToast(
        language === "bn" ? "অ্যাডমিন লগইন সফল হয়েছে।" : "Admin login successful.",
        "success"
      );

      setTimeout(() => {
        window.location.href = "admin.html";
      }, 900);

      return;
    }

    showToast(
      isRegister
        ? (language === "bn"
            ? "আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে।"
            : "Your account has been created successfully.")
        : (language === "bn" ? "লগইন সফল হয়েছে।" : "Login successful."),
      "success"
    );

  } catch (error) {
    console.error("Authentication Error:", error);

    token = null;
    currentUser = null;

    localStorage.removeItem("nooraa-token");

    showToast(
      error.message ||
        (language === "bn"
          ? "লগইন করা যায়নি। আবার চেষ্টা করুন।"
          : "Authentication failed. Please try again."),
      "error",
      5000
    );

    if (message) message.textContent = "";

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = authMode === "register"
        ? (language === "bn" ? "রেজিস্টার করুন" : "REGISTER")
        : (language === "bn" ? "লগইন করুন" : "LOGIN");
    }
  }
}

// ======================================
// CHECK LOGIN SESSION
// ======================================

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

  } catch (error) {
    console.error("Session Error:", error);

    token = null;
    currentUser = null;

    localStorage.removeItem("nooraa-token");

    updateLoginButton();

    showToast(
      language === "bn"
        ? "আপনার লগইন সেশন শেষ হয়েছে। আবার লগইন করুন।"
        : "Your login session has expired. Please log in again.",
      "warning",
      4500
    );
  }
}

// ======================================
// CUSTOMER PROFILE MENU
// ======================================

function updateLoginButton() {
  const button = $("loginBtn");
  if (!button) return;

  button.textContent = "♙";

  button.title = currentUser
    ? currentUser.name || currentUser.email || "Account"
    : "Login";
}

function closeProfileMenu() {
  $("nooraa-profile-menu")?.remove();
}

function openProfileMenu() {
  closeProfileMenu();

  const menu = document.createElement("div");
  menu.id = "nooraa-profile-menu";

  Object.assign(menu.style, {
    position: "absolute",
    top: "65px",
    right: "15px",
    width: "220px",
    background: "#191916",
    border: "1px solid #b99a55",
    borderRadius: "12px",
    padding: "10px",
    zIndex: "99999",
    boxShadow: "0 12px 35px rgba(0,0,0,.35)"
  });

  const isBn = language === "bn";

  const items = [
    {
      label: isBn ? "আমার ড্যাশবোর্ড" : "My Dashboard",
      action: () => {
        window.location.href = "customer.html";
      }
    },
    {
      label: isBn ? "আমার অর্ডার" : "My Orders",
      action: () => {
        window.location.href = "customer.html#orders";
      }
    },
    {
      label: isBn ? "লগআউট" : "Logout",
      action: async () => {
        closeProfileMenu();

        const confirmed = await showConfirm(
          isBn
            ? "আপনি কি লগআউট করতে চান?"
            : "Do you want to log out?",
          isBn ? "লগআউট নিশ্চিত করুন" : "Confirm Logout"
        );

        if (confirmed) {
          token = null;
          currentUser = null;

          localStorage.removeItem("nooraa-token");

          updateLoginButton();

          showToast(
            isBn
              ? "আপনি সফলভাবে লগআউট করেছেন।"
              : "You have logged out successfully.",
            "success"
          );
        }
      }
    }
  ];

  items.forEach((item, index) => {
    const button = document.createElement("button");

    button.type = "button";
    button.textContent = item.label;

    Object.assign(button.style, {
      display: "block",
      width: "100%",
      padding: "13px 12px",
      margin: "2px 0",
      background: "transparent",
      color: index === 2 ? "#d98b75" : "#fff",
      border: "0",
      borderBottom: index === 2 ? "0" : "1px solid #38352e",
      textAlign: "left",
      fontSize: "14px",
      cursor: "pointer"
    });

    button.addEventListener("click", item.action);
    menu.appendChild(button);
  });

  document.body.appendChild(menu);

  setTimeout(() => {
    document.addEventListener("click", function outsideClick(event) {
      if (
        !menu.contains(event.target) &&
        event.target !== $("loginBtn")
      ) {
        closeProfileMenu();
        document.removeEventListener("click", outsideClick);
      }
    });
  }, 0);
}

// ======================================
// LANGUAGE
// ======================================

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
    $("languageBtn").textContent = language === "en" ? "BN" : "EN";
  }

  setAuthMode(authMode);
  renderCategoryCards();
  renderProducts();
  renderCart();
}

// ======================================
// EVENT LISTENERS
// ======================================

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

    showToast(
      language === "bn" ? "ভাষা পরিবর্তন হয়েছে।" : "Language changed.",
      "success"
    );
  });

  // LOGIN BUTTON - CUSTOMER PROFILE / ADMIN
  $("loginBtn")?.addEventListener("click", () => {
    if (currentUser) {
      if (String(currentUser.role).toLowerCase() === "admin") {
        window.location.href = "admin.html";
        return;
      }

      if ($("nooraa-profile-menu")) {
        closeProfileMenu();
      } else {
        openProfileMenu();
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
    setAuthMode(authMode === "login" ? "register" : "login");
  });

  $("authForm")?.addEventListener("submit", handleAuth);

  $("authPassword")?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      $("authForm")?.requestSubmit();
    }
  });

  // CART
  $("cartBtn")?.addEventListener("click", openCart);
  $("closeCart")?.addEventListener("click", closeCart);
  $("cartOverlay")?.addEventListener("click", closeCart);

  $("cartItems")?.addEventListener("click",event=>{
    const rm=event.target.closest("[data-remove]");if(rm){cart.splice(Number(rm.dataset.remove),1);saveCart();return;}
    const q=event.target.closest("[data-qty]");if(q){const i=Number(q.dataset.qty),item=cart[i],p=products.find(x=>String(x.id)===String(item?.id));if(!item)return;const n=Number(item.quantity||1)+Number(q.dataset.step);if(n<1)return;if(n>Number(p?.stock??99)){showToast("Not enough stock","warning");return;}item.quantity=n;saveCart();return;}
    const edit=event.target.closest("[data-edit-cart]");if(edit){openCartEditor(Number(edit.dataset.editCart));return;}const view=event.target.closest("[data-view]");if(view)openProductDetails(view.dataset.view);
  });

  // PRODUCT ADD TO CART
  $("productGrid")?.addEventListener("click",event=>{
    const add=event.target.closest("[data-add]");if(add){addToCart(add.dataset.add);return;}
    const view=event.target.closest("[data-view]");if(view)openProductDetails(view.dataset.view);
  });

  // SEARCH / FILTER / SORT
  $("searchInput")?.addEventListener("input", renderProducts);
  $("categoryFilter")?.addEventListener("change", renderProducts);
  $("sortFilter")?.addEventListener("change", renderProducts);

  $("categoryGrid")?.addEventListener("click",event=>{const card=event.target.closest("[data-category-id]");if(!card)return;if($("categoryFilter"))$("categoryFilter").value=card.dataset.categoryId;renderProducts();$("products")?.scrollIntoView({behavior:"smooth",block:"start"});});

  // PRODUCT OPTIONS + CHECKOUT
  $("productOptionsForm")?.addEventListener("submit",event=>{
    event.preventDefault();
    if(!pendingProduct)return;
    addProductToCart(pendingProduct,$("productSize")?.value||"",$("productColor")?.value||"");
  });
  $("closeProductOptions")?.addEventListener("click",()=>{$("productOptionsModal").classList.remove("show");pendingProduct=null;});
  $("closeCheckout")?.addEventListener("click",()=>$("checkoutModal").classList.remove("show"));
  $("checkoutForm")?.addEventListener("submit",submitCheckout);
  document.querySelectorAll("[data-next-step]").forEach(b=>b.addEventListener("click",()=>{if(validateCheckoutStep(checkoutStep))showCheckoutStep(Number(b.dataset.nextStep));}));
  document.querySelectorAll("[data-prev-step]").forEach(b=>b.addEventListener("click",()=>showCheckoutStep(Number(b.dataset.prevStep))));
  $("checkoutBtn")?.addEventListener("click",openCheckout);
  $("closeProductDetail")?.addEventListener("click",()=>$("productDetailModal").classList.remove("show"));
  $("closeCartEdit")?.addEventListener("click",()=>$("cartEditModal").classList.remove("show"));
  $("saveCartEdit")?.addEventListener("click",saveCartEditor);
  $("cartEditModal")?.addEventListener("click",e=>{if(e.target.id==="cartEditModal")e.target.classList.remove("show");});
  $("productDetailModal")?.addEventListener("click",e=>{if(e.target.id==="productDetailModal")e.target.classList.remove("show");});
}

async function loadStoreSettings(){
  try{
    const data=await api("/api/store-settings");
    const settings=data.settings||{};
    const name=String(settings.store_name||"NOORAA").trim()||"NOORAA";
    document.title=name+" | Premium Fashion";
    document.querySelectorAll(".logo").forEach(logo=>{
      if(logo.firstChild)logo.firstChild.textContent=name;
    });
  }catch(error){console.warn("Store settings unavailable:",error);}
}

// ======================================
// START WEBSITE
// ======================================

async function init() {
  bindEvents();

  setLanguage(language);

  renderCart();
  updateLoginButton();

  await Promise.all([
    loadCategories(),
    loadProducts(),
    loadStoreSettings()
  ]);

  await checkLogin();
}

document.addEventListener("DOMContentLoaded", init);

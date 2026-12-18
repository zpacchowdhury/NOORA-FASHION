
const API_BASE = "";

let products = [];
let categories = [];
const PRODUCT_PAGE_SIZE = 12;
let productsVisibleCount = PRODUCT_PAGE_SIZE;
let searchRenderTimer = null;
let cart = JSON.parse(localStorage.getItem("nooraa-cart") || "[]");
let token = localStorage.getItem("nooraa-token");
let currentUser = (() => { try { return JSON.parse(localStorage.getItem("nooraa-user") || "null"); } catch { return null; } })();
let language = localStorage.getItem("nooraa-language") || "en";
let authMode = "login";
let pendingProduct = null;
let appliedCoupon = null;
let couponBusy = false;

const $ = id => document.getElementById(id);

// ======================================
// SHARED NOORAA PREMIUM POPUPS
// ======================================
function showToast(message,type="success",duration=3200){
  if(window.NooraaPopups)return NooraaPopups.toast(message,type,duration);
  console[type==="error"?"error":"log"](message);
}
function showConfirm(message,title){
  return window.NooraaPopups
    ? NooraaPopups.confirm(message,title||(language==="bn"?"নিশ্চিত করুন":"Please Confirm"))
    : Promise.resolve(false);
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
    const error = new Error(data.error || data.message || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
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
 if($("cartCount"))$("cartCount").textContent=count;
 if($("cartTotal"))$("cartTotal").textContent=money(total);
 const box=$("cartItems");if(!box)return;
 if(!cart.length){box.innerHTML='<div class="empty-message"><span class="cart-empty-icon">♧</span><strong>Your bag is waiting</strong><small>Discover something beautiful.</small></div>';return;}
 box.innerHTML=cart.map((item,i)=>{
  const qty=Number(item.quantity||1);
  return '<article class="cart-item cart-item-premium">'+
   '<div class="cart-item-image-button"><img src="'+escapeHTML(item.image_url||"")+'" alt="'+escapeHTML(item.name)+'" onerror="this.style.display=\'none\'"></div>'+
   '<div class="cart-item-info">'+
    '<h4 class="cart-item-title">'+escapeHTML(item.name)+'</h4>'+
    '<p class="cart-item-price"><strong>'+money(item.price)+'</strong><span>× '+qty+'</span></p>'+
    '<div class="cart-variant-chips">'+
     (item.size?'<span class="cart-variant-chip"><i>⌑</i>'+escapeHTML(item.size)+'</span>':'')+
     (item.color?'<span class="cart-variant-chip"><i class="cart-color-dot">●</i>'+escapeHTML(item.color)+'</span>':'')+
    '</div>'+
    '<div class="cart-item-actions">'+
     '<div class="quantity-control" aria-label="Quantity controls"><button type="button" data-qty="'+i+'" data-step="-1" aria-label="Decrease quantity">−</button><strong>'+qty+'</strong><button type="button" data-qty="'+i+'" data-step="1" aria-label="Increase quantity">+</button></div>'+
     '<button type="button" data-edit-cart="'+i+'" class="cart-edit-btn"><span aria-hidden="true">✎</span> Edit</button>'+
     '<button type="button" data-remove="'+i+'" class="cart-remove-btn"><span aria-hidden="true">⌫</span> Remove</button>'+
    '</div></div></article>';
 }).join("");
}
function addToCart(id, size="", color="", sourceCard=null) {
  const product = products.find(p => String(p.id) === String(id));
  if (!product) { showToast(language === "bn" ? "পণ্যটি পাওয়া যায়নি।" : "Product not found.", "error"); return; }
  if (Number(product.stock) <= 0) { showToast(language === "bn" ? "এই পণ্যটি স্টকে নেই।" : "This product is out of stock.", "warning"); return; }
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  const colors = Array.isArray(product.colors) ? product.colors : [];
  if (sizes.length && !size) { showToast(language === "bn" ? "সাইজ নির্বাচন করুন।" : "Please choose a size.", "warning"); return; }
  if (colors.length && !color) { showToast(language === "bn" ? "রং নির্বাচন করুন।" : "Please choose a color.", "warning"); return; }
  addProductToCart(product, size, color, sourceCard);
}

function addProductToCart(product, size, color, sourceCard=null) {
  const totalForProduct = cart.filter(item => String(item.id) === String(product.id)).reduce((sum,item) => sum + Number(item.quantity || 0),0);
  if (totalForProduct >= Number(product.stock)) {
    showToast(language === "bn" ? "এই পণ্যের পর্যাপ্ত স্টক নেই।" : "Not enough stock for this product.", "warning");
    return;
  }
  const existing = cart.find(item => String(item.id) === String(product.id) && String(item.size || "") === size && String(item.color || "") === color);
  if (existing) existing.quantity++;
  else cart.push({id:product.id,name:productName(product),price:productPrice(product),image_url:product.image_url||"",quantity:1,size,color});
  saveCart();
  $("productOptionsModal")?.classList.remove("show");
  pendingProduct = null;
  if (sourceCard) {
    sourceCard.querySelector(".product-added-popup")?.remove();
    const popup=document.createElement("div");
    popup.className="product-added-popup";
    popup.innerHTML='<span class="product-added-check">✓</span><strong>'+(language==="bn"?"অ্যাড কার্ট":"ADD TO CART")+'</strong>';
    sourceCard.appendChild(popup);
    setTimeout(()=>popup.remove(),850);
  } else {
    showToast(language === "bn" ? "✓ পণ্যটি আপনার কার্টে যোগ হয়েছে।" : "✓ Added to your bag.", "success", 2500);
  }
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
  loadCheckoutAddresses();
}

let checkoutAddresses=[];
async function loadCheckoutAddresses(){
 const wrap=$("checkoutSavedAddressWrap"),select=$("checkoutSavedAddress");
 if(!wrap||!select||!token)return;
 try{
  const data=await api("/api/addresses");
  checkoutAddresses=Array.isArray(data.addresses)?data.addresses:[];
  select.innerHTML='<option value="">Enter a new address</option>'+checkoutAddresses.map(a=>'<option value="'+escapeHTML(a.id)+'">'+escapeHTML(a.label||"Address")+' — '+escapeHTML(a.address||"")+'</option>').join("");
  wrap.style.display=checkoutAddresses.length?"block":"none";
  const preferred=checkoutAddresses.find(a=>Number(a.is_default)===1)||checkoutAddresses[0];
  if(preferred){
   select.value=String(preferred.id);
   fillCheckoutAddress(preferred);
  }
 }catch(error){
  checkoutAddresses=[];
  wrap.style.display="none";
  console.warn("Saved addresses unavailable:",error);
 }
}
const BD_DISTRICTS={
 Barishal:["Barguna","Barishal","Bhola","Jhalokati","Patuakhali","Pirojpur"],
 Chattogram:["Bandarban","Brahmanbaria","Chandpur","Chattogram","Cumilla","Cox's Bazar","Feni","Khagrachhari","Lakshmipur","Noakhali","Rangamati"],
 Dhaka:["Dhaka","Faridpur","Gazipur","Gopalganj","Kishoreganj","Madaripur","Manikganj","Munshiganj","Narayanganj","Narsingdi","Rajbari","Shariatpur","Tangail"],
 Khulna:["Bagerhat","Chuadanga","Jashore","Jhenaidah","Khulna","Kushtia","Magura","Meherpur","Narail","Satkhira"],
 Mymensingh:["Jamalpur","Mymensingh","Netrokona","Sherpur"],
 Rajshahi:["Bogura","Joypurhat","Naogaon","Natore","Chapainawabganj","Pabna","Rajshahi","Sirajganj"],
 Rangpur:["Dinajpur","Gaibandha","Kurigram","Lalmonirhat","Nilphamari","Panchagarh","Rangpur","Thakurgaon"],
 Sylhet:["Habiganj","Moulvibazar","Sunamganj","Sylhet"]
};
function populateCheckoutDistricts(division,selected=""){
 const select=$("checkoutDistrict");if(!select)return;
 const districts=BD_DISTRICTS[division]||[];
 select.innerHTML='<option value="">জেলা নির্বাচন করুন / Select District</option>'+districts.map(d=>'<option value="'+escapeHTML(d)+'">'+escapeHTML(d)+'</option>').join("");
 select.disabled=!districts.length;
 if(selected&&districts.includes(selected))select.value=selected;
}
$("checkoutDivision")?.addEventListener("change",()=>populateCheckoutDistricts($("checkoutDivision").value));
function fillCheckoutAddress(address){
 if(!address)return;
 $("checkoutName").value=address.customer_name||$("checkoutName").value;
 $("checkoutPhone").value=address.phone||$("checkoutPhone").value;
 const districtText=String(address.district||"");
 const parts=districtText.split(" / ");
 const division=parts.length>1?parts[0]:"";
 const district=parts.length>1?parts.slice(1).join(" / "):"";
 $("checkoutDivision").value=Object.prototype.hasOwnProperty.call(BD_DISTRICTS,division)?division:"";
 populateCheckoutDistricts($("checkoutDivision").value,district);
 if(!districtText.includes(" / ")&&districtText){
  $("checkoutDistrict").insertAdjacentHTML("beforeend",'<option value="'+escapeHTML(districtText)+'">'+escapeHTML(districtText)+' (Saved)</option>');
  $("checkoutDistrict").disabled=false;$("checkoutDistrict").value=districtText;
 }
 const addressParts=String(address.address||"").split(" | ");
 const readPart=prefix=>{const found=addressParts.find(part=>part.toLowerCase().startsWith(prefix.toLowerCase()));return found?found.slice(prefix.length).trim():"";};
 $("checkoutThana").value=readPart("Thana:");
 $("checkoutAddress").value=readPart("Address:")||String(address.address||"");
 $("checkoutLandmark").value=readPart("Landmark:");
}
$("checkoutSavedAddress")?.addEventListener("change",()=>{
 const address=checkoutAddresses.find(a=>String(a.id)===$("checkoutSavedAddress").value);
 if(address)fillCheckoutAddress(address);
 else{$("checkoutDivision").value="";populateCheckoutDistricts("");$("checkoutThana").value="";$("checkoutAddress").value="";$("checkoutLandmark").value="";}
});

let checkoutStep=1;
function checkoutSubtotal(){return cart.reduce((sum,item)=>sum+Number(item.price||0)*Number(item.quantity||1),0);}
function checkoutDiscount(){return appliedCoupon?Math.round(checkoutSubtotal()*Number(appliedCoupon.discount_percent||0))/100:0;}
function renderCheckoutTotals(){
 const subtotal=checkoutSubtotal(),discount=checkoutDiscount(),total=Math.max(0,subtotal-discount),review=$("checkoutReview");
 if(review){
  review.innerHTML=cart.map(item=>'<div class="checkout-review-row"><span>'+escapeHTML(item.name)+' × '+Number(item.quantity||1)+'</span><strong>'+money(Number(item.price||0)*Number(item.quantity||1))+'</strong></div>').join("")
   +'<div class="checkout-review-row"><span>'+(language==="bn"?"সাবটোটাল":"Subtotal")+'</span><strong>'+money(subtotal)+'</strong></div>'
   +(discount>0?'<div class="checkout-review-row coupon-discount-row"><span>'+(language==="bn"?"কুপন ছাড়":"Coupon discount")+' ('+escapeHTML(appliedCoupon.code)+' · '+Number(appliedCoupon.discount_percent)+'%)</span><strong>−'+money(discount)+'</strong></div>':'')   +'<div class="checkout-review-row checkout-grand-total"><span>'+(language==="bn"?"সর্বমোট":"Total")+'</span><strong>'+money(total)+'</strong></div>';
 }
 if($("checkoutTotal"))$("checkoutTotal").textContent=money(total);
 if($("checkoutTotalPayment"))$("checkoutTotalPayment").textContent=money(total);
}
function showCheckoutStep(step){
 checkoutStep=step;
 document.querySelectorAll("[data-checkout-step]").forEach(el=>{el.hidden=Number(el.dataset.checkoutStep)!==step;});
 const label=$("checkoutStepLabel"),bar=$("checkoutProgressBar");
 if(label)label.textContent=(language==="bn"?"ধাপ ":"STEP ")+step+(language==="bn"?" / ৫":" OF 5");
 if(bar)bar.style.width=(step/5*100)+"%";
 if(step===3)renderCheckoutTotals();
}
async function applyCheckoutCoupon(){
 const input=$("checkoutCouponCode"),button=$("applyCheckoutCoupon"),status=$("checkoutCouponStatus"),code=String(input?.value||"").trim().toUpperCase();
 if(!code){showToast(language==="bn"?"কুপন কোড লিখুন।":"Enter a coupon code.","warning");input?.focus();return;}
 if(couponBusy)return;
 couponBusy=true;if(button){button.disabled=true;button.textContent=language==="bn"?"যাচাই হচ্ছে...":"Checking...";}
 try{
  const result=await api("/api/coupons/check",{method:"POST",body:JSON.stringify({code})});
  if(!result.valid)throw new Error(result.error||"Coupon is not valid.");
  appliedCoupon={code:result.code||code,discount_percent:Number(result.discount_percent)};
  if(status){status.textContent=language==="bn"?"কুপন সফলভাবে প্রয়োগ হয়েছে।":"Coupon applied successfully.";status.dataset.state="success";}
  renderCheckoutTotals();showToast(language==="bn"?"কুপন প্রয়োগ হয়েছে।":"Coupon applied.","success");
 }catch(error){
  appliedCoupon=null;if(status){status.textContent=error.message||"Invalid coupon.";status.dataset.state="error";}
  renderCheckoutTotals();showToast(error.message||"Invalid coupon.","error");
 }finally{couponBusy=false;if(button){button.disabled=false;button.textContent=language==="bn"?"প্রয়োগ করুন":"Apply";}}
}
function removeCheckoutCoupon(){
 appliedCoupon=null;if($("checkoutCouponCode"))$("checkoutCouponCode").value="";
 if($("checkoutCouponStatus")){$("checkoutCouponStatus").textContent=language==="bn"?"কুপন সরানো হয়েছে।":"Coupon removed.";$("checkoutCouponStatus").dataset.state="";}
 renderCheckoutTotals();
}
function validateCheckoutStep(step){
 const section=document.querySelector('[data-checkout-step="'+step+'"]');
 if(!section)return true;
 const fields=[...section.querySelectorAll("input,textarea,select")];
 for(const field of fields){if(!field.checkValidity()){field.reportValidity();return false;}}
 return true;
}
async function openCheckout() {
 if(!cart.length){showToast(language==="bn"?"আপনার কার্ট খালি।":"Your shopping bag is empty.","warning");return;}
 if(!token||!currentUser){closeCart();setAuthMode("login");openLogin();showToast(language==="bn"?"অর্ডার করতে প্রথমে লগইন করুন।":"Please log in before checkout.","warning");return;}
 $("checkoutName").value=currentUser.name||currentUser.full_name||"";
 $("checkoutPhone").value=currentUser.phone||"";$("checkoutModal").classList.add("show");renderCheckoutTotals();
}
async function submitCheckout(event){
 event.preventDefault();
 if(!validateCheckoutStep(5))return;
 if(!cart.length){showToast("Your cart is empty.","warning");return;}
button.disabled=true;button.textContent=language==="bn"?"অর্ডার পাঠানো হচ্ছে...":"PLACING ORDER...";
 try{
  const result=await api("/api/orders",{method:"POST",body:JSON.stringify({
   customer_name:$("checkoutName").value.trim(),phone:$("checkoutPhone").value.trim(),
   address:"Thana: "+$("checkoutThana").value.trim()+" | Address: "+$("checkoutAddress").value.trim()+($("checkoutLandmark").value.trim()?" | Landmark: "+$("checkoutLandmark").value.trim():""),
   district:$("checkoutDivision").value+" / "+$("checkoutDistrict").value,
   payment_method:$("checkoutPayment").value,
   payment_transaction_id:$("checkoutTransactionId")?.value.trim().toUpperCase()||"",
   coupon_code:appliedCoupon?.code||"",
   items:cart.map(item=>({product_id:item.id,quantity:Number(item.quantity),selected_size:item.size||"",selected_color:item.color||""}))
  })});
  cart=[];appliedCoupon=null;saveCart();$("checkoutForm").reset();$("checkoutCouponStatus").textContent="";$("checkoutModal").classList.remove("show");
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
// ======================================
// PRODUCTS
// ======================================

let selectedProductId = null;

function optionButtons(id, label, values, kind) {
 if(!values.length)return "";
 const colorMap={black:"#171717",charcoal:"#343434",white:"#ffffff",ivory:"#fff4d6",cream:"#f5e6c8",offwhite:"#f4f0e6",red:"#ef3038",maroon:"#800020",burgundy:"#7b1734",wine:"#722f37",blue:"#1677e8",navy:"#172f63",skyblue:"#38bdf8",teal:"#009e9a",turquoise:"#18b7b0",green:"#19a65a",olive:"#788b25",khaki:"#b6a16b",pink:"#f28db5",rose:"#e85d8f",brown:"#87502d",beige:"#d8b98c",grey:"#8b929a",gray:"#8b929a",silver:"#c0c6cc",gold:"#d5a62e",yellow:"#f5d21b",purple:"#9347c8",lavender:"#b69be8",orange:"#f07818"};
return '<div class="choice-group '+(kind==="color"?"color-choice-group":"size-choice-group")+'"><div class="choice-buttons">'+values.map(v=>{
  const val=String(v),swatch=colorMap[val.toLowerCase()]||"#b9ad99";
  return '<button type="button" class="choice-chip '+(kind==="color"?"color-chip":"size-chip")+'" data-option-value="'+escapeHTML(val)+'" data-option-kind="'+kind+'" aria-pressed="false" title="'+escapeHTML(val)+'">'+(kind==="color"?'<span class="color-dot" style="--swatch:'+swatch+'" aria-label="'+escapeHTML(val)+'"></span>':'<span>'+escapeHTML(val)+'</span>')+'</button>';
 }).join("")+'</div></div>';
}
function selectedChoice(container, kind){
 return container?.querySelector('[data-option-kind="'+kind+'"][aria-pressed="true"]')?.dataset.optionValue||"";
}
function openProductDetails(id){
 selectedProductId=String(id);
 renderProducts();
 const panel=$("productDetailInline");
 if(panel){panel.scrollIntoView({behavior:"smooth",block:"start"});}
}
function renderProductDetail(product){
 const panel=$("productDetailInline");if(!panel)return;
 if(!product){panel.innerHTML="";panel.hidden=true;return;}
 const raw=Array.isArray(product.images)?product.images:(Array.isArray(product.gallery)?product.gallery:[]);
 const images=[...new Set([product.image_url,...raw].filter(Boolean).map(x=>typeof x==="string"?x:(x.url||x.image_url||"")).filter(Boolean))];
 const name=productName(product),sizes=Array.isArray(product.sizes)?product.sizes:[],colors=Array.isArray(product.colors)?product.colors:[];
 panel.hidden=false;
 panel.innerHTML='<div class="inline-detail-head"><span class="eyebrow">'+(language==="bn"?"পণ্যের বিস্তারিত":"PRODUCT DETAILS")+'</span><button type="button" class="inline-detail-close" id="closeInlineDetail" aria-label="Hide product details" title="">⌃</button></div><div class="inline-detail-layout"><div class="inline-detail-gallery"><img class="inline-detail-main-image" src="'+escapeHTML(images[0]||"")+'" alt="'+escapeHTML(name)+'"><div class="inline-detail-thumbs">'+images.map((src,i)=>'<button type="button" data-detail-image="'+i+'" class="'+(i===0?"active":"")+'"><img src="'+escapeHTML(src)+'" alt="'+escapeHTML(name)+' image '+(i+1)+'"></button>').join("")+'</div></div><div class="inline-detail-info"><h2>'+escapeHTML(name)+'</h2><strong class="inline-detail-price">'+money(productPrice(product))+'</strong><p class="inline-detail-description">'+escapeHTML(language==="bn"?(product.description_bn||product.description_en||""):(product.description_en||product.description_bn||""))+'</p><p class="inline-detail-stock">'+(Number(product.stock)>0?(language==="bn"?"স্টকে আছে":"In stock"):(language==="bn"?"স্টক শেষ":"Out of stock"))+'</p><div class="inline-detail-options">'+optionButtons("detailSize",language==="bn"?"সাইজ":"Size",sizes,"size")+optionButtons("detailColor",language==="bn"?"রং":"Color",colors,"color")+'</div><button type="button" class="primary-btn full-btn" data-detail-add="'+escapeHTML(product.id)+'" '+(Number(product.stock)<=0?"disabled":"")+'>'+(language==="bn"?"কার্টে যোগ করুন":"ADD TO BAG")+'</button></div></div>';
}
function renderProducts(resetPage = true) {
 const grid=$("productGrid"); if(!grid)return;
 if(resetPage) productsVisibleCount = PRODUCT_PAGE_SIZE;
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
 const selectedProduct=products.find(p=>String(p.id)===String(selectedProductId))||null;
 renderProductDetail(selectedProduct && filtered.some(p=>String(p.id)===String(selectedProduct.id))?selectedProduct:null);
 if(!filtered.length){grid.innerHTML='<div class="empty-message">'+(language==="bn"?"এই ক্যাটাগরিতে কোনো পণ্য পাওয়া যায়নি।":"No products found in this category.")+'</div>';return;}
 const visibleProducts=filtered.slice(0,productsVisibleCount);
 grid.innerHTML=visibleProducts.map(p=>{
  const name=productName(p),price=productPrice(p),old=Number(p.compare_price||0),img=p.image_url||"",sizes=Array.isArray(p.sizes)?p.sizes:[],colors=Array.isArray(p.colors)?p.colors:[];
  const sizeField=optionButtons("cardSize_"+p.id,language==="bn"?"সাইজ":"Size",sizes,"size");
  const colorField=optionButtons("cardColor_"+p.id,language==="bn"?"রং":"Color",colors,"color");
  return '<article class="product-card" data-view="'+escapeHTML(p.id)+'" role="button" tabindex="0" aria-label="View details of '+escapeHTML(name)+'"><img class="product-image" src="'+escapeHTML(img)+'" alt="'+escapeHTML(name)+'" loading="lazy"><div class="product-info"><h3>'+escapeHTML(name)+'</h3><div><span class="product-price">'+money(price)+'</span>'+(old>price?'<span class="product-old-price">'+money(old)+'</span>':'')+'</div><div class="product-card-options">'+sizeField+colorField+'</div><button class="primary-btn" type="button" data-add="'+escapeHTML(p.id)+'" '+(Number(p.stock)<=0?"disabled":"")+'>'+(language==="bn"?"কার্টে যোগ করুন":"ADD TO BAG")+'</button></div></article>';
 }).join("") + (filtered.length > productsVisibleCount ? '<button type="button" class="nooraa-load-more" data-load-more>LOAD MORE PRODUCTS <span>'+productsVisibleCount+' / '+filtered.length+'</span></button>' : "");
}

function categoryPhoto(cat,index){
 const n=String(cat.name_en||cat.name_bn||cat.slug||"").toLowerCase().trim();
 const type=/women|female|ladies|মহিলা|নারী/.test(n)?"women":/men|male|মেন|পুরুষ/.test(n)?"men":/dress|ড্রেস/.test(n)?"dress":/shirt|শার্ট/.test(n)?"shirt":/jacket|coat|জ্যাকেট|কোট/.test(n)?"jacket":/shoe|footwear|জুতা/.test(n)?"shoes":/accessor|অ্যাক্সেসরিজ|এক্সেসরিজ/.test(n)?"accessories":/bag|ব্যাগ/.test(n)?"bag":/watch|ঘড়ি/.test(n)?"watch":/top|টপস/.test(n)?"tops":"other";
 const images={ women:"https://images.unsplash.com/photo-1483985988355-763728e1935b?w=720&auto=format&fit=crop",men:"https://images.unsplash.com/photo-1516257984-b1b4d707412e?w=720&auto=format&fit=crop",dress:"https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=720&auto=format&fit=crop",shirt:"https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=720&auto=format&fit=crop",tops:"https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?w=720&auto=format&fit=crop",jacket:"https://images.unsplash.com/photo-1551028719-00167b16eac5?w=720&auto=format&fit=crop",shoes:"https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=720&auto=format&fit=crop",accessories:"https://images.unsplash.com/photo-1611652022419-a9419f74343d?w=720&auto=format&fit=crop",bag:"https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=720&auto=format&fit=crop",watch:"https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=720&auto=format&fit=crop",other:"https://images.unsplash.com/photo-1483985988355-763728e1935b?w=720&auto=format&fit=crop"};
 return images[type];
}

function renderCategoryCards(){
 const grid=$("categoryGrid");if(!grid)return;
 if(!categories.length){grid.innerHTML='<div class="empty-message">No categories available.</div>';return;}
 const categoryType=cat=>{const n=String(cat.name_en||cat.name_bn||cat.slug||"").toLowerCase().trim();if(/women|female|ladies|মহিলা|নারী/.test(n))return "women";if(/men|male|মেন|পুরুষ/.test(n))return "men";if(/dress|ড্রেস/.test(n))return "dress";if(/shirt|শার্ট/.test(n))return "shirt";if(/jacket|coat|জ্যাকেট|কোট/.test(n))return "jacket";if(/shoe|footwear|জুতা/.test(n))return "shoes";if(/top|টপস/.test(n))return "tops";if(/bag|ব্যাগ/.test(n))return "bag";if(/accessor|অ্যাক্সেসরিজ|এক্সেসরিজ/.test(n))return "accessories";return "other";};
 const rank={women:0,men:1,dress:2,shirt:3,jacket:4,shoes:5,tops:6,bag:7,other:8,accessories:9};
 const meta={
  women:{icon:"♀",en:"THE WOMENSWEAR EDIT",bn:"নারীদের বিশেষ কালেকশন"},
  men:{icon:"♂",en:"THE MENSWEAR EDIT",bn:"পুরুষদের বিশেষ কালেকশন"},
  dress:{icon:"✧",en:"DRESSES, REFINED",bn:"আভিজাত্যের ড্রেস কালেকশন"},
  shirt:{icon:"◇",en:"THE SHIRT EDIT",bn:"শার্টের বিশেষ কালেকশন"},
  jacket:{icon:"✦",en:"LAYER IN STYLE",bn:"জ্যাকেট ও কোট কালেকশন"},
  shoes:{icon:"⌁",en:"STEP INTO STYLE",bn:"স্টাইলিশ জুতার কালেকশন"},
  tops:{icon:"◇",en:"THE TOPS EDIT",bn:"স্টাইলিশ টপস কালেকশন"},
  bag:{icon:"◈",en:"BAGS, BEAUTIFULLY",bn:"আভিজাত্যপূর্ণ ব্যাগ কালেকশন"},
  accessories:{icon:"✧",en:"THE FINISHING TOUCH",bn:"আভিজাত্যপূর্ণ এক্সেসরিজ"},
  other:{icon:"◈",en:"CURATED FOR YOU",bn:"আপনার জন্য বাছাইকৃত"}
 };
 const ordered=[...categories].sort((a,b)=>rank[categoryType(a)]-rank[categoryType(b)]);
 grid.innerHTML=ordered.map((cat,i)=>{
  const label=language==="bn"?(cat.name_bn||cat.name_en):(cat.name_en||cat.name_bn);
  const photo=categoryPhoto(cat,i),type=categoryType(cat),featured=["women","men","accessories"].includes(type),m=meta[type]||meta.other;
  return '<button type="button" class="category-card category-card-dynamic'+(featured?' category-card-featured':'')+(type==="men"?' category-card-men':'')+(type==="accessories"?' category-card-accessories':'')+'" data-category-id="'+escapeHTML(cat.id)+'" aria-label="'+escapeHTML(label)+' পণ্য দেখুন"><span class="category-photo-wrap">'+(type==="jacket"?'<span class="category-split-photos"><img class="category-split-image" src="https://images.unsplash.com/photo-1551028719-00167b16eac5?w=900&auto=format&fit=crop" alt="Jackets" loading="lazy"><img class="category-split-image" src="https://images.unsplash.com/photo-1591047139829-d91aecb6caea?w=900&auto=format&fit=crop" alt="Coats" loading="lazy"></span>':'<img class="category-photo-image" src="'+escapeHTML(photo)+'" alt="'+escapeHTML(label)+'" loading="lazy">')+'<span class="category-photo-overlay"></span><span class="category-card-mark" aria-hidden="true">'+m.icon+'</span><span class="category-card-caption"><span class="category-card-kicker">'+(language==="bn"?m.bn:m.en)+'</span><span class="category-card-name">'+escapeHTML(label)+'</span><span class="category-discover">'+(language==="bn"?"কালেকশন দেখুন":"DISCOVER COLLECTION")+' <span class="category-arrow" aria-hidden="true">↗</span></span></span></span></button>';
 }).join("");
}

async function loadProducts() {
  const grid = $("productGrid");

  try {
    const data = await api("/api/products");

    products = Array.isArray(data)
      ? data
      : data.products || [];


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
    renderCategoryCards();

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
    localStorage.setItem("nooraa-user", JSON.stringify(currentUser));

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
    localStorage.removeItem("nooraa-user");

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

    localStorage.setItem("nooraa-user", JSON.stringify(currentUser));
    updateLoginButton();

  } catch (error) {
    console.error("Session Check Error:", error);

    if (error.status === 401) {
      token = null;
      currentUser = null;
      localStorage.removeItem("nooraa-token");
      localStorage.removeItem("nooraa-user");
      updateLoginButton();
      showToast(language === "bn" ? "আপনার লগইন সেশন শেষ হয়েছে। আবার লগইন করুন।" : "Your login session has expired. Please log in again.", "warning", 4500);
      return;
    }

    // Keep the saved token during temporary network/server errors.
    try { currentUser = JSON.parse(localStorage.getItem("nooraa-user") || "null"); } catch { currentUser = null; }
    updateLoginButton();
    showToast(language === "bn" ? "সার্ভার সাময়িকভাবে সাড়া দিচ্ছে না। আপনার লগইন সংরক্ষিত আছে; পরে আবার চেষ্টা করুন।" : "The server is temporarily unavailable. Your saved login has been kept; please try again shortly.", "warning", 5000);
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
          localStorage.removeItem("nooraa-user");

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

      // Customer profile icon opens the Customer Dashboard directly.
      window.location.href = "customer.html";
      return;

    } else {
      setAuthMode("login");
      openLogin();
    }
  });

  $("closeLogin")?.addEventListener("click", closeLogin);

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
    const edit=event.target.closest("[data-edit-cart]");if(edit){openCartEditor(Number(edit.dataset.editCart));return;}
  });

  // PRODUCT ADD TO CART
  $("productGrid")?.addEventListener("click",event=>{
    if(event.target.closest("[data-load-more]")){productsVisibleCount+=PRODUCT_PAGE_SIZE;renderProducts(false);return;}
    const add=event.target.closest("[data-add]");
    if(add){const id=add.dataset.add,card=add.closest(".product-card");addToCart(id,selectedChoice(card,"size"),selectedChoice(card,"color"),card);return;}
    if(event.target.closest("[data-open-cart-popup]")){openCart();return;}
    const choice=event.target.closest("[data-option-value]");
    if(choice){const group=choice.closest(".choice-group");group?.querySelectorAll("[data-option-value]").forEach(btn=>{const active=btn===choice;btn.classList.toggle("selected",active);btn.setAttribute("aria-pressed",active?"true":"false");});return;}
    if(event.target.closest("button,a,input,select,textarea"))return;
    const card=event.target.closest(".product-card[data-view]");
    if(card)openProductDetails(card.dataset.view);
  });
  $("productGrid")?.addEventListener("keydown",event=>{
    if((event.key==="Enter"||event.key===" ")&&event.target.matches(".product-card[data-view]")){event.preventDefault();openProductDetails(event.target.dataset.view);}
  });
  $("productDetailInline")?.addEventListener("click",event=>{
    if(event.target.closest("#closeInlineDetail")){selectedProductId=null;renderProducts();return;}
    const choice=event.target.closest("[data-option-value]");if(choice){const group=choice.closest(".choice-group");group?.querySelectorAll("[data-option-value]").forEach(btn=>{const active=btn===choice;btn.classList.toggle("selected",active);btn.setAttribute("aria-pressed",active?"true":"false");});return;}
    const thumb=event.target.closest("[data-detail-image]");
    if(thumb){const product=products.find(p=>String(p.id)===String(selectedProductId));if(!product)return;const raw=Array.isArray(product.images)?product.images:(Array.isArray(product.gallery)?product.gallery:[]);const imgs=[...new Set([product.image_url,...raw].filter(Boolean).map(x=>typeof x==="string"?x:(x.url||x.image_url||"")).filter(Boolean))];const img=imgs[Number(thumb.dataset.detailImage)];const main=$("productDetailInline").querySelector(".inline-detail-main-image");if(main&&img)main.src=img;$("productDetailInline").querySelectorAll("[data-detail-image]").forEach(x=>x.classList.toggle("active",x===thumb));return;}
    const add=event.target.closest("[data-detail-add]");if(add){const id=add.dataset.detailAdd,detail=$("productDetailInline");addToCart(id,selectedChoice(detail,"size"),selectedChoice(detail,"color"));}
  });

  // SEARCH / FILTER / SORT
  $("searchInput")?.addEventListener("input", () => {
    clearTimeout(searchRenderTimer);
    searchRenderTimer = setTimeout(() => renderProducts(true), 180);
  });
  $("categoryFilter")?.addEventListener("change", () => renderProducts(true));
  $("sortFilter")?.addEventListener("change", () => renderProducts(true));

  $("categoryGrid")?.addEventListener("click",event=>{
    const card=event.target.closest("button[data-category-id]");
    if(!card||!$("categoryFilter"))return;
    const categoryId=String(card.dataset.categoryId||"");
    const match=categories.find(item=>String(item.id)===categoryId);
    if(!match)return;
    $("categoryFilter").value=categoryId;
    renderProducts(true);
    history.replaceState(null,"","#products");
    $("products")?.scrollIntoView({behavior:"smooth",block:"start"});
  });

  // PRODUCT OPTIONS + CHECKOUT
  $("productOptionsForm")?.addEventListener("submit",event=>{
    event.preventDefault();
    if(!pendingProduct)return;
    addProductToCart(pendingProduct,$("productSize")?.value||"",$("productColor")?.value||"");
  });
  $("closeProductOptions")?.addEventListener("click",()=>{$("productOptionsModal").classList.remove("show");pendingProduct=null;});
  $("closeCheckout")?.addEventListener("click",()=>$("checkoutModal").classList.remove("show"));
  $("checkoutForm")?.addEventListener("submit",submitCheckout);
  $("applyCheckoutCoupon")?.addEventListener("click",applyCheckoutCoupon);
  $("removeCheckoutCoupon")?.addEventListener("click",removeCheckoutCoupon);
  $("checkoutCouponCode")?.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();applyCheckoutCoupon();}});
  document.querySelectorAll("[data-next-step]").forEach(b=>b.addEventListener("click",()=>{if(validateCheckoutStep(checkoutStep))showCheckoutStep(Number(b.dataset.nextStep));}));
  document.querySelectorAll("[data-prev-step]").forEach(b=>b.addEventListener("click",()=>showCheckoutStep(Number(b.dataset.prevStep))));
  $("checkoutBtn")?.addEventListener("click",openCheckout);
  $("closeCartEdit")?.addEventListener("click",()=>$("cartEditModal").classList.remove("show"));
  $("saveCartEdit")?.addEventListener("click",saveCartEditor);
}

async function loadPaymentMethods(){
  const select=$("checkoutPayment");
  if(!select)return;
  const transactionWrap=$("manualPaymentFields");
  const transactionInput=$("checkoutTransactionId");
  try{
    const response=await fetch("/api/payment-methods",{method:"GET",cache:"no-store",headers:{"Accept":"application/json"}});
    if(!response.ok)throw new Error("Payment options unavailable ("+response.status+")");
    const data=await response.json();
    const methods=data.methods||{};
    const labels={cod:"Cash on Delivery",bkash:"bKash",nagad:"Nagad"};
    const available=["cod","bkash","nagad"].filter(key=>methods[key]?.enabled===true);
    const previous=select.value;
    select.innerHTML=available.map(key=>'<option value="'+key+'">'+escapeHTML(methods[key].label||labels[key])+'</option>').join("");
    if(!available.length)select.innerHTML='<option value="cod">Cash on Delivery</option>';
    if(available.includes(previous))select.value=previous;

    const note=document.querySelector(".checkout-note");
    let accountBox=$("checkoutPaymentAccount");
    if(!accountBox&&note){
      accountBox=document.createElement("div");
      accountBox.id="checkoutPaymentAccount";
      accountBox.style.cssText="display:none;position:relative;margin:12px 0 14px;padding:15px 16px;border:1px solid #d8c49b;border-radius:16px;background:linear-gradient(135deg,#fffdf7 0%,#f7efdf 100%);color:#302b20;box-shadow:0 8px 22px rgba(91,68,31,.08);overflow:hidden";
      accountBox.setAttribute("aria-live","polite");
      const paymentFields=$("manualPaymentFields");
      if(paymentFields)paymentFields.insertAdjacentElement("beforebegin",accountBox);
      else note.insertAdjacentElement("afterend",accountBox);
    }
    const updateNote=()=>{
      const key=select.value,method=methods[key]||{};
      const manual=key==="bkash"||key==="nagad";
      const account=String(method.account||"").trim();
      if(transactionWrap)transactionWrap.hidden=!manual;
      if(transactionInput){
        transactionInput.required=manual;
        if(!manual)transactionInput.value="";
      }
      if(accountBox){
        accountBox.style.display=manual?"block":"none";
        const digitBoxes=account.split("").map(char=>{
          if(/[0-9]/.test(char))return '<span style="display:inline-flex;flex:1 1 0;min-width:0;align-items:center;justify-content:center;height:28px;padding:0 1px;border:1px solid #dfcfad;border-radius:5px;background:linear-gradient(180deg,#fff 0%,#f6efdf 100%);box-shadow:0 1px 3px rgba(78,59,29,.06);font-size:clamp(10px,3.2vw,13px);font-weight:800;color:#29251e">'+char+'</span>';
          return '<span style="display:inline-flex;flex:0 0 4px;align-items:center;justify-content:center;min-width:4px;height:28px;font-size:11px;font-weight:700;color:#92784a">'+escapeHTML(char)+'</span>';
        }).join("");
        accountBox.innerHTML=manual
          ? (account
              ? '<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;color:#8a7042;font-size:10px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase"><span style="display:inline-flex;align-items:center;justify-content:center;width:25px;height:25px;border-radius:8px;background:#eadfc8;font-size:14px">৳</span>'+ (language==="bn"?"এখানে পেমেন্ট পাঠান":"SEND PAYMENT TO") +'</div><div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:12px">'+digitBoxes+'</div><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><div style="color:#81745e;font-size:11px;font-weight:600">'+escapeHTML(method.label||labels[key])+' · '+(language==="bn"?"পেমেন্ট অ্যাকাউন্ট":"Payment account")+'</div><button type="button" id="copyPaymentAccount" style="display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:5px 8px;border:1px solid #c9b17f;border-radius:7px;background:#302b20;color:#fff;font-size:9px;font-weight:600;line-height:1;cursor:pointer;box-shadow:0 2px 5px rgba(48,43,32,.10)"><span aria-hidden="true" style="font-size:10px;line-height:1">▣</span>'+(language==="bn"?"কপি করুন":"COPY")+'</button></div>'
              : '<div style="font-size:13px;font-weight:600;color:#8b3e32">'+(language==="bn"?"অ্যাকাউন্ট নম্বর পাওয়া যায়নি। Admin Settings পরীক্ষা করুন।":"Account number is unavailable. Please check Admin Settings.")+'</div>')
          : "";
        const copyButton=$("copyPaymentAccount");
        if(copyButton){
          copyButton.addEventListener("click",async()=>{
            try{
              if(navigator.clipboard&&window.isSecureContext){
                await navigator.clipboard.writeText(account);
              }else{
                const temp=document.createElement("textarea");
                temp.value=account;temp.setAttribute("readonly","");
                temp.style.position="fixed";temp.style.opacity="0";
                document.body.appendChild(temp);temp.select();
                const copied=document.execCommand("copy");temp.remove();
                if(!copied)throw new Error("Copy unavailable");
              }
              copyButton.innerHTML='<span aria-hidden="true">✓</span>';
              copyButton.setAttribute("aria-label",language==="bn"?"কপি হয়েছে":"Copied");
              copyButton.title=language==="bn"?"কপি হয়েছে":"Copied";
              showToast(language==="bn"?"অ্যাকাউন্ট নম্বর কপি হয়েছে।":"Account number copied.","success",2200);
            }catch(error){
              showToast(language==="bn"?"কপি করা যায়নি। নম্বরটি হাতে কপি করুন।":"Could not copy. Please copy the number manually.","warning",3000);
            }
          });
        }
      }
      const summary=$("paymentMethodSummary");
      if(summary){
        const title=method.label||labels[key]||key;
        summary.textContent=key==="cod"
          ? (language==="bn"?"নির্বাচিত পদ্ধতি: ক্যাশ অন ডেলিভারি":"Selected method: Cash on Delivery")
          : (language==="bn"?"নির্বাচিত পদ্ধতি: "+title:"Selected method: "+title);
      }
      if(note){
        note.textContent=key==="cod"
          ? (language==="bn"?"পণ্য হাতে পেয়ে মূল্য পরিশোধ করুন।":"Pay when your order is delivered.")
          : (String(method.instructions||"").trim() ||
             (language==="bn"?"উপরের নম্বরে টাকা পাঠিয়ে Transaction ID লিখুন।":"Send the payment to the account shown above and enter the Transaction ID."));
      }
    };
    select.removeEventListener("change",select._nooraaPaymentChange||(()=>{}));
    select._nooraaPaymentChange=updateNote;
    select.addEventListener("change",updateNote);
    updateNote();
  }catch(error){
    console.warn("Payment options unavailable:",error);
    select.innerHTML='<option value="cod">Cash on Delivery</option>';
    if(transactionWrap)transactionWrap.hidden=true;
    if(transactionInput)transactionInput.required=false;
    const note=document.querySelector(".checkout-note");
    if(note)note.textContent=language==="bn"?"পেমেন্ট অপশন লোড হয়নি। পেজটি রিফ্রেশ করুন।":"Payment options could not load. Please refresh the page.";
    const accountBox=$("checkoutPaymentAccount");
    if(accountBox)accountBox.style.display="none";
  }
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
    loadProducts()
  ]);

  renderProducts(true);

  // Non-critical settings and account checks must not delay first product paint.
  Promise.allSettled([
    loadStoreSettings(),
    loadPaymentMethods(),
    checkLogin()
  ]);
}

document.addEventListener("DOMContentLoaded", init);

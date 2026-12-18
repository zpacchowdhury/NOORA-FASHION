/* NOORAA Admin unified top navigation + mobile sidebar control */
(function(){
  "use strict";
  const page=(location.pathname.split("/").pop()||"admin.html").toLowerCase();
  if(!/^admin(?:-[a-z0-9-]+)?\.html$/.test(page)||page==="admin-login.html"||page==="admin-setup.html")return;
  if(document.querySelector(".nooraa-global-topnav"))return;
  const links=[
    ["Overview","admin.html","⌂"],["Products","admin-products.html","▤"],["Add Product","admin-add-product.html","＋"],
    ["Orders","admin-orders.html","▣"],["Customers","admin-customers.html","♙"],["Categories","admin-categories.html","▦"],
    ["Coupons","admin-coupons.html","％"],["Notifications","admin-notifications.html","♧"],["Reports","admin-reports.html","▥"],
    ["Reviews","admin-reviews.html","★"],["Support","admin-support.html","✉"],["Settings","admin-settings.html","⚙"]
  ];
  const bar=document.createElement("div");bar.className="nooraa-global-topnav";
  const brand=document.createElement("a");brand.className="nooraa-global-brand";brand.href="admin.html";brand.innerHTML="NOORAA <small>ADMIN</small>";
  const toggle=document.createElement("button");toggle.type="button";toggle.className="nooraa-sidebar-toggle";toggle.setAttribute("aria-label","Toggle sidebar");toggle.textContent="☰";
  const nav=document.createElement("nav");nav.className="nooraa-global-links";nav.setAttribute("aria-label","Admin sections");
  links.forEach(([label,href,icon])=>{const a=document.createElement("a");a.href=href;a.innerHTML='<span aria-hidden="true">'+icon+'</span>'+label;if(page===href)a.classList.add("active");nav.appendChild(a);});
  const right=document.createElement("div");right.className="nooraa-global-right";
  const profile=document.createElement("a");profile.href="admin-profile.html";profile.textContent="Admin Profile";
  const logout=document.createElement("button");logout.type="button";logout.textContent="Logout";logout.addEventListener("click",async()=>{if(window.NooraaPopups&&NooraaPopups.confirm){if(!await NooraaPopups.confirm("Are you sure you want to log out?","Log out"))return;}else if(!confirm("Log out of NOORAA Admin?"))return;localStorage.removeItem("nooraa-token");localStorage.removeItem("nooraa-user");location.replace("admin-login.html");});
  right.append(profile,logout);bar.append(toggle,brand,nav,right);
  const backdrop=document.createElement("button");backdrop.type="button";backdrop.className="nooraa-sidebar-backdrop";backdrop.setAttribute("aria-label","Close sidebar");
  const close=()=>document.body.classList.remove("nooraa-sidebar-open");
  toggle.addEventListener("click",()=>document.body.classList.toggle("nooraa-sidebar-open"));backdrop.addEventListener("click",close);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")close();});
  document.body.insertBefore(backdrop,document.body.firstChild);document.body.insertBefore(bar,document.body.firstChild);
})();
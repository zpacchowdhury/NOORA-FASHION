/* NOORAA Creative Admin Sidebar — navigation only; page features and APIs remain untouched */
(function(){
 "use strict";
 const page=(location.pathname.split("/").pop()||"admin.html").toLowerCase();
 if(!/^admin(?:-[a-z0-9-]+)?\.html$/.test(page)||["admin-login.html","admin-setup.html"].includes(page))return;
 if(document.querySelector(".nooraa-creative-sidebar"))return;
 const groups=[
  {label:"WORKSPACE",items:[["Overview","admin.html","⌂"],["Orders","admin-orders.html","▣"],["Products","admin-products.html","◇"],["Add Product","admin-add-product.html","＋"]]},
  {label:"CATALOGUE",items:[["Categories","admin-categories.html","▦"],["Coupons","admin-coupons.html","％"],["Customers","admin-customers.html","♙"],["Reviews","admin-reviews.html","★"]]},
  {label:"INSIGHTS & TOOLS",items:[["Reports","admin-reports.html","▥"],["Notifications","admin-notifications.html","♧"],["Support Inbox","admin-support.html","✉"]]},
  {label:"PREFERENCES",items:[["Store Settings","admin-settings.html","⚙"],["Admin Profile","admin-profile.html","◉"]]}
 ];
 const side=document.createElement("aside");side.className="nooraa-creative-sidebar";side.setAttribute("aria-label","Admin navigation");
 const head=document.createElement("div");head.className="nca-brand-wrap";
 const brand=document.createElement("a");brand.href="admin.html";brand.className="nca-brand";brand.innerHTML='<span class="nca-brand-mark">N</span><span>NOORAA<small>CONTROL STUDIO</small></span>';
 const collapse=document.createElement("button");collapse.type="button";collapse.className="nca-collapse";collapse.textContent="‹";collapse.setAttribute("aria-label","Collapse sidebar");head.append(brand,collapse);
 const badge=document.createElement("div");badge.className="nca-workspace-badge";badge.innerHTML='<span></span> STORE WORKSPACE';
 const nav=document.createElement("nav");nav.className="nca-nav";
 groups.forEach(group=>{const section=document.createElement("section");section.className="nca-nav-group";const label=document.createElement("div");label.className="nca-group-label";label.textContent=group.label;section.append(label);group.items.forEach(([title,href,glyph])=>{const a=document.createElement("a");a.className="nca-nav-link";a.href=href;a.innerHTML='<span class="nca-nav-icon" aria-hidden="true">'+glyph+'</span><span class="nca-nav-text">'+title+'</span>';if(page===href){a.classList.add("active");a.setAttribute("aria-current","page");}section.append(a);});nav.append(section);});
 const foot=document.createElement("div");foot.className="nca-sidebar-foot";
 const help=document.createElement("a");help.href="admin-support.html";help.className="nca-help-card";help.innerHTML='<span class="nca-help-icon">✦</span><span><b>Need a hand?</b><small>Visit support inbox</small></span><span class="nca-help-arrow">↗</span>';
 const account=document.createElement("a");account.href="admin-profile.html";account.className="nca-account";account.innerHTML='<span class="nca-avatar">A</span><span><b>Administrator</b><small>NOORAA store</small></span><span class="nca-account-arrow">↗</span>';
 const logout=document.createElement("button");logout.type="button";logout.className="nca-logout";logout.innerHTML='<span>↪</span> Sign out';logout.addEventListener("click",async()=>{if(window.NooraaPopups&&NooraaPopups.confirm){if(!await NooraaPopups.confirm("Are you sure you want to log out?","Log out"))return;}else if(!confirm("Log out of NOORAA Admin?"))return;localStorage.removeItem("nooraa-token");localStorage.removeItem("nooraa-user");location.replace("admin-login.html");});
 foot.append(help,account,logout);side.append(head,badge,nav,foot);
 const toggle=document.createElement("button");toggle.type="button";toggle.className="nca-mobile-toggle";toggle.setAttribute("aria-label","Open admin menu");toggle.innerHTML="☰";
 const backdrop=document.createElement("button");backdrop.type="button";backdrop.className="nca-backdrop";backdrop.setAttribute("aria-label","Close admin menu");
 const close=()=>document.body.classList.remove("nca-menu-open");
 toggle.addEventListener("click",()=>document.body.classList.toggle("nca-menu-open"));backdrop.addEventListener("click",close);collapse.addEventListener("click",()=>document.body.classList.toggle("nca-sidebar-collapsed"));
 document.addEventListener("keydown",e=>{if(e.key==="Escape")close();});
 document.body.insertBefore(backdrop,document.body.firstChild);document.body.insertBefore(toggle,document.body.firstChild);document.body.insertBefore(side,document.body.firstChild);
})();
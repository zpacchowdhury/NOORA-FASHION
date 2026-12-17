/* NOORAA Admin Android Back Navigation */
(function(){
  "use strict";
  const path = location.pathname.toLowerCase();
  const page = path.split("/").pop() || "admin.html";
  const isAdminPage = /^admin(?:-[a-z0-9-]+)?\.html$/.test(page);
  if (!isAdminPage || page === "admin-login.html" || page === "admin-setup.html") return;

  const adminReferrer = (function(){
    try {
      const ref = new URL(document.referrer);
      return ref.origin === location.origin && /^admin(?:-[a-z0-9-]+)?\.html$/i.test(ref.pathname.split("/").pop() || "");
    } catch (_) { return false; }
  })();

  const isDashboard = page === "admin.html";
  const needsDashboardFallback = !isDashboard && !adminReferrer;
  let fallbackArmed = false;
  if (needsDashboardFallback) {
    history.pushState({ ...(history.state || {}), nooraaAdminFallback: true }, "", location.href);
    fallbackArmed = true;
  }

  const modalSelector = [
    ".modal.show", ".modal-bg.show", ".modal-backdrop.show", ".overlay.show",
    ".order-overlay.show", ".order-detail-overlay.show", ".cancel-overlay.show",
    ".modal-overlay.show", ".popup.show", "[role='dialog'].show",
    ".nooraa-global-overlay.show", "#popup.show"
  ].join(",");
  let activeModal = null;
  let handlingPop = false;
  let closingModalHistory = false;

  function visibleModal(){
    const nodes = Array.from(document.querySelectorAll(modalSelector));
    return nodes.find(node => {
      const style = getComputedStyle(node);
      return style.display !== "none" && style.visibility !== "hidden";
    }) || null;
  }

  function syncModal(){
    const found = visibleModal();
    if (found && found !== activeModal) {
      activeModal = found;
      if (!history.state?.nooraaAdminModal) {
        history.pushState({ ...(history.state || {}), nooraaAdminModal: true, nooraaAdminModalId: found.id || "" }, "", location.href);
      }
    } else if (!found && activeModal) {
      activeModal = null;
      if (!handlingPop && history.state?.nooraaAdminModal) { closingModalHistory = true; history.back(); }
    }
  }

  const observer = new MutationObserver(syncModal);
  function observe(){
    if (!document.body) return;
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "aria-hidden"] });
    syncModal();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observe, { once: true });
  else observe();

  window.addEventListener("popstate", function(){
    if (closingModalHistory) { closingModalHistory = false; return; }
    const open = visibleModal();
    if (open) {
      handlingPop = true;
      open.classList.remove("show");
      open.setAttribute("aria-hidden", "true");
      activeModal = null;
      requestAnimationFrame(() => { handlingPop = false; syncModal(); });
      return;
    }
    activeModal = null;
    if (fallbackArmed) {
      fallbackArmed = false;
      location.replace("admin.html");
    }
  });
})();
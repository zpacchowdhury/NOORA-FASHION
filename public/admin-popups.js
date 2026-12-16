/* NOORAA shared animated alerts and confirmations */
(function(){
  if(window.NooraaPopups)return;
  function build(title,message,confirmMode){
    return new Promise(resolve=>{
      const overlay=document.createElement("div");overlay.className="nooraa-global-overlay";
      const dialog=document.createElement("section");dialog.className="nooraa-global-dialog";dialog.setAttribute("role","alertdialog");dialog.setAttribute("aria-modal","true");
      const head=document.createElement("div");head.className="nooraa-global-head";
      const h=document.createElement("h3");h.textContent=title;
      const close=document.createElement("button");close.type="button";close.className="nooraa-global-close";close.setAttribute("aria-label","Close");close.textContent="×";
      head.append(h,close);
      const msg=document.createElement("p");msg.className="nooraa-global-message";msg.textContent=String(message??"");
      const actions=document.createElement("div");actions.className="nooraa-global-actions";
      let settled=false;
      function finish(value){if(settled)return;settled=true;overlay.classList.remove("is-open");document.body.classList.remove("nooraa-popup-open");setTimeout(()=>overlay.remove(),230);document.removeEventListener("keydown",keyHandler);resolve(value)}
      function keyHandler(e){if(e.key==="Escape")finish(false);if(e.key==="Enter"&&!confirmMode)finish(true)}
      close.addEventListener("click",()=>finish(false));
      if(confirmMode){const cancel=document.createElement("button");cancel.className="nooraa-global-cancel";cancel.textContent="Cancel";cancel.addEventListener("click",()=>finish(false));actions.append(cancel)}
      const ok=document.createElement("button");ok.className="nooraa-global-ok";ok.textContent=confirmMode?"Confirm":"OK";ok.addEventListener("click",()=>finish(true));actions.append(ok);
      dialog.append(head,msg,actions);overlay.append(dialog);
      overlay.addEventListener("click",e=>{if(e.target===overlay)finish(false)});
      document.body.append(overlay);document.body.classList.add("nooraa-popup-open");document.addEventListener("keydown",keyHandler);
      requestAnimationFrame(()=>overlay.classList.add("is-open"));setTimeout(()=>ok.focus(),30);
    });
  }
  window.NooraaPopups={
    alert(message,title="NOORAA"){return build(title,message,false)},
    confirm(message,title="Please Confirm"){return build(title,message,true)},
    success(message){return build("Successful",message,false)},
    error(message){return build("Something went wrong",message,false)}
  };
})();
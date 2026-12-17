/* NOORAA Signature Luxury Popup System */
(function(){
  if(window.NooraaPopups)return;
  let activeDialog=null,toastTimer=null;
  const isBn=()=>document.documentElement.lang==="bn"||localStorage.getItem("nooraa-language")==="bn";
  const icons={alert:"✦",confirm:"?",prompt:"✎",success:"✓",error:"!",warning:"!",info:"i"};
  function dialog({title="NOORAA",message="",mode="alert",kind, value="",placeholder="",confirmText,cancelText}={}){
    return new Promise(resolve=>{
      if(activeDialog)activeDialog.finish(mode==="confirm"?false:null);
      const type=kind||mode;
      const previous=document.activeElement;
      const overlay=document.createElement("div");overlay.className="nooraa-global-overlay";
      const panel=document.createElement("section");panel.className="nooraa-global-dialog nooraa-dialog-"+type;
      panel.setAttribute("role",mode==="alert"?"alertdialog":"dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","nooraaDialogTitle");
      const ornament=document.createElement("div");ornament.className="nooraa-dialog-ornament";ornament.setAttribute("aria-hidden","true");ornament.innerHTML='<span></span><span></span><span></span>';
      const icon=document.createElement("div");icon.className="nooraa-dialog-icon";icon.setAttribute("aria-hidden","true");icon.textContent=icons[type]||"✦";
      const brand=document.createElement("div");brand.className="nooraa-dialog-brand";brand.textContent="NOORAA  ·  THE ART OF ELEGANCE";
      const close=document.createElement("button");close.type="button";close.className="nooraa-global-close";close.setAttribute("aria-label",isBn()?"বন্ধ করুন":"Close");close.textContent="×";
      const heading=document.createElement("h3");heading.id="nooraaDialogTitle";heading.className="nooraa-dialog-title";heading.textContent=title;
      const copy=document.createElement("p");copy.className="nooraa-global-message";copy.textContent=String(message??"");
      const header=document.createElement("div");header.className="nooraa-global-head";header.append(brand,close);
      const body=document.createElement("div");body.className="nooraa-global-body";body.append(ornament,icon,heading,copy);
      let field=null;
      if(mode==="prompt"){
        field=document.createElement("input");field.className="nooraa-global-input";field.type="text";field.value=value;field.placeholder=placeholder;field.setAttribute("aria-label",title);body.append(field);
      }
      const actions=document.createElement("div");actions.className="nooraa-global-actions";
      let settled=false;
      function finish(result){
        if(settled)return;settled=true;
        overlay.classList.remove("is-open");document.body.classList.remove("nooraa-popup-open");
        document.removeEventListener("keydown",keyHandler,true);
        if(activeDialog?.overlay===overlay)activeDialog=null;
        setTimeout(()=>{overlay.remove();if(previous&&previous.isConnected)previous.focus();},260);
        resolve(result);
      }
      function keyHandler(e){
        if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();}
        if(e.key==="Tab"){
          const focusables=[...panel.querySelectorAll("button,input")].filter(x=>!x.disabled);
          if(!focusables.length)return;
          const first=focusables[0],last=focusables[focusables.length-1];
          if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
          else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
        }
        if(e.key==="Enter"&&mode==="prompt"&&document.activeElement===field){e.preventDefault();finish(field.value);}
      }
      close.addEventListener("click",()=>finish(mode==="confirm"?false:null));
      if(mode==="confirm"||mode==="prompt"){
        const cancel=document.createElement("button");cancel.type="button";cancel.className="nooraa-global-cancel";cancel.textContent=cancelText||(isBn()?"বাতিল":"Cancel");cancel.addEventListener("click",()=>finish(mode==="confirm"?false:null));actions.append(cancel);
        const ok=document.createElement("button");ok.type="button";ok.className="nooraa-global-ok";ok.textContent=confirmText||(mode==="confirm"?(isBn()?"নিশ্চিত করুন":"Confirm"):(isBn()?"সংরক্ষণ করুন":"Save"));ok.addEventListener("click",()=>finish(mode==="confirm"?true:field.value));actions.append(ok);
      }else{
        const ok=document.createElement("button");ok.type="button";ok.className="nooraa-global-ok nooraa-single-action";ok.textContent=confirmText||(isBn()?"ঠিক আছে":"Continue");ok.addEventListener("click",()=>finish(null));actions.append(ok);
      }
      panel.append(header,body,actions);overlay.append(panel);
      // Backdrop and Escape do not dismiss important confirmations.
      document.body.append(overlay);document.body.classList.add("nooraa-popup-open");
      document.addEventListener("keydown",keyHandler,true);activeDialog={overlay,finish};
      requestAnimationFrame(()=>{overlay.classList.add("is-open");(field||actions.querySelector("button")||close).focus();});
    });
  }
  function toast(message,type="success",duration=3200){
    let node=document.querySelector(".nooraa-global-toast");if(node)node.remove();clearTimeout(toastTimer);
    node=document.createElement("div");node.className="nooraa-global-toast "+type;node.setAttribute("role",type==="error"?"alert":"status");
    const mark=document.createElement("span");mark.className="nooraa-global-toast-mark";mark.textContent=type==="error"?"!":type==="warning"?"!":"✓";
    const text=document.createElement("span");text.className="nooraa-global-toast-text";text.textContent=String(message??"");
    const close=document.createElement("button");close.type="button";close.setAttribute("aria-label",isBn()?"বন্ধ করুন":"Close");close.textContent="×";close.addEventListener("click",()=>{clearTimeout(toastTimer);node.remove();});
    node.append(mark,text,close);document.body.append(node);requestAnimationFrame(()=>node.classList.add("is-visible"));
    if(duration>0)toastTimer=setTimeout(()=>{node.classList.remove("is-visible");setTimeout(()=>node.remove(),260);},duration);
    return node;
  }
  window.NooraaPopups={
    alert:(message,title="NOORAA")=>dialog({title,message,mode:"alert",kind:"info"}),
    confirm:(message,title="Please Confirm")=>dialog({title,message,mode:"confirm",kind:"confirm"}),
    prompt:(message,title="Enter Details",defaultValue="",placeholder="")=>dialog({title,message,mode:"prompt",kind:"prompt",value:defaultValue,placeholder}),
    success:(message,title="Successful")=>dialog({title,message,mode:"alert",kind:"success"}),
    error:(message,title="Something went wrong")=>dialog({title,message,mode:"alert",kind:"error"}),
    warning:(message,title="Please Note")=>dialog({title,message,mode:"alert",kind:"warning"}),
    info:(message,title="Information")=>dialog({title,message,mode:"alert",kind:"info"}),
    toast
  };
})();
/* NOORAA Premium Popup System — shared across storefront, customer and admin */
(function(){
  if(window.NooraaPopups)return;
  let activeDialog=null, toastTimer=null;
  const isBn=()=>document.documentElement.lang==="bn"||localStorage.getItem("nooraa-language")==="bn";
  function dialog({title="NOORAA",message="",mode="alert",value="",placeholder="",confirmText,cancelText}={}){
    return new Promise(resolve=>{
      if(activeDialog){activeDialog.finish(mode==="confirm"?false:null);}
      const overlay=document.createElement("div");overlay.className="nooraa-global-overlay";
      const panel=document.createElement("section");panel.className="nooraa-global-dialog";
      panel.setAttribute("role",mode==="alert"?"alertdialog":"dialog");panel.setAttribute("aria-modal","true");
      const header=document.createElement("header");header.className="nooraa-global-head";
      const heading=document.createElement("h3");heading.textContent=title;
      const close=document.createElement("button");close.type="button";close.className="nooraa-global-close";close.setAttribute("aria-label","Close");close.textContent="×";
      header.append(heading,close);
      const body=document.createElement("div");body.className="nooraa-global-body";
      const copy=document.createElement("p");copy.className="nooraa-global-message";copy.textContent=String(message??"");body.append(copy);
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
        setTimeout(()=>overlay.remove(),240);resolve(result);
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
      }
      panel.append(header,body);if(actions.childElementCount)panel.append(actions);overlay.append(panel);
      // Deliberately no backdrop-click or Escape dismissal. Use × or the explicit action buttons.
      document.body.append(overlay);document.body.classList.add("nooraa-popup-open");
      document.addEventListener("keydown",keyHandler,true);activeDialog={overlay,finish};
      requestAnimationFrame(()=>{overlay.classList.add("is-open");(field||close).focus();});
    });
  }
  function toast(message,type="success",duration=3200){
    let node=document.querySelector(".nooraa-global-toast");if(node)node.remove();clearTimeout(toastTimer);
    node=document.createElement("div");node.className="nooraa-global-toast "+type;node.setAttribute("role","status");
    const mark=document.createElement("span");mark.className="nooraa-global-toast-mark";mark.textContent=type==="error"?"!":type==="warning"?"!":"✓";
    const text=document.createElement("span");text.className="nooraa-global-toast-text";text.textContent=String(message??"");
    const close=document.createElement("button");close.type="button";close.setAttribute("aria-label","Close");close.textContent="×";close.addEventListener("click",()=>node.remove());
    node.append(mark,text,close);document.body.append(node);requestAnimationFrame(()=>node.classList.add("is-visible"));
    if(duration>0)toastTimer=setTimeout(()=>{node.classList.remove("is-visible");setTimeout(()=>node.remove(),220);},duration);
    return node;
  }
  window.NooraaPopups={
    alert:(message,title="NOORAA")=>dialog({title,message,mode:"alert"}),
    confirm:(message,title="Please Confirm")=>dialog({title,message,mode:"confirm"}),
    prompt:(message,title="Enter Details",defaultValue="",placeholder="")=>dialog({title,message,mode:"prompt",value:defaultValue,placeholder}),
    success:(message,title="Successful")=>dialog({title,message,mode:"alert"}),
    error:(message,title="Something went wrong")=>dialog({title,message,mode:"alert"}),
    warning:(message,title="Please Note")=>dialog({title,message,mode:"alert"}),
    info:(message,title="Information")=>dialog({title,message,mode:"alert"}),
    toast
  };
})();
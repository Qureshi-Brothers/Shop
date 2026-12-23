"use strict";
/* ===== Maalik ka hissa (PIN): live hisaab, stock, udhaar, hisaab ki file, Excel ===== */
const sha=async s=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("shehbaz-"+s)))].map(x=>x.toString(16).padStart(2,"0")).join("");
$("pinGo").onclick=async()=>{
  const v=$("pin").value.trim(),h$=$("pinHint");
  if(v.length<4){h$.textContent="Kam se kam 4 ank likhein";return}
  const h=await sha(v);
  if(!pinHash){
    try{await db("shops?id=eq."+ME.shop_id,{method:"PATCH",headers:MIN,body:JSON.stringify({pin:h})});pinHash=h}
    catch(e){h$.textContent="PIN save nahi hua: "+e.message;return}
  }else if(h!==pinHash){h$.textContent="PIN ghalat hai";return}
  unlocked=true;$("pin").value="";h$.textContent="";openOwn();
  if(afterUnlock){const f=afterUnlock;afterUnlock=null;setTimeout(f,350)}
};
$("pin").onkeydown=e=>{if(e.key==="Enter")$("pinGo").click()};
$("lockBtn").onclick=()=>{unlocked=false;$("invBox").hidden=true;$("lowList").hidden=false;$("stList").hidden=true;$("outl").hidden=true;$("ownBody").hidden=true;$("ownLock").hidden=false;render()};
async function refreshOuts(){try{outs=await db("outside?select=*&order=created_at.desc&limit=60")||[]}catch(e){outs=[]}}
async function openOwn(){$("ownLock").hidden=true;$("ownBody").hidden=false;$("lim").value=LIM();$("xlMonth").value=dk(new Date()).slice(0,7);await refreshOuts();ownRender(true);render();boxSync().then(()=>ownRender(true))}
$("lim").onchange=e=>{ls.set("lim",+e.target.value||5);ownRender(true)};

/* ---------- hisaab ke figures ---------- */
const blank=()=>({n:0,m:0,po:0,pq:0,dc:0,net:0,mile:0,newU:0,wapsi:0,owe:[]});
function addTo(a,b){["n","m","po","pq","dc","net","mile","newU","wapsi"].forEach(k=>a[k]+=b[k])}
function dayStats(){
  const D={},get=k=>D[k]||(D[k]=blank());
  bills.forEach(b=>{
    if(b.pending)return;
    const d=get(dk(new Date(b.created_at)));
    const m=sumP(b.work),po=sumP(b.parts.filter(x=>!x.o)),pq=sumP(b.parts.filter(x=>x.o)),dc=b.discount||0,nv=b.total-dc,pv=b.prev_due||0,paid=b.paid==null?nv+pv:b.paid;
    d.n++;d.m+=m;d.po+=po;d.pq+=pq;d.dc+=dc;d.net+=nv;d.mile+=paid;
    const nu=Math.max(0,nv-Math.max(0,paid-pv));d.newU+=nu;
    if(nu>0)d.owe.push({n:b.cust_name||b.bike||"?",a:nu});
  });
  pays.forEach(p=>{const d=get(dk(new Date(p.created_at)));d.mile+=p.amount;d.wapsi+=p.amount});
  return D;
}
const kv=(a,v,bold)=>{const r=document.createElement("div");r.className="kv";const s=document.createElement("span"),b=document.createElement("b");s.textContent=a;b.textContent=v;if(bold)r.style.fontWeight="700";r.append(s,b);return r};
const figs=t=>"Kaam "+t.net+" · Mile "+t.mile+" · Udhaar "+t.newU+(t.wapsi?" · Wapsi "+t.wapsi:"");

let lastSig="",DS={};
function ownRender(force){
  if(!unlocked)return;
  const sig=bills.length+":"+pays.length+":"+outs.length+":"+stk.length+":"+dk(new Date())+":"+bills.reduce((t,b)=>t+(b.total||0)+(b.discount||0)+(b.paid||0)+(b.moved_to?1:0),0)+":"+stk.reduce((t,s)=>t+s.qty+(s.lim||0)+(s.cost||0),0);
  if(!force&&sig===lastSig)return;
  lastSig=sig;DS=dayStats();
  liveRender();stockRender();udhRender();treeRender();svcRender();outRender();
}
function liveRender(){
  const t=DS[dk(new Date())]||blank(),el=$("live");el.innerHTML="";
  el.append(kv("Bikes aaj",t.n),kv("🔧 Mazdoori","Rs "+t.m),kv("⚙️ Parts","Rs "+t.po),kv("🌐 Bahar ka saman","Rs "+t.pq),kv("Discount","-Rs "+t.dc),kv("Aaj ka kul kaam","Rs "+t.net,1),kv("💰 Jeb mein aaye","Rs "+t.mile,1),kv("Naya udhaar","Rs "+t.newU),kv("Purane udhaar ki wapsi","Rs "+t.wapsi));
}

/* ---------- stock ---------- */
const lowOf=s=>s.qty<=(s.lim!=null?s.lim:LIM());
const stName=s=>cap(s.name)+(s.brand?" ("+cap(s.brand)+")":"");
async function stockAdd(name,brand,qty,cost){
  const key=sk(name),br=sk(brand);if(key.length<2||!qty)return;
  const ex=stk.find(s=>s.name===key&&(s.brand||"")===br),n=(ex?ex.qty:0)+qty,c=Math.round(+cost)||0;
  await db("stock",{method:"POST",headers:MERGE,body:JSON.stringify({name:key,brand:br,qty:n,...(c>0?{cost:c}:{})})});
  if(ex){ex.qty=n;if(c>0)ex.cost=c}else stk.push({name:key,brand:br,qty:n,...(c>0?{cost:c}:{})});
  stk.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:(a.brand||"")<(b.brand||"")?-1:1);
  await logStock([{name:key,brand:br,delta:qty,why:"add"}]);
}
/* ---------- barcode label (Bixolon/ZPL label printer, RawBT ke zariye) ---------- */
const LBL_KEY="lbl_size";
const lblSize=()=>{const v=ls.get(LBL_KEY,{w:50,h:25});return{w:+v.w||50,h:+v.h||25}};
function newCode(){
  const used=new Set(stk.map(z=>z.barcode).filter(Boolean));let c;
  do{c="QB"+String(Math.floor(10000000+Math.random()*89999999))}while(used.has(c));
  return c;
}
const zplSafe=t=>String(t||"").replace(/[\^~]/g," ").replace(/[^\x20-\x7E]/g,"").trim();
function labelZPL(s,code,copies){
  const {w,h}=lblSize(),W=Math.round(w*8),H=Math.round(h*8),pad=14;
  const fs=H>=180?26:20,bxs=fs-4;
  const nm=zplSafe(cap(s.name)+(s.brand?" ("+cap(s.brand)+")":"")).slice(0,Math.floor((W-pad*2)/(fs*0.55)));
  const bx=zplSafe(boxOf(s));
  const bh=Math.max(30,H-pad*2-fs-10-26-(bx?bxs+6:0));
  const modW=W>=360?2:1,y2=pad+fs+10;
  return "^XA^CI0^PW"+W+"^LL"+H+"^LH0,0"
   +"^FO"+pad+","+pad+"^A0N,"+fs+","+fs+"^FD"+nm+"^FS"
   +"^FO"+pad+","+y2+"^BY"+modW+",3,"+bh+"^BCN,"+bh+",Y,N,N^FD"+code+"^FS"
   +(bx?"^FO"+pad+","+(y2+bh+28)+"^A0N,"+bxs+","+bxs+"^FDBox: "+bx+"^FS":"")
   +"^PQ"+copies+"^XZ";
}
/* Code128-B barcode: har code ki lakeerein (bar/space ki chaurai) */
const C128=["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
function c128(txt){
  const v=[104];for(const ch of txt){const c=ch.charCodeAt(0);v.push((c>=32&&c<127)?c-32:0)}
  let sum=104;for(let i=1;i<v.length;i++)sum+=v[i]*i;v.push(sum%103);v.push(106);
  return v.map(x=>C128[x]).join("");
}
function labelPNG(s,code){
  const {w,h}=lblSize(),W=Math.round(w*8),H=Math.round(h*8),pad=12;
  const cv=document.createElement("canvas");cv.width=W;cv.height=H;
  const g=cv.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,W,H);g.fillStyle="#000";g.textBaseline="top";
  const fs=H>=180?26:20,bx=boxOf(s);
  g.font="bold "+fs+"px sans-serif";g.textAlign="left";
  g.fillText(cap(s.name)+(s.brand?" ("+cap(s.brand)+")":""),pad,pad,W-pad*2);
  const pat=c128(code),units=[...pat].reduce((a,c)=>a+(+c),0)+20;
  const mod=Math.max(1,Math.floor((W-pad*2)/units)),bw=units*mod;
  const top=pad+fs+8,bh=Math.max(30,H-top-(bx?fs+28:fs+12)-pad);
  let x=Math.round((W-bw)/2)+10*mod,bar=true;
  for(const c of pat){const ww=(+c)*mod;if(bar)g.fillRect(x,top,ww,bh);x+=ww;bar=!bar}
  g.font=(fs-6)+"px monospace";g.textAlign="center";g.fillText(code,W/2,top+bh+4);
  if(bx){g.font="bold "+(fs-4)+"px sans-serif";g.textAlign="left";g.fillText("Box: "+bx,pad,top+bh+fs);}
  return cv;
}
async function labelPrint(s){
  let code=s.barcode;
  if(!code){
    code=newCode();
    try{await patchStock(s,{barcode:code});s.barcode=code}
    catch(e){say("Barcode save nahi hua: "+e.message);return}
  }
  const cv=labelPNG(s,code);
  const blob=await new Promise(r=>cv.toBlob(r,"image/png"));
  const name="label-"+code+".png",file=new File([blob],name,{type:"image/png"}),url=URL.createObjectURL(blob);
  /* label dikhao, phir Share / Save button (share ke liye taaza tap zaroori hai) */
  const ov=document.createElement("div");ov.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99;display:flex;align-items:center;justify-content:center;padding:14px";
  const c=document.createElement("div");c.className="card";c.style.cssText="width:100%;max-width:460px;margin:0;text-align:center";
  const im=document.createElement("img");im.src=url;im.style.cssText="width:100%;border:1px solid #ccc;border-radius:8px;background:#fff";
  const sh=document.createElement("button");sh.className="big g";sh.textContent="📤 Share (Label Artist chunein)";
  const sv=document.createElement("button");sv.className="big b";sv.textContent="💾 Phone mein save karein";
  const cl=document.createElement("button");cl.className="big k";cl.textContent="✕ Band karein";
  const close=()=>{ov.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)};
  sh.onclick=async()=>{
    if(!(navigator.canShare&&navigator.canShare({files:[file]}))){say("Is phone par share nahi chal raha, Save dabayein");return}
    try{await navigator.share({files:[file]});close()}catch(e){if(!(e&&e.name==="AbortError"))say("Share nahi hua: "+(e.message||e))}
  };
  sv.onclick=()=>{const a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();say("Save ho gayi. Label Artist → Gallery (photos) se chunein");close()};
  cl.onclick=close;
  c.append(im,sh,sv,cl);ov.append(c);document.body.append(ov);
}
function lblSizeSet(){
  const c=lblSize(),v=prompt("Label ka size (mm mein) chaurai x lambai, jaise 50x25",c.w+"x"+c.h);
  if(!v)return;const m=v.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
  if(!m){say("Aise likhein: 50x25");return}
  ls.set(LBL_KEY,{w:Math.min(54,+m[1]),h:+m[2]});say("Label size: "+Math.min(54,+m[1])+" x "+m[2]+" mm");$("lblSizeBtn").textContent="🏷️ Label size: "+lblSize().w+"x"+lblSize().h+" mm";
}
let pendBC="";
/* scan ke baad saaf khidki: naam + QTY, save */
function invScanDlg(code,row){
  const ov=document.createElement("div");ov.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99;display:flex;align-items:center;justify-content:center;padding:14px";
  const c=document.createElement("div");c.className="card";c.style.cssText="width:100%;max-width:460px;margin:0;max-height:92vh;overflow:auto";
  const h=document.createElement("h2");h.textContent=row?"✔ Item mil gaya":"🆕 Naya item";
  const bc=document.createElement("div");bc.className="hint";bc.textContent="Barcode: "+code;
  const mk=(ph,type)=>{const i=document.createElement("input");i.placeholder=ph;if(type){i.type=type;i.inputMode="numeric"}return i};
  const nm=mk("Item ka naam (jaise Brake Shoe)"),br=mk("Company (zaroori nahi)"),qt=mk("QTY (kitne aaye)","number");
  qt.style.fontSize="26px";
  const er=document.createElement("div");er.className="err";
  const close=()=>{ov.remove();pendBC=""};
  if(row){nm.value=stName(row);nm.readOnly=true;nm.style.background="#eee";br.hidden=true;const n=document.createElement("div");n.className="hint";n.textContent="Abhi stock: "+row.qty;c.append(h,bc,nm,n)}
  else{const r=document.createElement("div");r.className="row";r.append(nm);
    if(voiceOK()){const m=document.createElement("button");m.className="mic small";m.textContent="🎤";
      m.onclick=()=>recOnce(m,async blob=>{const t=await tr(blob,HINT),it=parseItem(fix(t||""));nm.value=cap(it.n||t||"");if(it.p&&!qt.value)qt.value=it.p;qt.focus()},10000);r.append(m)}
    c.append(h,bc,r,br)}
  const sv=document.createElement("button");sv.className="big g";sv.textContent="💾 Stock mein save karein";
  const cn=document.createElement("button");cn.className="big k";cn.textContent="✕ Band karein";cn.onclick=close;
  sv.onclick=async()=>{
    const q=Math.round(+qt.value)||0,name=row?row.name:nm.value.trim(),brand=row?(row.brand||""):br.value.trim();
    if(!row&&sk(name).length<2){er.textContent="Item ka naam likhein";nm.focus();return}
    if(q<1){er.textContent="QTY likhein";qt.focus();return}
    sv.disabled=true;er.textContent="Save ho raha hai...";
    try{
      await stockAdd(name,brand,q,"");
      if(!row){const r=stk.find(z=>z.name===sk(name)&&(z.brand||"")===sk(brand));
        if(r){try{await patchStock(r,{barcode:code});r.barcode=code}catch(e){say("Stock jama, lekin barcode save nahi hua: "+e.message)}}}
      close();ownRender(true);say("✔ Stock jama: "+(row?stName(row):cap(name))+" +"+q);
    }catch(e){sv.disabled=false;er.textContent=isNet(e)?"Internet nahi hai":("Save nahi hua: "+e.message)}
  };
  qt.onkeydown=e=>{if(e.key==="Enter")sv.click()};
  c.append(qt,er,sv,cn);ov.append(c);document.body.append(ov);
  setTimeout(()=>(row?qt:nm).focus(),50);
}
function invScan(code){
  code=String(code||"").trim();if(!code)return;
  $("invBox").hidden=false;
  const rows=bcRows(code);
  if(rows.length){pickBC(rows,r=>invScanDlg(code,r));return}
  invScanDlg(code,null);
}
scanBox($("invScanIn"),invScan);
$("lblSizeBtn").onclick=lblSizeSet;$("lblSizeBtn").textContent="🏷️ Label size: "+lblSize().w+"x"+lblSize().h+" mm";
$("invCam").onclick=()=>camScan(invScan);
$("stAdd").onclick=async()=>{
  const v=$("stIn").value.trim();if(!v)return;
  const q=Math.round(+$("stQty").value)||0,it=q>0?{n:v,p:q}:parseItem(v);
  const brIn=$("stBrand").value;
  try{await stockAdd(it.n,brIn,it.p||1,$("stCost").value);
    if(pendBC){const r=stk.find(z=>z.name===sk(it.n)&&(z.brand||"")===sk(brIn));
      if(r){try{await patchStock(r,{barcode:pendBC});r.barcode=pendBC}catch(e){say("Barcode save nahi hua: "+e.message)}}pendBC=""}
    $("stIn").value="";$("stQty").value="";$("stBrand").value="";$("stCost").value="";ownRender(true);say("Stock jama ✔")}
  catch(e){say("Stock nahi bana: "+e.message)}
};
$("stQty").onkeydown=e=>{if(e.key==="Enter")$("stAdd").click()};
$("stMic").onclick=()=>recOnce($("stMic"),async blob=>{
  const t=await tr(blob,HINT),o=await ask(STSYS,t);
  for(const i of o.items||[])await stockAdd(i.name,i.brand||"",Math.round(+i.qty)||0,i.cost);
  ownRender(true);say("Stock jama: "+t);
},20000);
const patchStock=(s,body)=>db("stock?name=eq."+enc(s.name)+"&brand=eq."+enc(s.brand||""),{method:"PATCH",headers:MIN,body:JSON.stringify(body)});
function lowItems(){return stk.filter(lowOf)}
const invShow=on=>{$("invBox").hidden=!on;if(on)$("invBox").scrollIntoView({behavior:"smooth",block:"start"})};
$("invBtn").onclick=()=>invShow($("invBox").hidden);
$("invClose").onclick=()=>{invShow(false);$("invBtn").scrollIntoView({block:"center"})};
const stTogText=()=>{$("stTog").textContent=$("stList").hidden?"▼ Stock list dikhayein ("+stk.length+")":"▲ Stock list band karein"};
$("stTog").onclick=()=>{const l=$("stList");l.hidden=!l.hidden;stTogText();if(l.hidden)$("stTog").scrollIntoView({block:"center"})};
/* inventory mein dhoondna: likh kar ya bol kar */
const FINDSYS='A motorcycle mechanic in Pakistan says (Urdu, Hindi or English) which stock item he is looking for. You get JSON {"said":"","items":[...]} where items are the names in his stock list. Return the shortest search text in Latin letters, lowercase, that is contained in the matching item name(s) from the list (for example "chain" or "brake shoe"). If nothing in the list matches, return what he said transliterated to Latin letters. Return JSON only: {"q":""}';
const stFindQ=()=>sk($("stFind").value);
function stFindGo(){$("stFindX").hidden=!$("stFind").value;if($("stFind").value)$("stList").hidden=false;stockRender()}
$("stFind").oninput=stFindGo;
$("stFindX").onclick=()=>{$("stFind").value="";stFindGo()};
$("stFindMic").onclick=()=>recOnce($("stFindMic"),async blob=>{
  const t=await tr(blob,HINT),o=await ask(FINDSYS,JSON.stringify({said:t,items:[...new Set(stk.map(s=>s.name+(s.brand?" "+s.brand:"")))]}));
  $("stFind").value=(o.q||t||"").trim();stFindGo();say("Dhoonda: "+$("stFind").value);
},10000);
/* box number: Supabase mein "box" ka khana ho to wahan, warna isi phone mein save */
const boxKey=()=>"box_"+((ME&&ME.shop_id)||""),boxId=s=>s.name+"|"+(s.brand||"");
const boxOf=s=>s.box!=null&&s.box!==""?s.box:(ls.get(boxKey(),{})[boxId(s)]||"");
async function boxSet(s,v){
  const m=ls.get(boxKey(),{});
  try{await patchStock(s,{box:v||null});s.box=v||null;delete m[boxId(s)]}
  catch(e){if(isNet(e)||/Internet/.test(e.message)){say("Internet nahi hai, box save nahi hua");return}if(v)m[boxId(s)]=v;else delete m[boxId(s)]}
  ls.set(boxKey(),m);say("Box save ✔");
}
async function boxSync(){
  const m=ls.get(boxKey(),{});
  for(const s of stk){const v=m[boxId(s)];if(!v||s.box)continue;try{await patchStock(s,{box:v});s.box=v;delete m[boxId(s)]}catch(e){return}}
  ls.set(boxKey(),m);
}
$("lowTog").onclick=()=>{const ll=$("lowList");ll.hidden=!ll.hidden;$("lowTog").textContent=ll.hidden?"▼ List dikhayein ("+ll.children.length+")":"▲ List band karein"};
function stockRender(){
  const low=lowItems(),canSay=ME&&ME.tts&&voiceOK();
  $("lowHint").textContent=low.length?"⚠️ Khareedna hai ("+low.length+")":"Sab stock theek hai ✔";
  $("invBtn").textContent="📦 Inventory (Stock)"+(low.length?" · ⚠️ "+low.length+" kam":"");
  const ll=$("lowList");ll.innerHTML="";
  low.forEach((s,i)=>{const ex=[];if(canSay){const sp=sm("🔊",()=>speakSentence(LOWSYS,{items:[s.name+(s.brand?" "+s.brand:"")]},s.name+(s.brand?" "+s.brand:"")));sp.style.background="#1d5fb4";ex.push(sp)}
    const d=row2((i+1)+". "+stName(s)+" — "+s.qty+" bacha",ex);d.style.background="#fde2e0";ll.append(d)});
  $("lowTog").hidden=!low.length;
  $("lowTog").textContent=ll.hidden?"▼ List dikhayein ("+low.length+")":"▲ List band karein";
  $("lowWa").hidden=!low.length;$("lowSay").hidden=!(low.length&&canSay);
  $("lowWa").onclick=()=>wa(ME.wa_number||"","Khareedna hai ("+SHOP+"):\n"+low.map((s,i)=>(i+1)+". "+stName(s)+" ("+s.qty+" bacha)").join("\n"));
  $("lowSay").onclick=()=>{const names=low.map(s=>s.name+(s.brand?" "+s.brand:""));speakSentence(LOWSYS,{items:names},"Khareedna hai: "+names.join(", "))};
  const tot=stk.reduce((t,s)=>t+s.qty*(s.cost||0),0);
  $("stVal").textContent="Maal ki kul qeemat (kharid ke hisaab se): Rs "+tot;
  const sl=$("stList");sl.innerHTML="";
  stTogText();
  const fq=stFindQ().split(" ").filter(Boolean);
  const view=fq.length?stk.filter(s=>{const h=s.name+" "+(s.brand||"")+" "+sk(boxOf(s));return fq.every(w=>h.includes(w))}):stk;
  if(fq.length){const n=document.createElement("div");n.className="hint";n.textContent=view.length?view.length+" item mile":"Koi item nahi mila";sl.append(n)}
  const cnt={};view.forEach(s=>cnt[s.name]=(cnt[s.name]||0)+1);
  let lastName="";
  view.forEach(s=>{
    if(s.name!==lastName&&cnt[s.name]>1){
      const sum=stk.filter(z=>z.name===s.name).reduce((t,z)=>t+z.qty,0);
      const h=document.createElement("div");h.className="fold";h.textContent="📦 "+cap(s.name)+": kul "+sum;sl.append(h)}
    lastName=s.name;
    const card=document.createElement("div");card.className="stk"+(lowOf(s)?" low":"");
    const t=document.createElement("div");t.className="t";
    const bx=document.createElement("input");bx.placeholder="Box";bx.value=boxOf(s);bx.style.cssText="flex:none;width:76px;font-size:18px;padding:6px;margin:0;text-align:center";bx.onchange=()=>boxSet(s,bx.value.trim());t.append(bx);
    const nm=document.createElement("span");nm.textContent=stName(s);t.append(nm);
    if(canSay){const sp=sm("🔊",()=>speakSentence(LOWSYS,{items:[s.name+(s.brand?" "+s.brand:"")]},s.name));sp.style.background="#1d5fb4";t.append(sp)}
    {const lb=sm("🏷️",()=>labelPrint(s));lb.style.background="#0f766e";lb.title="Barcode label";t.append(lb)}
    const x=document.createElement("button");x.className="x";x.textContent="✕";
    x.onclick=async()=>{if(!x.dataset.s){x.dataset.s=1;x.textContent="?";setTimeout(()=>{x.dataset.s="";x.textContent="✕"},3000);return}
      try{await db("stock?name=eq."+enc(s.name)+"&brand=eq."+enc(s.brand||""),{method:"DELETE"});await logStock([{name:s.name,brand:s.brand||"",delta:-s.qty,why:"delete"}]);stk=stk.filter(z=>z!==s);ownRender(true)}catch(e){say("Nahi mita: "+e.message)}};
    t.append(x);
    const f=document.createElement("div");f.className="f";
    const mk=(label,val,ph,fn)=>{const w=document.createElement("div");w.textContent=label;const i=document.createElement("input");i.type="number";i.inputMode="numeric";i.value=val==null?"":val;i.placeholder=ph||"";i.onchange=()=>fn(i);w.append(i);f.append(w)};
    mk("Bacha",s.qty,"",async i=>{const nq=Math.max(0,Math.round(+i.value)||0),d=nq-s.qty;s.qty=nq;try{await patchStock(s,{qty:nq});if(d)await logStock([{name:s.name,brand:s.brand||"",delta:d,why:"adjust"}]);ownRender(true)}catch(e){say("Nahi badla: "+e.message)}});
    mk("Hadd (itne ya kam par laal)",s.lim,String(LIM()),async i=>{const v=i.value===""?null:Math.max(0,Math.round(+i.value)||0);s.lim=v;try{await patchStock(s,{lim:v});ownRender(true)}catch(e){say("Hadd nahi badli: "+e.message)}});
    mk("Kharid Rs (ek ki)",s.cost,"Rs",async i=>{const v=i.value===""?null:Math.max(0,Math.round(+i.value)||0);s.cost=v;try{await patchStock(s,{cost:v});ownRender(true)}catch(e){say("Qeemat nahi badli: "+e.message)}});
    card.append(t,f);sl.append(card);
  });
}

/* ---------- udhaar ---------- */
function udhRender(){
  const g={};
  bills.filter(b=>due(b)>0).forEach(b=>{const k=b.cust_phone||b.cust_name||b.bike||"?";(g[k]=g[k]||{name:b.cust_name||b.bike||"Naam nahi",phone:b.cust_phone,list:[],due:0});g[k].list.push(b);g[k].due+=due(b)});
  const u=$("udh");u.innerHTML="";const gs=Object.values(g),all=gs.reduce((t,c)=>t+c.due,0);
  const t=DS[dk(new Date())]||blank();
  $("udhToday").textContent="Aaj ka naya udhaar: Rs "+t.newU+"   |   Kul baqaya abhi: Rs "+all;
  if(!gs.length)u.textContent="Koi udhaar nahi ✔";
  gs.forEach(c=>{
    const amt=document.createElement("input");amt.type="number";amt.inputMode="numeric";amt.placeholder="Wapsi";amt.style.width="90px";amt.style.margin="0";
    const ok=sm("✔",async()=>{
      let left=+amt.value||0;if(left<=0)return;const rows=[];
      for(const b of c.list.slice().sort((a,z)=>new Date(a.created_at)-new Date(z.created_at))){if(left<=0)break;const take=Math.min(due(b),left);if(take>0){rows.push({bill_id:b.id,amount:take});left-=take}}
      try{await db("payments",{method:"POST",headers:MIN,body:JSON.stringify(rows)});await loadBills();say("Wapsi likh di ✔")}catch(e){say("Nahi likha: "+e.message)}});
    const w=sm("📲",()=>wa(c.phone,"Assalam o Alaikum "+(c.name||"")+", "+SHOP+" mein aap ka Rs "+c.due+" baqaya hai. Meherbani karke ada kar dein. Shukriya."));
    u.append(row2(c.name+" "+(c.phone||"")+" — Rs "+c.due,[amt,ok,w]));
  });
}

/* ---------- hisaab ki file: Annual > Half-Yearly > Quarterly > Monthly > Daily ---------- */
const treeOpen=new Set();
const WD=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
function treeRender(){
  const root={s:blank(),k:{}};
  Object.keys(DS).forEach(day=>{
    const [y,mo]=day.split("-").map(Number),path=[String(y),"H"+(mo<=6?1:2),"Q"+Math.ceil(mo/3),y+"-"+p2(mo),day];
    let node=root;addTo(root.s,DS[day]);
    path.forEach((seg,i)=>{node=node.k[seg]||(node.k[seg]={s:blank(),k:{},d:i===4?DS[day]:null});addTo(node.s,DS[day])});
  });
  const el=$("tree");el.innerHTML="";
  const now=new Date(),cy=String(now.getFullYear()),cm=cy+"-"+p2(now.getMonth()+1);
  if(!treeOpen.size){treeOpen.add("y"+cy);treeOpen.add("y"+cy+"/H"+(now.getMonth()<6?1:2));treeOpen.add("y"+cy+"/H"+(now.getMonth()<6?1:2)+"/Q"+Math.ceil((now.getMonth()+1)/3));treeOpen.add("y"+cy+"/H"+(now.getMonth()<6?1:2)+"/Q"+Math.ceil((now.getMonth()+1)/3)+"/"+cm)}
  const LBL=(depth,seg)=>{
    if(depth===0)return "Annual "+seg;
    if(depth===1)return "Half-Yearly "+seg+(seg==="H1"?" (Jan - Jun)":" (Jul - Dec)");
    if(depth===2){const q=+seg[1];return "Quarterly "+seg+" ("+MON[(q-1)*3]+" - "+MON[q*3-1]+")"}
    if(depth===3){const [y,m]=seg.split("-").map(Number);return "Monthly "+MON[m-1]+" "+y}
    const d=new Date(seg+"T12:00:00");return p2(d.getDate())+" "+MON[d.getMonth()]+", "+WD[d.getDay()];
  };
  const mk=(node,depth,seg,key)=>{
    const det=document.createElement("details"),s=document.createElement("summary");
    s.textContent=LBL(depth,seg)+" · "+node.s.n+" bike";det.append(s);
    const fl=document.createElement("div");fl.className="sm";fl.textContent=figs(node.s);det.append(fl);
    let built=false;
    const build=()=>{
      if(built)return;built=true;
      if(depth===4){
        const t=node.d,b=document.createElement("div");
        b.append(kv("🔧 Mazdoori","Rs "+t.m),kv("⚙️ Parts","Rs "+t.po),kv("🌐 Bahar ka saman","Rs "+t.pq),kv("Discount","-Rs "+t.dc));
        if(t.owe.length){const h=document.createElement("div");h.className="hint";h.textContent="Udhaar: "+t.owe.map(o=>o.n+" "+o.a).join(", ");b.append(h)}
        det.append(b);return;
      }
      Object.keys(node.k).sort().reverse().forEach(k=>det.append(mk(node.k[k],depth+1,k,key+"/"+k)));
    };
    det.ontoggle=()=>{if(det.open){treeOpen.add(key);build()}else treeOpen.delete(key)};
    if(treeOpen.has(key)){det.open=true;build()}
    return det;
  };
  Object.keys(root.k).sort().reverse().forEach(y=>el.append(mk(root.k[y],0,y,"y"+y)));
  if(!Object.keys(root.k).length)el.textContent="Abhi koi bill nahi";
}

/* ---------- service ki yaad, bahar se liya hua ---------- */
function svcRender(){
  const sv=$("svc");sv.innerHTML="";const seen={},today=dk(new Date()),soon=addD(7);let any=0;
  bills.forEach(b=>{const k=norm(b.bike);if(!k||seen[k]||b.pending)return;seen[k]=1;
    if(b.next_service&&b.next_service<=soon){any++;
      const w=sm("📲",()=>wa(b.cust_phone,"Assalam o Alaikum "+(b.cust_name||"")+", aap ki bike "+b.bike+" ki agli service ka waqt ho gaya hai. "+SHOP));
      const d=row2(b.bike+" "+(b.cust_name||"")+" — "+b.next_service,[w]);if(b.next_service<today)d.style.background="#fde2e0";sv.append(d)}});
  if(!any)sv.textContent="Abhi koi service baqi nahi";
}
function outRender(){
  const ol=$("outl");ol.innerHTML="";
  if(!outs.length)ol.textContent="Abhi koi nahi";
  outs.forEach(o=>ol.append(row2(fmtD(new Date(o.created_at))+" · "+o.bike+" · "+o.item+(o.shop?" ("+o.shop+")":"")+" — Rs "+o.price)));
  outTogText();
}
const outTogText=()=>{$("outTog").textContent=$("outl").hidden?"▼ List dikhayein ("+outs.length+")":"▲ List band karein"};
$("outTog").onclick=()=>{const l=$("outl");l.hidden=!l.hidden;outTogText();if(l.hidden)$("outTog").scrollIntoView({block:"center"})};

/* ---------- mahine ki Excel ---------- */
function loadXLSX(){
  return new Promise((res,rej)=>{
    if(window.XLSX)return res(window.XLSX);
    const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    s.onload=()=>res(window.XLSX);s.onerror=()=>rej(new Error("Excel ka hissa load nahi hua. Internet check karein"));
    document.head.append(s);
  });
}
function csvDown(rows,name){
  const t=rows.map(r=>r.map(v=>'"'+String(v==null?"":v).replace(/"/g,'""')+'"').join(",")).join("\n");
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["﻿"+t],{type:"text/csv"}));a.download=name+".csv";document.body.append(a);a.click();a.remove();
}
$("xlGo").onclick=async()=>{
  const mv=$("xlMonth").value;if(!mv){say("Mahina chunein");return}
  const [y,m]=mv.split("-").map(Number),start=new Date(y,m-1,1),end=new Date(y,m,1);
  try{
    say("Excel ban rahi hai...");
    const inM=d=>{const t=new Date(d);return t>=start&&t<end};
    const B=bills.filter(b=>!b.pending&&inM(b.created_at)).sort((a,z)=>new Date(a.created_at)-new Date(z.created_at));
    const P=pays.filter(p=>inM(p.created_at));
    const O=await db("outside?select=*&created_at=gte."+enc(start.toISOString())+"&created_at=lt."+enc(end.toISOString())+"&order=created_at.asc&limit=5000")||[];
    let logs=[];try{logs=await db("stock_log?select=*&created_at=gte."+enc(start.toISOString())+"&order=created_at.asc&limit=20000")||[]}catch(e){}
    const days={};B.forEach(b=>{});
    const D={},get=k=>D[k]||(D[k]=blank());
    B.forEach(b=>{const d=get(dk(new Date(b.created_at))),m2=sumP(b.work),po=sumP(b.parts.filter(x=>!x.o)),pq=sumP(b.parts.filter(x=>x.o)),dc=b.discount||0,nv=b.total-dc,pv=b.prev_due||0,paid=b.paid==null?nv+pv:b.paid;
      d.n++;d.m+=m2;d.po+=po;d.pq+=pq;d.dc+=dc;d.net+=nv;d.mile+=paid;d.newU+=Math.max(0,nv-Math.max(0,paid-pv))});
    P.forEach(p=>{const d=get(dk(new Date(p.created_at)));d.mile+=p.amount;d.wapsi+=p.amount});
    const T=blank();Object.values(D).forEach(d=>addTo(T,d));
    const owedNow=bills.filter(b=>due(b)>0).reduce((t,b)=>t+due(b),0);
    const sum=[["Mahina",MON[m-1]+" "+y],["Dukaan",ME.name],[],["Bills (bikes)",T.n],["Mazdoori",T.m],["Parts (apne stock ke)",T.po],["Bahar ka saman",T.pq],["Discount",T.dc],["Kul kaam",T.net],["Jeb mein aaye (mile)",T.mile],["Naya udhaar",T.newU],["Purane udhaar ki wapsi",T.wapsi],["Kul baqaya abhi tak",owedNow]];
    const dayRows=[["Tareekh","Bikes","Mazdoori","Parts","Bahar ka saman","Discount","Kul kaam","Mile","Naya udhaar","Wapsi"]];
    Object.keys(D).sort().forEach(k=>{const d=D[k];dayRows.push([k,d.n,d.m,d.po,d.pq,d.dc,d.net,d.mile,d.newU,d.wapsi])});
    const billRows=[["Tareekh","Bike","Customer","Phone","Mazdoori","Parts","Bahar ka saman","Discount","Purana baqaya","Mile","Baqaya abhi"]];
    B.forEach(b=>billRows.push([dk(new Date(b.created_at))+" "+fmtT(new Date(b.created_at)),b.bike,b.cust_name||"",b.cust_phone||"",sumP(b.work),sumP(b.parts.filter(x=>!x.o)),sumP(b.parts.filter(x=>x.o)),b.discount||0,b.prev_due||0,b.paid==null?"":b.paid,due(b)]));
    const udhRows=[["Customer","Phone","Bike","Baqaya abhi"]];
    bills.filter(b=>due(b)>0).forEach(b=>udhRows.push([b.cust_name||"",b.cust_phone||"",b.bike,due(b)]));
    const outRows=[["Tareekh","Bike","Cheez","Dukaan","Qeemat"]];
    O.forEach(o=>outRows.push([dk(new Date(o.created_at)),o.bike,o.item,o.shop||"",o.price]));
    const key=s=>s.name+"|"+(s.brand||""),M={};
    const after={},rec={},sold={},oth={};
    logs.forEach(l=>{const k=l.name+"|"+(l.brand||""),t=new Date(l.created_at);
      if(t>=end)after[k]=(after[k]||0)+l.delta;
      else if(l.why==="add")rec[k]=(rec[k]||0)+l.delta;
      else if(l.why==="sale")sold[k]=(sold[k]||0)-l.delta;
      else oth[k]=(oth[k]||0)+l.delta});
    const stRows=[["Item","Company","Shuru mein","Aaya","Bika","Dusri tabdeeli","Ant mein","Abhi hai","Kharid qeemat (ek ki)","Ant ke maal ki qeemat"]];
    stk.forEach(s=>{const k=key(s),close=s.qty-(after[k]||0),op=close-(rec[k]||0)+(sold[k]||0)-(oth[k]||0);
      stRows.push([s.name,s.brand||"",op,rec[k]||0,sold[k]||0,oth[k]||0,close,s.qty,s.cost||"",s.cost?close*s.cost:""])});
    stRows.push([],["Nota: stock ki tabdeeli ka record us din se shuru hua jab app mein yeh hissa laga. Us se pehle ke mahine mein Aaya/Bika nahi dikhega."]);
    const fname=ME.name.replace(/[^\w]+/g,"_")+"_"+y+"-"+p2(m);
    try{
      const X=await loadXLSX(),wb=X.utils.book_new();
      [["Khulasa",sum],["Roz ka hisaab",dayRows],["Bills",billRows],["Udhaar",udhRows],["Bahar ka saman",outRows],["Stock",stRows]].forEach(([n,r])=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(r),n));
      X.writeFile(wb,fname+".xlsx");say("Excel tayyar ✔ (Downloads mein dekhein)");
    }catch(e){csvDown(sum.concat([[],["ROZ KA HISAAB"]],dayRows,[[],["BILLS"]],billRows,[[],["UDHAAR"]],udhRows,[[],["BAHAR KA SAMAN"]],outRows,[[],["STOCK"]],stRows),fname);say("Excel (CSV) tayyar ✔. Excel mein khul jayegi")}
  }catch(e){say("Excel nahi bani: "+e.message)}
};

(()=>{
// Private browsing and managed browser profiles may deny storage access.
// Keep the current session usable in memory in that case.
function readSetting(storage, key) {
 try { return window[storage].getItem(key) || ""; }
 catch { return ""; }
}
function saveSetting(storage, key, value) {
 try {
  if (value) window[storage].setItem(key, value);
  else window[storage].removeItem(key);
 } catch { /* The active connection and token are also held in S. */ }
}
const $=s=>document.querySelector(s),S={api:readSetting("localStorage","qr_api"),token:readSetting("sessionStorage","qr_token"),items:[],categories:[],viewer:null,assemblyItems:[],selectedComponentId:null};
if((location.pathname.startsWith("/s/")||location.pathname.startsWith("/n/")||navigator.userAgent.includes("QRMobile/")) && S.api && S.api!==location.origin){
 S.api=""; S.token="";
 saveSetting("localStorage","qr_api",""); saveSetting("sessionStorage","qr_token","");
}
const url=p=>(S.api?S.api.replace(/\/+$/,""):"")+p;
async function displayNumber(id){
 const data=await req("/api/mobile/parts/"+id+"/number");
 $("#card-number").value=data.number;S.cardNumber=data.number;if(S.editPart?.id===id)$("#edit-number").value=data.number;
 const block=$("#mark-preview");block.replaceChildren();
 for(const kind of ["qr","datamatrix"]){
  const img=document.createElement("img");img.alt=kind==="qr"?"QR":"Data Matrix";
  const response=await fetch(url("/api/mobile/parts/"+id+"/label/"+kind+"/svg"),{headers:{Authorization:"Bearer "+S.token}});
  if(!response.ok)throw Error("Ошибка формирования маркировки");
  const objectUrl=URL.createObjectURL(await response.blob());img.onload=img.onerror=()=>URL.revokeObjectURL(objectUrl);img.src=objectUrl;block.append(img);
 }
}
async function exportLabel(kind,ext){
 const path="/api/mobile/parts/"+S.detailId+"/label/"+kind+"/"+ext;
 return downloadBinary(path,$("#card-number").value+"-"+kind+"."+ext);
}
async function downloadBinary(path,filename){
 if(window.QRNative && typeof window.QRNative.postMessage==="function"){
  window.QRNative.postMessage(JSON.stringify({path,filename,token:S.token}));return;
 }
 const response=await fetch(url(path),{headers:{Authorization:"Bearer "+S.token}});
 if(!response.ok)throw Error("Не удалось скачать файл");
 const blob=await response.blob(),a=document.createElement("a"),u=URL.createObjectURL(blob);
 a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);
}
$("#number-copy").onclick=async()=>{const field=$("#card-number");try{await navigator.clipboard.writeText(field.value);note("Номер скопирован");return}catch{}field.select();note(document.execCommand("copy")?"Номер скопирован":"Скопируйте номер вручную");};
$("#mark-download").onclick=()=>exportLabel($("#mark-kind").value,$("#mark-format").value).catch(e=>note(e.message));
function displayShare(share){
 const field=$("#share-link");
 field.value=share.permalink||"";
 field.placeholder="Постоянный HTTPS-адрес пока не настроен";
 $("#share-copy").disabled=!share.permalink;
 $("#share-status").textContent=share.permalink?"":"Для выдачи общей ссылки укажите постоянный HTTPS-адрес сервера в файле share-origin.txt в папке базы QR.";
}
async function req(p,o={}){const token=S.token;const h=new Headers(o.headers||{});if(S.token)h.set("Authorization","Bearer "+S.token);if(o.body&&!(o.body instanceof FormData))h.set("Content-Type","application/json");const r=await fetch(url(p),{...o,headers:h,signal:o.signal || (o.method ? undefined : AbortSignal.timeout(15000))});const d=await r.json().catch(()=>({}));if(r.status===401 && token && token===S.token && document.body.classList.contains("signed-in")) endSession();if(!r.ok)throw Object.assign(Error(d.detail||"Ошибка "+r.status),{status:r.status});return d}
function can(...permissions){return S.role==="admin"||permissions.every(key=>S.permissions?.has(key))}
function applyPermissionUI(){
 const map={
  "#new":["card_create"],"#edit-part":["card_edit"],"#create-child":["card_create","bom_edit"],
  "#add-component":["bom_edit"],"#bom-form":["bom_edit"],"[data-bom-edit],[data-bom-remove]":["bom_edit"],
  "#category-create,#category-name,[data-rename],[data-delete]":["category_manage"],
  "#model-upload":["model_upload"],"[data-model-rename],[data-model-replace],#model-replace-form":["model_edit"],
  "#models-move,#model-move-form":["model_move"],"#models-delete":["model_delete"],"#document-upload":["document_upload"]
 };
 for(const [selector,keys] of Object.entries(map))for(const node of document.querySelectorAll(selector))node.toggleAttribute("data-denied",!can(...keys));
 $("#detail-category").disabled=!can("card_edit");
 for(const node of document.querySelectorAll(".model-check,#model-select-all"))node.toggleAttribute("data-denied",!(can("model_move")||can("model_delete")));
}
function accessOptions(form, selected=[],role="member"){
 form.elements.role.value=role;
 const fieldset=form.querySelector(".access-options");fieldset.replaceChildren();
 const legend=document.createElement("legend");legend.textContent="Разрешённые операции";fieldset.append(legend);
 const hint=document.createElement("small");hint.textContent="Просмотр каталога, чертежей и моделей и скачивание доступны всем участникам.";fieldset.append(hint);
 for(const [key,label] of Object.entries(S.permissionLabels||{})){
  const line=document.createElement("label"),box=document.createElement("input");
  box.type="checkbox";box.name="permission";box.value=key;box.checked=selected.includes(key);
  line.append(box,document.createTextNode(label));fieldset.append(line)
 }
 const sync=()=>{const admin=form.elements.role.value==="admin";fieldset.disabled=admin;fieldset.hidden=admin};
 form.elements.role.onchange=sync;sync();
}
function accessData(form,data){
 delete data.permission;
 data.permissions=form.elements.role.value==="admin"?[]:Array.from(form.querySelectorAll('input[name="permission"]:checked'),x=>x.value);
 return data;
}
function note(t){const x=$("#toast");x.textContent=t;x.classList.add("show");setTimeout(()=>x.classList.remove("show"),2800)}
function page(p){if(!document.body.classList.contains("signed-in"))return;if(p!=="detail"){stopPreview();closeDrawing();}$("#boot").classList.add("hidden");["catalog","settings","detail","categories","members"].forEach(x=>$("#"+x)?.classList.toggle("hidden",x!==p));$("#heading").textContent=({catalog:"Каталог деталей",settings:"Подключение",detail:"Карточка детали",categories:"Категории",members:"Пользователи и проекты"})[p];document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("active",x.dataset.page===p))}
function auth(first,msg){
 document.body.classList.remove("signed-in","choosing-server");
 $("#heading").textContent=first?"Создание рабочей области":"Вход в QR";
 const form=$("#auth-form");
 form.reset();
 form.elements.password.autocomplete=first?"new-password":"current-password";
 form.elements.password_confirmation.disabled=!first;
 form.elements.password_confirmation.required=first;
 $("#confirm-label").classList.toggle("hidden",!first);
 $("#project-picker").classList.add("hidden");
 $('[data-page="members"]').classList.add("hidden");
 $("#org").textContent="Рабочая область";
 $("#member-rows").replaceChildren();
 $("#create-user").reset();$("#boot").classList.add("hidden");$("#logout").classList.add("hidden");$("#auth").classList.remove("hidden");$("#catalog").classList.add("hidden");["settings","detail","categories","members"].forEach(x=>$("#"+x)?.classList.add("hidden"));$("#name-label").classList.toggle("hidden",!first);$("#org-label").classList.toggle("hidden",!first);$("#auth-form").elements.display_name.required=first;$("#auth-form").elements.organization_name.required=first;$("#auth-form").dataset.first=String(first);$("#auth-title").textContent=first?"Создайте рабочую область":"Вход в QR";$("#auth-note").textContent=msg|| (first?"Создайте администратора и первую организацию.":"Введите email и пароль.");$("#auth-submit").textContent=first?"Создать":"Войти"}
async function start(){
 $("#remote").value=S.api;
 $("#endpoint").textContent=url("/api");
 $("#mode").textContent=S.api?"Удалённый сервер":"Локальный сервер";
 try {
  if(S.token){
   try { await home(); return; }
   catch(error){
    if(error.status!==401)throw error;
    S.token="";
    saveSetting("sessionStorage","qr_token","");
   }
  }
  const status=await req("/api/setup-status");
  auth(status.setup_required);
 } catch(error){
  auth(false,"Не удалось открыть каталог. Проверьте подключение к серверу. "+error.message);
 }
}
async function home(){let m=await req("/api/me");
 const code=location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)\/?$/)?.[1];
 const number=location.pathname.match(/^\/n\/([0-9]{1,18})\/?$/)?.[1];
 let target=null,lookupError="";
 try {target=number?await req("/api/mobile/resolve/"+number):code?await req("/api/shared/"+encodeURIComponent(code)):null}
 catch(error){if(error.status!==404)throw error;lookupError=error.message;history.replaceState(null,"","/")}
 S.detailId=target?.part_id||location.pathname.match(/^\/parts\/([^/]+)/)?.[1];
 const linked=target?.project_id||new URLSearchParams(location.search).get("project");
 if(S.detailId && linked && linked!==m.active_project_id){
  await selectProject(linked);
  m=await req("/api/me");
 }
 const active=m.organizations.find(project=>project.id===m.active_project_id);
 document.body.classList.remove("choosing-server");
 document.body.classList.add("signed-in");
 S.project=active.id;S.role=active.role;S.userId=m.user.id;S.permissions=new Set(m.permissions||[]);S.permissionLabels=m.permission_labels||{};
 applyPermissionUI();
 $("#org").textContent=m.user.display_name;
 $("#project-select").replaceChildren(...m.organizations.map(project=>new Option(project.name,project.id,false,project.id===active.id)));
 $("#project-picker").classList.remove("hidden");
 $('[data-page="members"]').classList.toggle("hidden",active.role!=="admin");
 $("#auth").classList.add("hidden");$("#logout").classList.remove("hidden");await loadCategories();const id=S.detailId;if(id){page("detail");await showDetail(id)}else{page("catalog");await load()}if(lookupError)note(lookupError);updatePresence()}
async function loadCategories(){S.categories=await req("/api/categories");const options=S.categories.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join("");const sel=$("#part-category");if(sel)sel.innerHTML='<option value="">Без категории</option>'+options;const detail=$("#detail-category");if(detail){const current=detail.value;detail.innerHTML='<option value="">Без категории</option>'+options;detail.value=current}const filter=$("#category-filter");if(filter){const current=filter.value;filter.innerHTML='<option value="">Все категории</option>'+options;filter.value=current}}

function esc(v){return String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function load(){const q=encodeURIComponent($("#search").value),k=encodeURIComponent($("#filter").value),category=$("#category-filter").value;S.items=await req("/api/parts?q="+q+"&kind="+k);if(category)S.items=S.items.filter(p=>p.category_id===category);const cats=Object.fromEntries(S.categories.map(c=>[c.id,c.name]));$("#rows").innerHTML=S.items.map(p=>"<tr><td><b>"+esc(p.part_code)+"</b></td><td>"+esc(p.title)+"<small>"+esc(p.description)+"</small></td><td>"+(p.kind==="assembly"?"Сборка":"Деталь")+"</td><td>"+esc(cats[p.category_id]||"—")+"</td><td>"+esc(p.material||"—")+"</td><td>R"+p.revision+"</td><td><button data-id='"+p.id+"' class='open'>Открыть</button></td></tr>").join("")||'<tr><td colspan="7" class="empty">Записей пока нет. Создайте первую деталь или сборку.</td></tr>';$("#total").textContent=S.items.length;$("#parts").textContent=S.items.filter(x=>x.kind==="part").length;$("#assemblies").textContent=S.items.filter(x=>x.kind==="assembly").length;$("#count").textContent=S.items.length+" записей"}
function passwordsMatch(form){
 const confirm=form.elements.password_confirmation;
 if(confirm.value===form.elements.password.value)return true;
 confirm.setCustomValidity("Пароли не совпадают. Повторите пароль.");
 confirm.reportValidity();
 confirm.setCustomValidity("");
 return false;
}
$("#auth-server").onclick=()=>{
 document.body.classList.add("choosing-server");
 $("#settings").classList.remove("hidden");
 $("#remote").focus();
};
$("#auth-form").onsubmit=async e=>{e.preventDefault();const first=e.currentTarget.dataset.first==="true",data=Object.fromEntries(new FormData(e.currentTarget));if(first && !passwordsMatch(e.currentTarget))return;delete data.password_confirmation;try{const r=await req(first?"/api/setup":"/api/login",{method:"POST",body:JSON.stringify(data)});S.token=r.token;saveSetting("sessionStorage","qr_token",r.token);await home()}catch(x){note(x.message)}};
function descriptionItem(value=""){
 const row=document.createElement("div");row.className="description-item";
 const input=document.createElement("textarea");input.value=value;input.rows=2;input.setAttribute("aria-label","Пункт описания");
 const remove=document.createElement("button");remove.type="button";remove.textContent="Удалить";remove.onclick=()=>row.remove();
 row.append(input,remove);$("#description-items").append(row);
}
$("#description-add").onclick=()=>descriptionItem();
function openPartForm(part=null,parent=null){
 const form=$("#part-form");form.reset();S.editPart=part;S.createParent=parent;
 $("#description-items").replaceChildren();
 $("#part-form-title").textContent=part?"Редактирование карточки":parent?"Новая запись в сборке":"Новая карточка";
 $("#revision-summary-label").classList.toggle("hidden",!part);
 $("#edit-number-label").classList.toggle("hidden",!part);
 $("#edit-number").value=part?(S.cardNumber||"Загрузка…"):"";
 $("#child-quantity-label").classList.toggle("hidden",!parent);
 if(part){
  for(const key of ["part_code","title","kind","category_id","material","mass","dimensions"])form.elements[key].value=part[key]||"";
  for(const value of (part.description||"").split("\n"))descriptionItem(value);
 }else descriptionItem();
 $("#modal").classList.remove("hidden");
}
$("#new").onclick=()=>openPartForm();
$("#edit-part").onclick=()=>openPartForm(S.currentPart);
$("#create-child").onclick=()=>openPartForm(null,S.detailId);
$("#close").onclick=()=>$("#modal").classList.add("hidden");
$("#part-form").onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button.primary");
 button.disabled=true;
 try{
  const data=Object.fromEntries(new FormData(form));data.category_id=data.category_id||null;
  data.description=Array.from($("#description-items").querySelectorAll("textarea"),x=>x.value).join("\n").trim();
  if(S.editPart){data.expected_revision=S.editPart.revision;delete data.quantity;await req("/api/parts/"+S.editPart.id,{method:"PUT",body:JSON.stringify(data)})}
  else{delete data.summary;if(S.createParent){data.parent_id=S.createParent;data.quantity=Number(data.quantity)}else delete data.quantity;await req("/api/parts",{method:"POST",body:JSON.stringify(data)})}
  $("#modal").classList.add("hidden");form.reset();
  if(S.editPart||S.createParent)await showDetail(S.detailId);else await load();
  note(S.editPart?"Карточка обновлена":"Карточка создана");
 }catch(x){note(x.message)}finally{button.disabled=false}
};
$("#rows").onclick=e=>{const id=e.target.dataset.id;if(id)location.href="/parts/"+id};
let timer;$("#search").oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>load().catch(x=>note(x.message)),250)};$("#filter").onchange=()=>load().catch(x=>note(x.message));$("#category-filter").onchange=()=>load().catch(x=>note(x.message));
function endSession(){
 document.body.classList.remove("signed-in","choosing-server");
 S.token="";
 saveSetting("sessionStorage","qr_token","");
 location.replace("/");
}
$("#logout").onclick=endSession;
window.addEventListener("pagehide",()=>document.body.classList.remove("signed-in"));
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload();});
$("#connect").onclick=()=>{const v=$("#remote").value.trim().replace(/\/+$/,"");if(!/^https?:\/\//i.test(v))return note("Введите полный URL сервера");document.body.classList.remove("signed-in");S.api=v;saveSetting("localStorage","qr_api",v);S.token="";saveSetting("sessionStorage","qr_token","");start()};
$("#local").onclick=()=>{saveSetting("localStorage","qr_api","");saveSetting("sessionStorage","qr_token","");location.href="/"};
document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>{if(!document.body.classList.contains("signed-in"))return;page(b.dataset.page);if(b.dataset.page==="catalog")load().catch(x=>note(x.message));if(b.dataset.page==="settings")loadPairing();if(b.dataset.page==="members")refreshMembers().catch(x=>note(x.message));if(b.dataset.page==="categories")loadCategories().then(renderCategories).catch(x=>note(x.message))});
$("#category-create").onclick=async()=>{const name=$("#category-name").value.trim();if(!name)return note("Введите название категории");try{await req("/api/categories",{method:"POST",body:JSON.stringify({name})});$("#category-name").value="";await loadCategories();renderCategories();note("Категория создана")}catch(e){note(e.message)}};
function renderCategories(){$("#category-rows").innerHTML=S.categories.map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+c.part_count+'</td><td><button data-rename="'+c.id+'">Переименовать</button> <button data-delete="'+c.id+'">Удалить</button></td></tr>').join("")||'<tr><td colspan="3">Категорий пока нет</td></tr>';applyPermissionUI()}
$("#category-rows").onclick=async e=>{try{if(e.target.dataset.delete){if(!confirm("Удалить категорию? Детали сохранятся без категории."))return;await req("/api/categories/"+e.target.dataset.delete,{method:"DELETE"})}if(e.target.dataset.rename){const c=S.categories.find(x=>x.id===e.target.dataset.rename),name=prompt("Новое название категории",c.name);if(name===null)return;await req("/api/categories/"+c.id,{method:"PATCH",body:JSON.stringify({name})})}await loadCategories();renderCategories();await load()}catch(x){note(x.message)}};
$("#detail-category").onchange=async e=>{
 const p=S.currentPart;if(!p)return;
 const category=e.target.value||null;
 try{await req("/api/parts/"+p.id,{method:"PUT",body:JSON.stringify({part_code:p.part_code,title:p.title,kind:p.kind,description:p.description,material:p.material,mass:p.mass,dimensions:p.dimensions,category_id:category,expected_revision:p.revision,summary:"Изменение категории"})});await showDetail(p.id);note("Категория обновлена")}
 catch(x){e.target.value=p.category_id||"";note(x.message)}
};
$("#share-copy").onclick=async()=>{
 const field=$("#share-link");
 try{
  if(navigator.clipboard){await navigator.clipboard.writeText(field.value);note("Ссылка скопирована");return}
 }catch{}
 field.focus();field.select();
 note(document.execCommand("copy")?"Ссылка скопирована":"Нажмите Ctrl+C, чтобы скопировать ссылку");
};
function closeDrawing(){
 if(S.drawingUrl)URL.revokeObjectURL(S.drawingUrl);
 S.drawingUrl=null;S.drawingRequest=(S.drawingRequest||0)+1;
 $("#drawing-content").replaceChildren();$("#drawing-preview").classList.add("hidden");
}
$("#drawing-close").onclick=closeDrawing;
async function showDrawing(id,name){
 closeDrawing();const generation=S.drawingRequest;
 const r=await fetch(url("/api/documents/"+encodeURIComponent(id)+"/preview"),{headers:{Authorization:"Bearer "+S.token}});
 if(!r.ok){const err=await r.json().catch(()=>({}));throw Error(err.detail||"Не удалось открыть чертёж")}
 const blob=await r.blob();if(generation!==S.drawingRequest)return;
 if(!["application/pdf","image/png","image/jpeg"].includes(blob.type))throw Error("Формат предпросмотра не поддерживается");
 S.drawingUrl=URL.createObjectURL(blob);
 const view=document.createElement(blob.type==="application/pdf"?"iframe":"img");
 view.title=name;view.alt=name;view.src=S.drawingUrl;
 $("#drawing-name").textContent=name;$("#drawing-content").replaceChildren(view);
 $("#drawing-preview").classList.remove("hidden");
 $("#drawing-preview").scrollIntoView({block:"nearest"});
}
$("#documents").onclick=e=>{
 const preview=e.target.closest("[data-doc-preview]"),button=e.target.closest("[data-doc]");
 if(preview)showDrawing(preview.dataset.docPreview,preview.dataset.filename).catch(x=>note(x.message));
 else if(button)downloadComponentFile("doc",button.dataset.doc,button.dataset.filename).catch(x=>note(x.message));
};
$("#document-upload").onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button");button.disabled=true;
 try{await req("/api/parts/"+S.detailId+"/documents",{method:"POST",body:new FormData(form)});form.reset();await showDetail(S.detailId);note("Документ добавлен")}catch(x){note(x.message)}finally{button.disabled=false}
};
window.addEventListener("pagehide",()=>{closeDrawing();stopPreview();S.stepCache=null;S.stepWorker?.terminate();S.stepWorker=null});
$("#detail-back").onclick=()=>location.href="/";
$("#models-list").onclick=async e=>{
 try{
  const d=e.target.dataset;
  if(d.modelRename){
   const model=S.models.find(m=>m.id===d.modelRename);if(!model)return;
   const name=prompt("Имя файла (с текущим расширением)",model.original_filename);if(name===null)return;
   await req("/api/models/"+model.id,{method:"PATCH",body:JSON.stringify({filename:name})});await showDetail(S.detailId);note("Имя модели изменено");return
  }
  if(d.modelReplace){
   const model=S.models.find(m=>m.id===d.modelReplace);if(!model)return;
   const form=$("#model-replace-form");form.reset();S.replaceModelId=model.id;
   $("#model-replace-name").textContent=model.original_filename;form.classList.remove("hidden");return
  }
  if(d.modelPreview){const model=S.models.find(m=>m.id===d.modelPreview);if(model)await load3d(model);return}
  if(d.modelDownload)await downloadBinary("/api/models/"+d.modelDownload+"/download",d.filename||"model");
 }catch(x){note(x.message)}
};
$("#model-replace-cancel").onclick=()=>$("#model-replace-form").classList.add("hidden");
$("#model-replace-form").onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button.primary");
 if(!confirm("Заменить исходный 3D-файл? Старая геометрия будет удалена. Номер карточки сохранится."))return;
 button.disabled=true;
 try{
  const id=S.replaceModelId;
  const result=await req("/api/models/"+id+"/file",{method:"PUT",body:new FormData(form)});
  if(S.viewer?.modelId===id||S.previewModel?.id===id)stopPreview();
  S.stepCache=null;form.reset();await showDetail(S.detailId);
  note("Файл заменён, номер карточки сохранён"+(result.cleanup_failed?" · Старый файл остался на диске":""));
 }catch(x){note(x.message)}finally{button.disabled=false}
};
$("#model-upload").onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,id=S.detailId;try{await req("/api/parts/"+id+"/models",{method:"POST",body:new FormData(form)});form.reset();await showDetail(id);note("3D-модель загружена")}catch(x){note(x.message)}};
function renderAssembly(items,isAssembly){
 const panel=$("#assembly-panel");panel.classList.toggle("hidden",!isAssembly);
 if(!isAssembly){S.assemblyItems=[];S.selectedComponentId=null;return}
 S.assemblyItems=Array.isArray(items)?items:[];
 S.collapsed=S.collapsed||new Set();
 const byParent=new Map();for(const item of S.assemblyItems){if(!byParent.has(item.assembly_part_id))byParent.set(item.assembly_part_id,[]);byParent.get(item.assembly_part_id).push(item)}
 const query=$("#assembly-search").value.trim().toLocaleLowerCase(),matches=new Set(),seen=new Set();
 // A search result includes all its ancestors, regardless of collapsed state.
 function match(id,path){
  if(path.has(id)||path.size>=64)return false;
  if(seen.has(id))return matches.has(id);
  const next=new Set(path);next.add(id);let found=false;
  for(const x of byParent.get(id)||[]){const own=(x.part_code+" "+x.title).toLocaleLowerCase().includes(query);const nested=match(x.component_part_id,next);if(own||nested)found=true}
  seen.add(id);if(found)matches.add(id);return found
 }
 if(query)match(S.detailId,new Set());
 const rows=[];let truncated=false;
 function walk(id,depth,path){
  if(depth>=64||path.has(id)){truncated=true;return}
  const next=new Set(path);next.add(id);
  for(const x of byParent.get(id)||[]){
   if(rows.length>=3000){truncated=true;return}
   const own=(x.part_code+" "+x.title).toLocaleLowerCase().includes(query);
   if(query&&!own&&!matches.has(x.component_part_id))continue;
   const children=(byParent.get(x.component_part_id)||[]).length>0;
   const collapsed=S.collapsed.has(x.id)&&!query;
   const toggle=children?'<button type="button" class="assembly-toggle" data-tree-toggle="'+esc(x.id)+'" aria-label="Развернуть или свернуть">'+(collapsed?"▸":"▾")+'</button>':"";
   rows.push('<tr data-component-id="'+esc(x.component_part_id)+'" class="'+(x.component_part_id===S.selectedComponentId?"component-selected ":"")+(query&&own?"component-match":"")+'"><td>'+esc(x.position_no||"—")+'</td><td class="assembly-tree-cell" style="padding-left:'+Math.min(depth,12)*16+'px">'+toggle+'<b>'+esc(x.part_code)+'</b></td><td>'+esc(x.title)+(x.kind==="assembly"?" · сборка":"")+'</td><td>'+esc(x.quantity)+' '+esc(x.unit_code||"шт.")+'</td><td><a href="/parts/'+encodeURIComponent(x.component_part_id)+'">Карточка</a> <button type="button" data-bom-edit="'+esc(x.id)+'">Изм.</button> <button type="button" data-bom-remove="'+esc(x.id)+'">Искл.</button></td></tr>');
   if(children&&!collapsed)walk(x.component_part_id,depth+1,next);
  }
 }
 walk(S.detailId,0,new Set());
 $("#assembly-count").textContent=rows.length+" позиций"+(truncated?" (ограничение отображения)":"");
 $("#assembly-rows").innerHTML=rows.join("")||'<tr><td colspan="5" class="empty">'+(query?"Совпадений не найдено":"В сборку пока не добавлены компоненты")+'</td></tr>';applyPermissionUI();
}
async function fillPartOptions(select,exclude){
 const items=await req("/api/parts");select.replaceChildren(new Option("Выберите карточку",""),...items.filter(p=>p.id!==exclude).sort((a,b)=>a.part_code.localeCompare(b.part_code)).map(p=>new Option(p.part_code+" — "+p.title+(p.kind==="assembly"?" (сборка)":""),p.id)));
}
$("#add-component").onclick=async()=>{
 const form=$("#bom-form");
 try{await fillPartOptions(form.elements.component_part_id,S.detailId);form.elements.position_no.value=1+Math.max(0,...S.assemblyItems.filter(x=>x.assembly_part_id===S.detailId).map(x=>x.position_no));form.classList.remove("hidden")}
 catch(x){note(x.message)}
};
$("#bom-cancel").onclick=()=>$("#bom-form").classList.add("hidden");
$("#bom-form").onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button.primary");button.disabled=true;
 try{const data=Object.fromEntries(new FormData(form));data.quantity=Number(data.quantity);data.position_no=Number(data.position_no);await req("/api/parts/"+S.detailId+"/bom",{method:"POST",body:JSON.stringify(data)});form.classList.add("hidden");await refreshTree();note("Компонент добавлен")}
 catch(x){note(x.message)}finally{button.disabled=false}
};
async function refreshTree(){renderAssembly(await req("/api/parts/"+S.detailId+"/tree"),true)}
async function showComponentDetail(partId){
 S.selectedComponentId=partId;
 renderAssembly(S.assemblyItems,true);
 const box=$("#component-detail");
 box.innerHTML='<div class="empty">Загружаю данные компонента…</div>';
 try{
  const d=await req("/api/parts/"+encodeURIComponent(partId)),p=d.part;
  const models=await req("/api/parts/"+encodeURIComponent(partId)+"/models");
  const docs=(d.documents||[]).map(x=>'<li><span>'+esc(x.original_filename)+' <small>R'+esc(x.version_number)+'</small></span><button type="button" data-component-download-doc="'+esc(x.id)+'" data-filename="'+esc(x.original_filename)+'">Скачать</button></li>').join("");
  const modelRows=models.map(x=>'<li><span>'+esc(x.original_filename)+' <small>'+esc(x.file_format)+' · '+esc(x.size_bytes)+' байт</small></span><span><button type="button" data-component-download-model="'+esc(x.id)+'" data-filename="'+esc(x.original_filename)+'">Скачать</button> '+(["STL","OBJ","STEP","STP"].includes(x.file_format)?'<button type="button" data-component-preview="'+esc(x.id)+'">3D</button>':"")+'</span></li>').join("");
  if(S.selectedComponentId!==partId)return;
  box.innerHTML='<div class="component-detail-head"><small>ВЫБРАННЫЙ КОМПОНЕНТ</small><h3>'+esc(p.part_code)+'</h3><b>'+esc(p.title)+'</b></div><dl class="component-fields"><div><dt>Тип</dt><dd>'+(p.kind==="assembly"?"Сборка":"Деталь")+'</dd></div><div><dt>Материал</dt><dd>'+esc(p.material||"—")+'</dd></div><div><dt>Масса</dt><dd>'+esc(p.mass||"—")+'</dd></div><div><dt>Габариты</dt><dd>'+esc(p.dimensions||"—")+'</dd></div><div><dt>Ревизия</dt><dd>R'+esc(p.revision)+'</dd></div></dl><p class="component-description">'+esc(p.description||"Описание не заполнено")+'</p><h4>Документы ('+(d.documents||[]).length+')</h4><ul class="component-files">'+(docs||"<li>Документы не добавлены</li>")+'</ul><h4>3D-файлы ('+models.length+')</h4><ul class="component-files">'+(modelRows||"<li>3D-модели не добавлены</li>")+'</ul>';
 }catch(e){if(S.selectedComponentId===partId)box.innerHTML='<div class="empty">'+esc(e.message)+'</div>'}
}
async function downloadComponentFile(kind,id,filename){
 return downloadBinary("/api/"+(kind==="doc"?"documents":"models")+"/"+encodeURIComponent(id)+"/download",filename||"file");
}
$("#assembly-search").oninput=()=>renderAssembly(S.assemblyItems,true);
$("#assembly-rows").onclick=async e=>{
 if(e.target.closest("a"))return;
 const toggle=e.target.dataset.treeToggle;
 if(toggle){S.collapsed.has(toggle)?S.collapsed.delete(toggle):S.collapsed.add(toggle);renderAssembly(S.assemblyItems,true);return}
 const edit=e.target.dataset.bomEdit,remove=e.target.dataset.bomRemove;
 if(edit||remove){
  const item=S.assemblyItems.find(x=>x.id===(edit||remove));if(!item)return;
  const path="/api/parts/"+item.assembly_part_id+"/bom/"+item.id;
  try{
   if(remove){if(!confirm("Исключить "+item.part_code+" из этой сборки? Карточка и файлы сохранятся."))return;await req(path,{method:"DELETE"})}
   else{
    const q=prompt("Количество",item.quantity);if(q===null)return;
    const unit=prompt("Единица измерения",item.unit_code);if(unit===null)return;
    const pos=prompt("Номер позиции",item.position_no);if(pos===null)return;
    if(!Number.isFinite(Number(q))||Number(q)<=0||!unit.trim()||pos.trim()===""||!Number.isInteger(Number(pos))||Number(pos)<0)throw Error("Проверьте количество, единицу измерения и позицию");
    await req(path,{method:"PATCH",body:JSON.stringify({quantity:Number(q),unit_code:unit.trim(),position_no:Number(pos)})});
   }
   await refreshTree();$("#component-detail").textContent="Выберите компонент для просмотра.";note("Состав сборки обновлён");
  }catch(x){note(x.message)}
  return;
 }
 const row=e.target.closest("tr[data-component-id]");if(row)showComponentDetail(row.dataset.componentId).catch(x=>note(x.message));
};
$("#component-detail").onclick=async e=>{
 try{
  const doc=e.target.dataset.componentDownloadDoc,model=e.target.dataset.componentDownloadModel,preview=e.target.dataset.componentPreview;
  if(doc)await downloadComponentFile("doc",doc,e.target.dataset.filename);
  else if(model)await downloadComponentFile("model",model,e.target.dataset.filename);
  else if(preview){const models=await req("/api/parts/"+encodeURIComponent(S.selectedComponentId)+"/models"),m=models.find(x=>x.id===preview);if(m)await load3d(m)}
 }catch(x){note(x.message)}
};
async function showDetail(id){closeDrawing();S.cardNumber=null;$("#card-number").value="";const d=await req("/api/parts/"+id),p=d.part;S.currentPart=p;renderAssembly(p.kind==="assembly"?await req("/api/parts/"+id+"/tree"):[],p.kind==="assembly");const revisions=await req("/api/parts/"+id+"/revisions");$("#revision-history").replaceChildren(...revisions.map(r=>{const li=document.createElement("li");li.textContent="R"+r.revision+" · "+r.created_at+" · "+r.summary;return li}));$("#detail-title").textContent=p.title;$("#detail-code").textContent=p.part_code;$("#detail-meta").innerHTML="<div>Тип<b>"+(p.kind==="assembly"?"Сборка":"Деталь")+"</b></div><div>Материал<b>"+esc(p.material||"—")+"</b></div><div>Масса<b>"+esc(p.mass||"—")+"</b></div><div>Габариты<b>"+esc(p.dimensions||"—")+"</b></div><div>Ревизия карточки<b>R"+p.revision+"</b></div>";$("#detail-description").textContent=p.description||"Описание не заполнено";const share=await req("/api/parts/"+id+"/share");displayShare(share);try{await displayNumber(id)}catch(e){note(e.message)}$("#detail-category").innerHTML='<option value="">Без категории</option>'+S.categories.map(c=>'<option value="'+esc(c.id)+'" '+(c.id===p.category_id?"selected":"")+'>'+esc(c.name)+'</option>').join("");$("#documents").innerHTML=d.documents.map(x=>"<li>"+esc(x.original_filename)+' <small>Версия '+esc(x.version_number)+'</small> '+(/\.(pdf|png|jpe?g)$/i.test(x.original_filename)?'<button type="button" data-doc-preview="'+esc(x.id)+'" data-filename="'+esc(x.original_filename)+'">Просмотр</button> ':"")+'<button type="button" data-doc="'+esc(x.id)+'" data-filename="'+esc(x.original_filename)+'">Скачать</button></li>').join("")||"<li>Файлов пока нет</li>";const models=await req("/api/parts/"+id+"/models");S.models=models;$("#model-replace-form").classList.add("hidden");$("#model-select-all").checked=false;$("#model-move-form").classList.add("hidden");$("#models-list").innerHTML=models.map(m=>'<li><label><input type="checkbox" class="model-check" value="'+esc(m.id)+'" aria-label="Выбрать модель"> </label>'+esc(m.original_filename)+' ('+m.file_format+') — '+(["STL","OBJ","STEP","STP"].includes(m.file_format)?'<button type="button" data-model-preview="'+m.id+'">просмотр</button> ':"")+'<button type="button" data-model-download="'+m.id+'" data-filename="'+esc(m.original_filename)+'">скачать</button> <button type="button" data-model-rename="'+esc(m.id)+'">Переименовать</button> <button type="button" data-model-replace="'+esc(m.id)+'">Заменить файл</button></li>').join("")||"<li>3D-модели не добавлены</li>";applyPermissionUI();const preview=models.find(m=>m.id===S.previewModel?.id)||models.find(m=>["STL","OBJ","STEP","STP"].includes(m.file_format));if(preview){if(S.viewer?.modelId!==preview.id||S.previewController)load3d(preview)}else{stopPreview();$("#viewer-note").textContent="Загрузите STL, OBJ или STEP для интерактивного просмотра."}}
function selectedModels(){return Array.from(document.querySelectorAll(".model-check:checked"),x=>x.value)}
$("#model-select-all").onchange=e=>document.querySelectorAll(".model-check").forEach(x=>x.checked=e.target.checked);
async function modelBatch(action,target_part_id=null){
 const ids=selectedModels();if(!ids.length)throw Error("Выберите хотя бы одну модель");
 if(action==="delete"&&!confirm("Удалить выбранные 3D-файлы ("+ids.length+")? Это действие необратимо."))return;
 const result=await req("/api/parts/"+S.detailId+"/models/batch",{method:"POST",body:JSON.stringify({ids,action,target_part_id})});
 await showDetail(S.detailId);note("Обработано моделей: "+result.count+(result.cleanup_failures?" · Некоторые файлы остались на диске":""));
}
$("#models-delete").onclick=()=>modelBatch("delete").catch(x=>note(x.message));
$("#models-move").onclick=async()=>{
 if(!selectedModels().length)return note("Выберите хотя бы одну модель");
 const form=$("#model-move-form");try{await fillPartOptions(form.elements.target_part_id,S.detailId);form.classList.remove("hidden")}catch(x){note(x.message)}
};
$("#model-move-cancel").onclick=()=>$("#model-move-form").classList.add("hidden");
$("#model-move-form").onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button.primary");button.disabled=true;
 try{await modelBatch("move",form.elements.target_part_id.value)}catch(x){note(x.message)}finally{button.disabled=false}
};
function disposeViewer(){
 const v=S.viewer;if(!v)return;
 cancelAnimationFrame(v.frame);v.resizeObserver?.disconnect();
 v.scene.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(x=>x.dispose());else o.material?.dispose()});
 v.renderer.clear();v.renderer.dispose();S.viewer=null;
}
function stopPreview(){
 S.previewController?.abort();S.previewController=null;disposeViewer();S.previewModel=null;
 $("#viewer-fit").disabled=true;$("#model-dimensions").textContent="";
}
function parseStep(buffer,quality,signal){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(new DOMException("Отменено","AbortError"));return}
  const worker=S.stepWorker||(S.stepWorker=new Worker("/step-worker.js?v=1"));
  const cleanup=()=>{signal.removeEventListener("abort",abort);worker.onmessage=null;worker.onerror=null;};
  const discard=()=>{worker.terminate();if(S.stepWorker===worker)S.stepWorker=null};
  const abort=()=>{cleanup();discard();reject(new DOMException("Отменено","AbortError"))};
  signal.addEventListener("abort",abort,{once:true});
  worker.onmessage=({data})=>{cleanup();if(data.error){discard();reject(Error(data.error))}else resolve(data)};
  worker.onerror=()=>{cleanup();discard();reject(Error("Ошибка фонового модуля OpenCascade. Проверьте установку STEP runtime."))};
  try{worker.postMessage({buffer,quality},[buffer])}catch(error){cleanup();discard();reject(error)}
 });
}
$("#viewer-quality").onchange=()=>{if(S.previewModel&&["STEP","STP"].includes(S.previewModel.file_format))load3d(S.previewModel)};
async function load3d(m){
 const noteEl=$("#viewer-note"),canvas=$("#model-view");
 const quality=$("#viewer-quality").value,isStep=["STEP","STP"].includes(m.file_format);
 S.previewController?.abort();const controller=new AbortController();S.previewController=controller;const signal=controller.signal;
 S.previewModel=m;$("#viewer-fit").disabled=true;$("#model-dimensions").textContent="";
 noteEl.textContent="Загрузка 3D-модели…";
 let pendingRenderer=null,pendingScene=null,pendingObject=null;
 try{
  if(!window.THREE)throw Error("Локальная 3D-библиотека не загружена.");
  const cacheKey=S.project+":"+m.id+":"+m.checksum_sha256+":"+quality;
  let cad=isStep&&S.stepCache?.key===cacheKey?S.stepCache.data:null,buffer;
  if(!cad){
   if(isStep){
    const runtime=await fetch("/vendor/occt/occt-import-js.wasm",{method:"HEAD",signal});
    if(!runtime.ok)throw Error("STEP-просмотр не установлен. Подключите интернет и запустите install_step_runtime.py.");
   }
   const response=await fetch(url("/api/models/"+m.id+"/download"),{headers:{Authorization:"Bearer "+S.token},signal});
   if(!response.ok)throw Error("Не удалось получить файл 3D-модели.");
   buffer=await response.arrayBuffer();
   if(isStep){
    noteEl.textContent="STEP: фоновое построение триангуляции…";
    cad=await parseStep(buffer,quality,signal);
    // Cache only one bounded preview, per authenticated project, for repeated opening.
    S.stepCache=cad.bytes<=64*1024*1024?{key:cacheKey,data:cad}:null;
   }
  }
  if(signal.aborted)return;
  disposeViewer();
  const renderer=pendingRenderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.setSize(canvas.clientWidth,Math.max(canvas.clientHeight,1),false);
  const scene=pendingScene=new THREE.Scene();scene.background=new THREE.Color(0x101b23);
  const camera=new THREE.PerspectiveCamera(42,Math.max(canvas.clientWidth,1)/Math.max(canvas.clientHeight,1),.01,1e9);
  scene.add(new THREE.HemisphereLight(0xffffff,0x405060,2));
  const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(1,2,3);scene.add(key);
  const fill=new THREE.DirectionalLight(0x9bbcff,.7);fill.position.set(-2,-1,-2);scene.add(fill);
  let object;
  if(m.file_format==="STL"){const geometry=new THREE.STLLoader().parse(buffer);geometry.computeVertexNormals();object=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:0x91bdb5,metalness:.28,roughness:.42,side:THREE.DoubleSide}))}
  else if(m.file_format==="OBJ"){object=new THREE.OBJLoader().parse(new TextDecoder().decode(buffer));object.traverse(node=>{if(node.isMesh){node.material=new THREE.MeshStandardMaterial({color:0x91bdb5,metalness:.2,roughness:.48,side:THREE.DoubleSide});node.geometry.computeVertexNormals()}})}
  else if(m.file_format==="STEP"||m.file_format==="STP"){
   object=new THREE.Group();pendingObject=object;
   for(const part of cad.meshes){
    const positions=part.positions;
    const geometry=new THREE.BufferGeometry();geometry.setAttribute("position",new THREE.BufferAttribute(positions,3));
    const normals=part.normals;if(normals?.length===positions.length)geometry.setAttribute("normal",new THREE.BufferAttribute(normals,3));
    const indices=part.indices;if(indices?.length)geometry.setIndex(new THREE.BufferAttribute(indices,1));
    if(!normals||normals.length!==positions.length)geometry.computeVertexNormals();
    const fallback=Array.isArray(part.color)&&part.color.length>=3?part.color:[0.57,0.74,0.71];
    const faces=Array.isArray(part.brep_faces)?part.brep_faces:[];
    const materials=[],materialByColor=new Map();
    const materialFor=colorValues=>{const values=Array.isArray(colorValues)&&colorValues.length>=3?colorValues:fallback,key=values.map(v=>Number(v).toFixed(5)).join(",");if(!materialByColor.has(key)){materialByColor.set(key,materials.length);materials.push(new THREE.MeshStandardMaterial({color:new THREE.Color(values[0],values[1],values[2]),metalness:.22,roughness:.48,side:THREE.DoubleSide}))}return materialByColor.get(key)};
    if(indices?.length&&faces.length){
     // Merge adjacent faces of equal color into one draw call, preserve uncolored gaps.
     let offset=0;const runs=[];
     const add=(start,count,material)=>{if(count<=0)return;const last=runs[runs.length-1];if(last&&last.start+last.count===start&&last.material===material)last.count+=count;else runs.push({start,count,material})};
     for(const face of faces){
      const first=Math.max(offset,Math.min(indices.length,Math.max(0,Number(face.first)||0)*3));
      const last=Math.min(indices.length,Math.max(first,(Number(face.last)+1)*3||first));
      if(first>offset)add(offset,first-offset,materialFor(fallback));
      add(first,last-first,materialFor(face.color));offset=last;
     }
     if(offset<indices.length)add(offset,indices.length-offset,materialFor(fallback));
     for(const run of runs)geometry.addGroup(run.start,run.count,run.material);
    }
    if(!materials.length)materials.push(new THREE.MeshStandardMaterial({color:new THREE.Color(fallback[0],fallback[1],fallback[2]),metalness:.22,roughness:.48,side:THREE.DoubleSide}));
    const mesh=new THREE.Mesh(geometry,materials.length===1?materials[0]:materials);
    mesh.name=part.name||"STEP body";object.add(mesh);
   }
   if(!object.children.length)throw Error("STEP-файл прочитан, но триангуляция не содержит отображаемых тел.");
  }
  else throw Error("Формат этой 3D-модели не поддерживается для просмотра.");pendingObject=object;const bounds=new THREE.Box3().setFromObject(object),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3()),maxDim=Math.max(size.x,size.y,size.z);
  if(!Number.isFinite(maxDim)||maxDim<=0)throw Error("В модели нет корректной геометрии.");
  object.position.sub(center);scene.add(object);const dimensionUnit=(m.file_format==="STEP"||m.file_format==="STP")?"мм (выход OpenCascade)":"единицы исходной модели — не определены";$("#model-dimensions").textContent="Габариты модели: "+size.x.toFixed(2)+" × "+size.y.toFixed(2)+" × "+size.z.toFixed(2)+" "+dimensionUnit;
  const grid=new THREE.GridHelper(maxDim*4,20,0x38505b,0x263943);grid.position.y=-size.y/2;scene.add(grid);
  const meshes=[];let triangleCount=0;
  object.traverse(node=>{if(node.isMesh){meshes.push(node);triangleCount+=(node.geometry.index?.count||node.geometry.attributes.position.count)/3}});
  const edgeObjects=[];let edgesBuilt=false;
  const showEdges=enabled=>{
   if(enabled&&!edgesBuilt){
    for(const mesh of meshes){
     const material=new THREE.LineBasicMaterial({color:0x23343d,transparent:true,opacity:.92});
     const line=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry,25),material);
     mesh.add(line);edgeObjects.push(line);
     for(const m of (Array.isArray(mesh.material)?mesh.material:[mesh.material])){m.polygonOffset=true;m.polygonOffsetFactor=1;m.polygonOffsetUnits=1}
    }
    edgesBuilt=true;
   }
   for(const line of edgeObjects)line.visible=enabled;
  };
  const automaticEdges=triangleCount<=200000;
  if(!automaticEdges)$("#viewer-edges").checked=false;
  showEdges($("#viewer-edges").checked);
  const target=new THREE.Vector3(0,0,0),radius=maxDim/2;
  const fit=()=>{const distance=(radius/Math.sin(THREE.MathUtils.degToRad(camera.fov/2)))*1.25;camera.position.copy(target).add(new THREE.Vector3(distance*.9,distance*.72,distance*1.05));camera.near=Math.max(radius/10000,.001);camera.far=Math.max(radius*100,1000);camera.updateProjectionMatrix();camera.lookAt(target)};
  fit();let pointer=null,mode="rotate",theta=0,phi=0,distance=camera.position.distanceTo(target);
  const syncAngles=()=>{const spherical=new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));theta=spherical.theta;phi=spherical.phi;distance=spherical.radius};syncAngles();
  const updateCamera=()=>{camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(distance,phi,theta)));camera.lookAt(target);requestDraw()};
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{mode=e.button===2||e.button===1?"pan":"rotate";pointer={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId)};
  canvas.onpointerup=()=>pointer=null;canvas.onpointercancel=()=>pointer=null;
  canvas.onpointermove=e=>{if(!pointer)return;const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;pointer={x:e.clientX,y:e.clientY};if(mode==="rotate"){theta-=dx*.008;phi=Math.max(.02,Math.min(Math.PI-.02,phi-dy*.008))}else{const scale=distance/Math.max(canvas.clientHeight,1)*1.4;const right=new THREE.Vector3().setFromMatrixColumn(camera.matrix,0),up=new THREE.Vector3().setFromMatrixColumn(camera.matrix,1);target.addScaledVector(right,-dx*scale).addScaledVector(up,dy*scale)}updateCamera()};
  canvas.onwheel=e=>{e.preventDefault();distance=Math.max(radius*.03,Math.min(radius*100,distance*Math.exp(e.deltaY*.001)));updateCamera()};
  $("#viewer-fit").onclick=()=>{target.set(0,0,0);fit();syncAngles();requestDraw()};
  const resize=()=>{const w=canvas.clientWidth,h=Math.max(canvas.clientHeight,1);renderer.setSize(w,h,false);camera.aspect=Math.max(w,1)/h;camera.updateProjectionMatrix();requestDraw()};
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(canvas);
  const state={renderer,scene,resizeObserver,frame:0,modelId:m.id,quality};S.viewer=state;
  pendingRenderer=pendingScene=pendingObject=null;
  function requestDraw(){if(S.viewer!==state||state.frame)return;state.frame=requestAnimationFrame(()=>{state.frame=0;if(S.viewer===state)renderer.render(scene,camera)})}
  $("#viewer-edges").onchange=e=>{
   if(e.target.checked&&!automaticEdges&&!edgesBuilt&&!confirm("Крупная сетка: построение контуров может занять время. Продолжить?")){e.target.checked=false;return}
   showEdges(e.target.checked);requestDraw();
  };
  $("#viewer-fit").disabled=false;noteEl.textContent="ЛКМ — вращение · ПКМ/средняя кнопка — перемещение · Колесо — масштаб · Вписать — показать модель целиком. "+(isStep?"STEP: "+(quality==="fine"?"детальный":"быстрый")+" режим.":"STL/OBJ: проверяйте единицы измерения по КД.")+(!automaticEdges?" Для крупной модели контур отключён при загрузке; включается вручную.":"");
  requestDraw();
 }catch(error){
  if(pendingScene||pendingObject){
   if(pendingObject&&!pendingObject.parent)pendingScene?.add(pendingObject);
   pendingScene?.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(x=>x.dispose());else o.material?.dispose()});
  }
  pendingRenderer?.dispose();
  if(signal.aborted)return;
  noteEl.textContent=error.message;note(error.message);
 }finally{if(S.previewController===controller)S.previewController=null}
}
async function selectProject(id){
 const result=await req("/api/projects/"+encodeURIComponent(id)+"/select",{method:"POST"});
 S.token=result.token;
 saveSetting("sessionStorage","qr_token",S.token);
}

async function openProject(id){
 await selectProject(id);
 stopPreview();S.stepCache=null;S.stepWorker?.terminate();S.stepWorker=null;S.collapsed=new Set();
 history.replaceState(null,"","/");
 if(readSetting("sessionStorage","qr_token")===S.token){ location.reload(); return; }
 $("#search").value="";
 $("#filter").value="";
 $("#category-filter").value="";
 await home();
}

$("#project-select").onchange=async event=>{
 const picker=event.currentTarget;
 picker.disabled=true;
 try { await openProject(picker.value); }
 catch(error){ picker.value=S.project; note(error.message); }
 finally { picker.disabled=false; }
};

async function refreshMembers(){
 $("#rename-project").elements.name.value=$("#project-select").selectedOptions[0]?.textContent||"";
 const users=await req("/api/project/users");
 $("#edit-access").classList.add("hidden");
 for(const selector of ["#create-user","#add-member"])accessOptions($(selector));
 $("#member-rows").replaceChildren(...users.map(user=>{
  const row=document.createElement("tr");
  for(const value of [user.display_name,user.email,user.role==="admin"?"Администратор":"Пользователь"])row.insertCell().textContent=value;
  row.insertCell().textContent=user.role==="admin"?"Полный доступ":(user.permissions?.map(key=>S.permissionLabels[key]).join("; ")||"Только просмотр и скачивание");
  const cell=row.insertCell();
  if(user.id===S.userId){cell.textContent="Текущий администратор";return row}
  const button=document.createElement("button");button.type="button";button.textContent="Настроить";
  button.onclick=()=>{
   const form=$("#edit-access");S.accessUserId=user.id;$("#access-person").textContent=user.display_name+" ("+user.email+")";
   accessOptions(form,user.role==="admin"?[]:user.permissions||[],user.role);
   form.classList.remove("hidden");form.scrollIntoView({block:"nearest"})
  };
  cell.append(button);return row;
 }));
}
$("#access-cancel").onclick=()=>$("#edit-access").classList.add("hidden");
$("#edit-access").onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button.primary");button.disabled=true;
 try{
  const data=accessData(form,{role:form.elements.role.value});
  if(data.role==="admin"&&!confirm("Предоставить пользователю полный административный доступ к проекту?"))return;
  await req("/api/project/users/"+encodeURIComponent(S.accessUserId)+"/access",{method:"PATCH",body:JSON.stringify(data)});
  await refreshMembers();note("Разрешения сохранены")
 }catch(x){note(x.message)}finally{button.disabled=false}
};

$("#rename-project").onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;try{const result=await req("/api/project",{method:"PATCH",body:JSON.stringify(Object.fromEntries(new FormData(form)))});$("#project-select").selectedOptions[0].textContent=result.name;note("Название проекта сохранено")}catch(x){note(x.message)}};
for(const [selector,path] of [["#create-user","/api/project/users"],["#add-member","/api/project/members"],["#create-project","/api/projects"]]){
 $(selector).onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget, button=form.querySelector("button");
  if(selector==="#create-user" && !passwordsMatch(form))return;
  const data=Object.fromEntries(new FormData(form));
  delete data.password_confirmation;
  if(selector!=="#create-project"){accessData(form,data);if(data.role==="admin"&&!confirm("Предоставить полный административный доступ к проекту?"))return}
  button.disabled=true;
  try {
   const result=await req(path,{method:"POST",body:JSON.stringify(data)});
   form.reset();
   if(selector==="#create-project") await openProject(result.id);
   else { await refreshMembers(); note("Пользователь добавлен в проект"); }
  } catch(error){ note(error.message); }
  finally { button.disabled=false; }
 };
}
async function loadPairing(){
 const block=$("#pair-addresses");block.replaceChildren();
 if(navigator.userAgent.includes("QRMobile/")){$("#mobile-pairing").hidden=true;return}
 try{
  const data=await req("/api/mobile/pairing");
  const title=document.createElement("p");title.textContent="ID базы: "+data.catalogue_id;block.append(title);
  if(!data.addresses.length){const p=document.createElement("p");p.textContent="ПК не подключён к локальной сети.";block.append(p)}
  for(const a of data.addresses){
   const row=document.createElement("div");row.className="pair-address";
   const label=document.createElement("code");label.textContent=a.origin;row.append(label);
   const response=await fetch(url("/api/mobile/pairing/"+encodeURIComponent(a.ip)+"/qr"),{headers:{Authorization:"Bearer "+S.token}});
   if(!response.ok)throw Error("Не удалось создать код подключения");
   const image=document.createElement("img");image.alt="QR подключения "+a.origin;
   const src=URL.createObjectURL(await response.blob());image.onload=image.onerror=()=>URL.revokeObjectURL(src);image.src=src;row.append(image);block.append(row);
  }
 }catch(error){block.textContent=error.message}
}
$("#pair-refresh").onclick=loadPairing;
let presenceBusy=false;
async function updatePresence(){
 if(presenceBusy||!S.token||!document.body.classList.contains("signed-in"))return;
 presenceBusy=true;
 try{
  if(navigator.userAgent.includes("QRMobile/")&&!document.hidden){
   let device=readSetting("localStorage","qr_mobile_device");
   if(!device){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const hex=Array.from(b,n=>n.toString(16).padStart(2,"0")).join("");device=hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20);saveSetting("localStorage","qr_mobile_device",device)}
   await req("/api/mobile/heartbeat",{method:"POST",body:JSON.stringify({device})});
  }
  const p=await req("/api/mobile/presence");$("#mobile-presence").textContent="Телефоны в проекте: "+p.connected_devices;
 }catch(e){$("#mobile-presence").textContent="Связь не подтверждена"}finally{presenceBusy=false}
}
setInterval(updatePresence,15000);
start();
})();

const $=id=>document.getElementById(id), view=$('view')
const paths={
train:'M5 15V5Q5 2 12 2T19 5V15Q19 18 16 18H8Q5 18 5 15ZM5 10H19M9 18L6 22M15 18L18 22M9 14H9.1M15 14H15.1',
shop:'M4 17V5H20V17M2 17H22L20 20H4Z',
lock:'M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17',
cloud:'M7 19A5 5 0 0 1 6 9A7 7 0 0 1 19 10A4.6 4.6 0 0 1 18 19Z',
history:'M3 10A9 9 0 1 1 5 18M3 4V10H9M12 7V12L16 14',
prompt:'M3 4H21V17H10L5 21V17H3ZM7 9H17M7 13H14',
code:'M7 6L1 12L7 18M17 6L23 12L17 18M14 3L10 21',
arrow:'M4 12H20M14 6L20 12L14 18',
ok:'M21 12A9 9 0 1 1 12 3A9 9 0 0 1 21 12M8 12L11 15L16 9'}
const icon=(n,size=19)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="${paths[n]}"/></svg>`
function art(c){
return `<svg viewBox="0 0 145 96" aria-hidden="true" fill="none" stroke="${c?'#426fdf':'#139c89'}" stroke-width="1.6" stroke-linejoin="round"><g opacity=".42" stroke-dasharray="3 4"><path d="M3 48H32L56 69H135M23 76H42L96 24H139M12 30H46L97 80H143"/></g><circle cx="17" cy="48" r="3" fill="white"/><circle cx="130" cy="24" r="3" fill="white"/><path d="M31 69L78 46L125 69L78 91Z" fill="${c?'#dce7ff':'#c9efe6'}" stroke="none"/>${c?`<path fill="#bcd1ff" d="M41 63L80 46L117 63V69L80 86L41 69Z"/><path fill="white" d="M41 63L80 46L117 63L80 80Z"/><path fill="#a7c3ff" d="M60 57C38 57 39 28 56 27C63 1 98 7 99 31C119 31 119 57 103 57Z"/><path fill="white" d="M55 61C33 61 34 32 51 31C58 5 93 11 94 35C114 35 114 61 98 61Z"/><path stroke-width="3" d="M73 33V53M65 41L73 33L81 41"/>`:`<path fill="#81d9c8" d="M48 15L103 27V68L48 56Z"/><path fill="white" d="M44 18L100 30V70L44 58Z"/><path fill="#c8f3eb" d="M49 24L95 34V63L49 54Z"/><path fill="white" d="M44 58L100 70L83 82L27 69Z"/><path fill="#87ddc9" d="M27 69L83 82L100 70V74L83 86L27 73Z"/><path fill="#119c89" d="M86 36L102 31L118 36V49Q118 62 102 69Q86 62 86 49Z"/><path d="M95 48L100 53L110 42" stroke="white" stroke-width="3"/>`}</svg>`}
const fmt=n=>'NT$ '+n.toLocaleString('en-US')
const btn=(id,label,cls='')=>`<button id="${id}" class="${cls}">${label}</button>`
const row=(a,b)=>`<div class="row"><span>${a}</span><strong>${b}</strong></div>`
const head=(title,txt)=>`<h1>${title}</h1><p class="sub">${txt}</p>`
const modal=(title,html)=>{$('title').textContent=title;$('detail').innerHTML=html;document.querySelector('dialog').showModal()}
$('close').onclick=()=>document.querySelector('dialog').close()
let x,data,key,payload,busy=false,version=0,queue=Promise.resolve()
const train=()=>x.mode==='train'
function defaults(mode){x={mode,budget:mode==='train'?1500:40000,hour:'09:00',window:true,share:true};edit()}
async function post(path,obj){
const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Demo':'local'},body:JSON.stringify(obj)})
if(!res.ok)throw Error(res.status===409?'操作已過期或被更新，請重新預覽。':'操作未成功，請檢查本機服務與資料。')
return res.json()}
function error(e){modal('操作暫停',`<p>請確認本機程式仍在執行。若已送出訂單，請先查單。</p><p>${e.message}</p>`)}
for(const id of ['train','shop','history'])$(id).insertAdjacentHTML('afterbegin',icon(id))
for(const m of ['train','shop'])$(m).onclick=()=>{if(!busy)defaults(m)}
$('history').onclick=async()=>{try{const l=await post('action',{op:'log'});modal('本次操作紀錄',l.map(r=>row(r.at,r.event)+(r.fields.length?'<small>欄位　'+r.fields.join(', ')+'</small>':'')).join('')||'尚未傳送或取消任何操作。')}catch(e){error(e)}}
const jsonBtn=()=>btn('json',icon('code')+'查看模擬外送 JSON','link')
function wireJson(){$('json').onclick=()=>modal('模擬雲端可見的完整資料','<small>query 為查詢條件，offers 為全部公開候選。資料不會離開本機。</small><pre id="raw"></pre>')||($('raw').textContent=JSON.stringify(payload,null,2))}
function edit(){
for(const id of ['train','shop'])$(id).classList.toggle('on',id===x.mode)
view.innerHTML=head('資料傳送預覽','步驟 1 / 2　確認哪些資料可以交給模擬雲端。')+`
<div class="box"><div class="prompt">${icon('prompt',23)}<span id="sentence"></span></div>
<div class="inputs"><label>預算上限<input id="budget" type="number" min="1" max="999999" value="${x.budget}"> 元</label>
${train()?`<label>出發時間<select id="hour">${['08:45','09:00','09:15'].map(t=>'<option '+(x.hour===t?'selected':'')+'>'+t+'</option>').join('')}</select></label><label>座位偏好<select id="seat"><option>靠窗</option><option ${!x.window?'selected':''}>走道</option></select></label>`:'<span class="muted">配送到家　·　自動選最高回饋卡</span>'}
<label><input type="checkbox" id="share" ${x.share?'checked':''}>分享${train()?'出發時間':'使用用途'}</label></div></div>
<div id="pair" class="pair"></div><div class="actions">${jsonBtn()}${btn('cancel','取消查詢')}${btn('approve','核准並模擬搜尋 '+icon('arrow'),'primary')}</div>`
for(const el of view.querySelectorAll('input,select'))el.oninput=refresh
$('cancel').onclick=()=>action('cancel')
$('approve').onclick=()=>action('approve')
wireJson();refresh()
}
function panel(cloud,rows,note){return `<div class="panel ${cloud?'cloud':''}"><div class="banner"><h2>${icon(cloud?'cloud':'lock',24)}${cloud?'傳送至模擬雲端':'保留在地端'}</h2><p>${cloud?'需核准 · 僅供搜尋與比較':'私人資料 · 僅本機可見'}</p>${art(cloud)}</div><div class="rows">${rows}</div><div class="note">${note}</div></div>`}
async function refresh(){
let n=++version
for(let id of ['approve','json','cancel'])$(id).disabled=true
if(!$('budget').validity.valid||!$('budget').value){$('pair').innerHTML='<div class="notice">預算請輸入 1 到 999,999 的整數。</div>';return}
x.budget=+$('budget').value;x.share=$('share').checked
if(train()){x.hour=$('hour').value;x.window=$('seat').selectedIndex===0}
const seat=x.window?'靠窗':'走道',money=fmt(x.budget)
$('sentence').textContent=train()?`幫我訂 1 月 15 日 ${x.hour} 台北到左營的高鐵，預算 ${money}，希望${seat}，用慣用卡付款。`:`幫我找一台適合寫程式的筆電，預算 ${money}，送到我家，用回饋最高的卡。`
const local=row('原始提示詞','完整保留於本機')+row(train()?'乘客姓名':'收件人','測試旅客甲')+row('預算上限',money)+(train()?row('座位偏好',seat)+row('慣用信用卡','卡 A •••• 1001'):row('配送地址','模擬市測試路 0 號')+row('信用卡規則','卡 A、B 擇優回饋'))+(!x.share?row(train()?'出發時間':'使用用途',train()?x.hour:'寫程式'):'')
const remote=(train()?row('任務','查詢高鐵班次')+row('起訖站','台北 → 左營')+row('搭乘日期','2027-01-15'):row('任務','搜尋商品')+row('商品類別','筆記型電腦')+row('公開規格','處理器、記憶體、容量'))+row(train()?'出發時間':'使用用途',x.share?(train()?x.hour:'寫程式'):'不傳送')+row('公開目錄',train()?'3 筆班次與票價':'3 筆商品與價格')
$('pair').innerHTML=panel(false,local,'私人條件只用於地端篩選與排序。')+panel(true,remote,x.share?'可關閉上方分享開關，減少揭露資訊。':'已移除選填條件，仍會在地端套用。')
decorate()
try{const settings={...x};queue=queue.catch(()=>{}).then(()=>post('preview',settings));let r=await queue;if(n!==version)return;key=r.key;payload=r.payload
for(let id of ['approve','json','cancel'])$(id).disabled=false
}catch(e){error(e)}}
function review(r){
data=r;key=r.key;payload=r.payload
const best=r.rows.find(v=>v.allowed)
view.innerHTML=head('比較搜尋結果','步驟 2 / 2　地端已依預算和偏好重新排序。')+
(r.changed?'<div class="notice">'+r.changed+' 費用調高 NT$ 100，原確認已失效。請重新選擇。</div>':'')+
`<div class="box wide">模擬雲端排序　<strong>${r.ids.join('　→　')}</strong><p class="muted">地端${best?'推薦 '+best.id+'　·　'+(train()?'優先接近出發時間，再看座位與票價':'先排除超支商品，再比較回饋後成本'):'沒有符合預算的選項，請調整預算。'}</p></div><div class="listing">`+r.rows.map(v=>
`<div class="box offer ${v===best?'chosen':v.allowed?'':'dim'}"><div><b>${train()?v.depart+' → '+v.arrive:v.name}　${v.id}</b><span class="tag">${v===best?'地端首選':''}</span><p>${train()?'台北 → 左營　·　'+(v.window?'可選靠窗':'僅剩走道')+'　·　座位 '+v.seat:v.merchant+'　'+v.cores+' 核 / '+v.ramGB+' GB / '+v.ssdGB+' GB　★ '+v.rating+'<br>卡 A 回饋 '+fmt(v.a)+'　卡 B 回饋 '+fmt(v.b)}</p></div><div class="price"><b>${fmt(v.totalTWD)}</b><p>${train()?'單程 1 張':'預估淨成本 '+fmt(v.net)}</p></div>${v.allowed?btn(v.id,'查看訂單',v===best?'primary':''):'<strong>超出預算</strong>'}</div>`).join('')+'</div><div class="actions">'+jsonBtn()+btn('revise','修改條件')+btn('cancel','取消交易')+'</div>'
for(let v of r.rows)if(v.allowed)$(v.id).onclick=()=>confirmOrder(v)
$('revise').onclick=edit;$('cancel').onclick=()=>action('cancel');wireJson()
if(live&&run){
 $('json').textContent='查看兩個 GPT 請求與回覆'
 $('json').onclick=showTraces
 const summary=view.querySelector('.wide')
 summary.firstChild.textContent='GPT 雲端排序　'
 for(const c of run.reports.research.result.candidates){
 const line=document.createElement('p');line.textContent=c.id+'　'+c.reason;summary.append(line)}
}
}
function confirmOrder(v){
view.innerHTML=head('確認模擬訂單','最後確認　只有模擬商家會收到履約所需的假資料。')+
'<div class="box">'+row('模擬商家',v.merchant||'RAIL-DEMO')+row('品項',train()?'2027-01-15 台北 → 左營 '+v.depart+' '+v.id+'／標準車廂 '+v.seat+' × 1':v.name+' '+v.id+' × 1')+row(train()?'乘客':'收件資料','測試旅客甲'+(train()?'':'／模擬市測試路 0 號'))+row('付款別名','卡 '+v.card)+(train()?'':row('標價 − 折扣 + 運費',v.priceTWD+' − '+v.discountTWD+' + '+(v.totalTWD-v.priceTWD+v.discountTWD))+row('預估回饋（成交後）',fmt(v.reward)))+row('確認有效至',new Date(data.expires*1000).toLocaleTimeString())+row('模擬應付',fmt(v.totalTWD))+
'<div class="inputs"><label>測試情境<select id="fault"><option value="normal">正常成交</option><option value="price">費用上漲</option><option value="timeout">回覆逾時</option></select></label></div></div><div class="actions">'+btn('back','返回比較')+btn('cancel','取消交易')+btn('buy','確認模擬成交','primary')+'</div>'
$('back').onclick=()=>review(data);$('cancel').onclick=()=>action('cancel')
$('buy').onclick=()=>action('buy',v.id,$('fault').value)
}
function finish(title,txt){view.innerHTML='<div class="center box">'+icon('ok',52)+'<h2>'+title+'</h2>'+txt+btn('again','重新體驗','primary')+'</div>';$('again').onclick=edit}
function showReceipt(r){
localStorage.removeItem('pending')
for(const m of ['shop','train'])$(m).disabled=false
finish('模擬訂單已成立',r.item+'　·　'+r.order+'<p class="receipt">'+fmt(r.total)+'</p><small>實際扣款 NT$ 0　·　訂單資料未回傳給模型</small>')
}
function pending(){
for(const m of ['shop','train'])$(m).disabled=true
finish('模擬訂單結果待查','回覆逾時或流程中斷。請查詢原訂單，系統不會再次送單。')
$('again').textContent='查詢原訂單'
$('again').onclick=async()=>{
try{const r=await post('lookup',JSON.parse(localStorage.getItem('pending')))
if(r.pending)modal('尚無模擬收據','請稍後再查。若要放棄這筆模擬查詢，請按下方按鈕。'+btn('forget','清除待查紀錄'))
else return showReceipt(r)
$('forget').onclick=()=>{localStorage.removeItem('pending');location.reload()}
}catch(e){error(e)}}
}
async function action(op,offer='',fault='normal'){
if(busy)return;busy=true
for(const el of view.querySelectorAll('input,select,button'))el.disabled=true
try{
if(op==='buy')localStorage.setItem('pending',JSON.stringify({key,offer}))
const r=await post('action',{op,key,offer,fault})
if(op==='cancel')finish('已取消',view.querySelector('#approve')?'沒有資料送到模擬雲端。':'沒有建立訂單。')
else if(r.rows){if(op==='buy')localStorage.removeItem('pending');review(r)}
else if(r.pending)pending()
else showReceipt(r)
}catch(e){if(op==='buy'&&localStorage.getItem('pending'))pending();else edit();error(e)}finally{busy=false;window.scrollTo(0,0)}}

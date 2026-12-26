const $=id=>document.getElementById(id)
const drawer=$('drawer'),feed=$('feed'),field=$('message')
let mode={local_mock:true,cloud_mock:true,consent:false}, secret='',pending=null,busy=false,config
function el(tag,text,cls=''){
 const item=document.createElement(tag);item.className=cls;item.textContent=text;return item
}
async function api(route,body,key=''){
 const headers={'Content-Type':'application/json','X-Demo':'local'}
 if(key)headers['X-Local-Key']=key
 const res=await fetch('/agent/'+route,{method:'POST',headers,body:JSON.stringify(body)})
 if(!res.ok)throw Error(res.status===409?'對話已更新或授權已失效。請開始新對話。':res.status===422?'雙 GPT 實測僅接受內建合成訊息。':'請確認本機服務、端點及授權。')
 return res.json()
}
function modal(title,settings=false){
 $('heading').textContent=title;$('config').hidden=!settings;$('content').replaceChildren();drawer.showModal()
}
$('close').onclick=()=>drawer.close()
drawer.onclose=()=>{$('token').value='';$('content').replaceChildren()}
function trace(data){
 modal('本輪協作紀錄')
 const box=$('content')
 box.append(el('p','僅在本機檢視。請求不顯示驗證標頭，模擬回覆不代表實際模型表現。'))
 const calls=data.trace.filter(e=>e.request)
 if(calls.some(e=>e.dual))box.append(el('p','本輪累計 · 解析端 '+calls.filter(e=>e.role==='local').length+' 次，決策端 '+calls.filter(e=>e.role==='cloud').length+' 次，共 '+calls.reduce((n,e)=>n+(e.usage?.total_tokens||0),0)+' tokens（依 API 回報）'))
 for(const [i,e] of data.trace.entries()){
   const d=el('details','')
   const title={local:e.dual?'低階 GPT · 模擬地端':'地端解析',cloud:'雲端決策',tool:'工具結果',policy:'地端政策'}[e.role]
   const name=e.reply?.tool_calls?.map(c=>c.function.name).join('、')
   d.append(el('summary',(i+1)+'　'+title+(e.mock?' · 模擬':'')+(name?' → '+name:'')+(e.ms!==undefined?' · '+e.ms+' ms':'')))
   if(e.url)d.append(el('code','POST '+e.url))
   if(e.dual)d.append(el('pre',JSON.stringify({model:e.actual_model,request_id:e.request_id,completion_id:e.completion_id,usage:e.usage},null,2)))
   if(e.request){
    d.append(el('p','送出本文'),el('pre',JSON.stringify(e.request,null,2)),el('p','模型回覆 · HTTP '+(e.status||'無回覆')),el('pre',JSON.stringify(e.reply||{},null,2)))
   }else d.append(el('pre',JSON.stringify(e,null,2)))
   box.append(d)
 }
}
$('profile').onclick=()=>{
 modal('這台電腦上的假資料')
 $('content').append(el('p','示範日期固定在 2027 年 1 月 13 日，票源為本週六台北到左營的三班假資料。'),
 el('pre','王小明 · 慣用卡 •••• 1234\n母親住在左營 · 常從台北出發\n偏好 09:00、靠窗 · 預算上限 NT$1,500\n無障礙動線需求：有（每次先詢問）'),
 el('p','可以分享車站、常用時間與座位。預算只在本機比較，姓名與付款方式用代號還原。模型無權取得密碼。'),
 el('p','模擬模式使用固定劇本。真實模型模式請只輸入合成資料，過濾不保證完全匿名。'))
}
function refresh(){
 const dual=$('dual').checked
 $('other').hidden=dual;$('pair').hidden=!dual
 $('pair').textContent=config.dual.local+' 解析與判斷 → '+config.dual.cloud+' 推理與自主選擇工具'
 $('external').hidden=!dual&&$('cloud').value==='mock'
 $('keywrap').hidden=dual?config.official_key:config.configured||!config.cloud.startsWith('https://api.openai.com/')
 $('warn').textContent=dual?'兩端都在雲端，低階 GPT 會收到合成原句與高階 GPT 的私人需求。每輪可能多次計費。只開放內建測試訊息，沒有真實訂票或付款。':'每輪可能多次計費。雲端取得過濾後的訊息、上下文和已授權的工具結果。請只用假資料。'
 $('terms').textContent=dual?'同意傳送合成資料並使用兩個付費 GPT 模型':'同意本次對話自動傳送過濾後的資料'
 $('save').textContent=dual?'啟用雙 GPT 實測':'套用並開始新對話'
 $('save').disabled=!$('external').hidden&&(!$('consent').checked||(!$('keywrap').hidden&&!/^sk-[!-~]+$/.test($('token').value.trim())))
}
$('settings').onclick=()=>{
 modal('模型設定',true)
 $('localUrl').textContent=config.local+' · '+config.models.local
 $('cloudUrl').textContent=config.cloud+' · '+config.models.cloud
 $('local').value=mode.local_mock?'mock':'api';$('cloud').value=mode.cloud_mock?'mock':'api'
 $('dual').checked=!!mode.dual;$('consent').checked=false;refresh()
}
$('cloud').onchange=$('dual').onchange=()=>{$('consent').checked=false;refresh()}
$('token').oninput=$('consent').onchange=refresh
$('save').onclick=async()=>{
 const dual=$('dual').checked,local_mock=!dual&&$('local').value==='mock',cloud_mock=!dual&&$('cloud').value==='mock'
 if(!cloud_mock&&!$('consent').checked){$('consent').focus();return}
 const value=$('token').value.trim()
 if(!cloud_mock&&!$('keywrap').hidden&&!/^sk-[!-~]+$/.test(value)){$('token').focus();return}
 drawer.close()
 if(!await reset())return
 mode={local_mock,cloud_mock,consent:!cloud_mock,dual}
 secret=cloud_mock||$('keywrap').hidden?'':value
 field.readOnly=dual;$('cases').hidden=!dual
 field.placeholder=dual?'從上方選擇假資料案例，再按送出':'傳送訊息給雙域…'
 $('cases').selectedIndex=0
 if(dual){
   $('mode').textContent='雙 GPT 實測'
   $('footer').textContent=config.dual.local+' × '+config.dual.cloud+' · 兩端都會上雲，按送出才開始計費'
   $('privacy').textContent='兩端皆為雲端 · 限合成資料'
   document.querySelector('#welcome p').textContent='兩個 GPT 自行協作。選一則合成訊息，回覆後點開紀錄查看工具呼叫。'
   $('access').lastChild.textContent=config.cases[1]
   return
 }
 document.querySelector('#welcome p').textContent='雲端規劃任務，地端保管私人背景。遇到新的資料需求，我會先問你。'
 $('mode').textContent=local_mock&&cloud_mock?'雙端模擬':(local_mock?'模擬':'地端')+' + '+(cloud_mock?'模擬':'雲端')
 $('footer').textContent=cloud_mock?'雲端使用本機模擬 · 僅使用假資料，不會實際扣款。':'實際雲端 API 已啟用 · 僅用假資料，可能產生費用。'
}
function lock(state){
 busy=state
 for(const id of ['settings','reset','rail','mail','access','profile'])$(id).disabled=state
 $('settings').disabled=state||!!pending
 field.disabled=state||!!pending;$('send').disabled=field.disabled||!field.value.trim()
 $('cases').disabled=state||!!pending
 $('privacy').textContent=state?'正在協作…':pending?'等待本機確認':mode.dual?'兩端皆為雲端 · 限合成資料':'◈　地端隱私保護開啟'
}
async function reset(){
 if(busy)return false
 lock(true)
 try{
 await api('turn',{op:'clear'})
 for(const node of [...feed.children])if(node.id!=='welcome')node.remove()
 pending=null;$('prompt').hidden=true;$('prompt').replaceChildren();$('welcome').hidden=false
 field.value='';$('notice').textContent=''
 return true
 }catch(e){$('notice').textContent=e.message;return false}
 finally{lock(false)}
}
$('reset').onclick=async()=>{if(await reset())location.reload()}
function showPending(){
 const box=$('prompt');box.replaceChildren();box.hidden=!pending
 if(!pending)return
 box.append(el('b',pending.title),el('div',pending.detail))
 for(const yes of [false,true]){
   const b=el('button',yes?(pending.kind==='booking'?'確認模擬成交':'只允許這一次'):'拒絕',yes?'primary':'')
   b.id=yes?'allow':'deny'
   b.onclick=()=>turn(yes?'allow':'deny');box.append(b)
 }
}
function scrollEnd(){window.scrollTo(0,document.body.scrollHeight)}
async function turn(op='chat'){
 if(busy)return
 const text=op==='chat'?field.value.trim():''
 if(op==='chat'&&(!text||pending))return
 $('welcome').hidden=true;$('notice').textContent=''
 feed.append(el('div',text||(op==='allow'?'確認':'拒絕'),'msg user'))
 field.value='';$('cases').selectedIndex=0;lock(true);$('prompt').hidden=true
 const wait=el('div','正在處理…','msg note');feed.append(wait);scrollEnd()
 try{
  const data=await api('turn',{...mode,op,text,key:pending?.key||''},secret)
  pending=data.pending||null
  if(data.reply)feed.append(el('div',data.reply,'msg answer'))
  if(data.error)$('notice').textContent=data.error
  const protectedFields=[...new Set(data.protected||[])]
  const label=mode.dual?'雙 GPT 協作紀錄':protectedFields.length?'已保護 '+protectedFields.length+' 類資訊':'本輪協作'
  const link=el('button','◈　'+label+' · '+data.trace.length+' 筆紀錄　›','trace')
  link.onclick=()=>trace(data);feed.append(link)
  if(!pending&&data.reply?.includes('訂這班')){
   const b=el('button','好，幫我訂這班。','link')
   b.onclick=()=>{if(busy||pending)return;field.value=b.textContent;turn()};feed.append(b)
  }
 }catch(e){$('notice').textContent=e.message}
 finally{wait.remove();showPending();lock(false);scrollEnd();if(!pending)field.focus()}
}
$('composer').onsubmit=e=>{e.preventDefault();turn()}
field.oninput=()=>lock(false)
field.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();turn()}}
for(const id of ['rail','access','mail'])$(id).onclick=()=>{
 field.value=$(id).lastChild.textContent;lock(false);field.focus()
}
$('cases').onchange=()=>{field.value=$('cases').value;lock(false)}
lock(true)
api('config',{}).then(async c=>{
 config=c;await api('turn',{op:'clear'});lock(false)
 $('cases').add(new Option('選擇合成訊息或後續問題…',''))
 for(const text of c.cases)$('cases').add(new Option(text,text))
 if(location.hash==='#dual'){
  $('settings').click();$('dual').checked=true;refresh()
 }
}).catch(()=>{$('notice').textContent='無法連線本機服務，請重新整理。'})

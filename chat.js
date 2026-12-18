const $=id=>document.getElementById(id)
const examples={
 trip:'我叫林雨晴，電話 0912-345-678，請幫我查 1 月 15 日台北到左營的高鐵，預算 1,500 元。',
 mail:'請幫我寫信給陳小明，我的信箱是 demo@example.com，收件地址是台北市信義區測試路 123 號。',
 payment:'帳號是測試員，密碼為 demoSecret，信用卡 4111 1111 1111 1111，請幫我整理付款問題。'}
let current=null,working=false,manual=0,sent=false
const dlg=document.querySelector('dialog')
function turn(who,text,cls=''){
 const box=document.createElement('div'),title=document.createElement('b'),body=document.createElement('div')
 box.className='turn '+cls;body.className='bubble'
 title.textContent=who;body.textContent=text
 box.append(title,body);$('thread').append(box);$('thread').scrollTop=$('thread').scrollHeight
 return body
}
function welcome(){
 turn('地端助理','把你想交給雲端的訊息傳給我。我會先在這台電腦上找出需要隱藏的資訊，再讓你檢查草稿。\n\n可以從下面的訂票範例開始，或換成自己的測試訊息。')
}
function count(){$('count').textContent=$('message').value.length+' / 500';$('scan').disabled=working||!$('message').value.trim()}
function example(id){$('message').value=examples[id];count()}
for(const id in examples)$(id).onclick=()=>{example(id);$('message').focus()}
$('message').oninput=count
$('message').onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!$('scan').disabled)$('composer').requestSubmit()}}
function busy(flag){
 working=flag
 document.querySelectorAll('button,#message,#hide').forEach(el=>el.disabled=flag)
 $('scan').textContent=flag?'處理中…':'在地端分析　↑'
 $('next').disabled=flag||sent;$('mask').disabled=flag||sent
 if(flag)$('feedback').textContent=''
 count()
}
async function call(path,body,key=''){
 const headers={'Content-Type':'application/json','X-Demo':'local'}
 if(key)headers['X-Local-Key']=key
 const r=await fetch('/chat/'+path,{method:'POST',headers,body:JSON.stringify(body)})
 if(!r.ok)throw Error(r.status===409?'草稿已失效，請重新分析。':r.status===503?'地端辨識未完成，請確認 Ollama 或縮短訊息。沒有送往雲端。':'操作未完成，請檢查本機服務及輸入。')
 return r.json()
}
function decision(op,selection=''){return {key:current.key,sha256:current.sha256,op,selection}}
function empty(){
 current=null;manual=0;sent=false
 $('empty').hidden=false;$('ready').hidden=true
 for(const id of ['raw','local','chips','summary'])$(id).replaceChildren()
 $('draft').value='';$('token').value='';$('confirmText').textContent=''
 $('model').textContent='GPT · 僅預覽';$('next').textContent='檢查並傳送給 GPT　→'
 document.querySelectorAll('details').forEach(el=>el.open=false)
}
function display(){
 const body=JSON.parse(current.raw)
 $('empty').hidden=true;$('ready').hidden=false
 $('draft').value=body.input;$('model').textContent=body.model+' · 未傳送'
 $('raw').textContent=current.raw
 $('local').textContent=current.local+'\n\n辨識回覆\n'+JSON.stringify(current.entities,null,2)
 const parts=current.parts.filter(p=>p.tag)
 $('summary').textContent='自動遮蔽 '+parts.length+' 處'+(manual?' · 手動補遮 '+manual+' 次':'')
 $('chips').replaceChildren()
 for(const p of parts){
  const chip=document.createElement('span');chip.className='chip'
  chip.textContent=p.tag+' · '+p.source;$('chips').append(chip)
 }
 if(manual){const chip=document.createElement('span');chip.className='chip';chip.textContent='〔手動隱藏〕 · 你';$('chips').append(chip)}
 $('notice').textContent='自動辨識可能漏掉個資。請逐字確認，必要時補遮。'
}
$('composer').onsubmit=async e=>{
 e.preventDefault()
 if(working||!$('message').value.trim())return
 const message=$('message').value.trim()
 empty();busy(true);$('status').textContent='●　本機分析中'
 const original=turn('你 · 僅本機',message,'mine')
 const response=turn('地端助理','正在呼叫本機 Ollama，第一次載入可能需要約 30 秒…')
 try{
  current=await call('scan',{message,hide:$('hide').checked})
  original.replaceChildren()
  for(const p of current.parts){
   if(!p.tag){original.append(p.text);continue}
   const mark=document.createElement('mark')
   mark.textContent=p.text
   if(p.source==='規則'&&current.entities.some(e=>e.value===p.text&&e.kind===p.label))p.source='規則 + Qwen3'
   mark.title=p.tag+' · '+p.source
   original.append(mark)
  }
  const parts=current.parts.filter(p=>p.tag)
  const kinds=[...new Set(parts.map(p=>p.label))].join('、')
  response.textContent=(parts.length?'我已遮蔽 '+parts.length+' 處資訊，包括'+kinds+'。':'我沒有辨識出敏感片段，請仍然逐字檢查。')+'\n請檢查雲端草稿。需要再隱藏的字詞，可以直接選取並補遮。\n本機分析 '+(current.ms/1000).toFixed(1)+' 秒。'
  $('message').value='';display()
  if(window.innerWidth<=800)$('ready').scrollIntoView({block:'start',behavior:'smooth'})
 }catch(e){response.textContent=e.message}
 finally{$('status').textContent='●　此則尚未上雲';busy(false);$('thread').scrollTop=$('thread').scrollHeight}
}
$('mask').onclick=async()=>{
 const d=$('draft'),sel=d.value.slice(d.selectionStart,d.selectionEnd)
 if(!sel.trim()){$('notice').textContent='請先在藍色草稿框中選取要隱藏的文字。';d.focus();return}
 busy(true)
 try{Object.assign(current,await call('decision',decision('mask',sel)));manual++;display()}
 catch(e){$('notice').textContent=e.message}finally{busy(false)}
}
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText($('draft').value);$('copy').textContent='已複製';setTimeout(()=>$('copy').textContent='複製草稿',1400)}
 catch{$('draft').select();$('notice').textContent='請按 Ctrl+C 複製已選取的文字。'}
}
$('clear').onclick=async()=>{
 busy(true);empty();$('message').value='';$('thread').replaceChildren();welcome()
 $('status').textContent='●　對話已清除'
 try{await call('decision',{op:'clear',key:''})}catch{$('feedback').textContent='畫面已清空，本機服務未確認清除。'}
 finally{busy(false)}
}
$('next').onclick=()=>{
 $('confirmText').textContent=current.raw
 $('token').hidden=current.configured
 $('keylabel').textContent=current.configured?'使用本機環境金鑰。':'OpenAI API 金鑰（僅本次使用）'
 $('send').disabled=!current.configured;dlg.showModal()
}
$('token').oninput=()=>{$('send').disabled=!/^sk-[!-~]+$/.test($('token').value.trim())}
$('close').onclick=()=>dlg.close()
dlg.onclose=()=>{$('token').value='';$('confirmText').textContent=''}
$('send').onclick=async()=>{
 if(working||sent)return
 const key=$('token').value.trim()
 dlg.close();busy(true);sent=true;$('status').textContent='●　等待 GPT 回覆'
 try{
  const r=await call('decision',decision('send'),key)
  if(r.error||r.sha256!==current.sha256)throw Error(r.error||'請求摘要不符')
  turn('GPT · '+r.model,r.result,'assistant')
  $('model').textContent=r.model+' · 已回覆';$('status').textContent='●　GPT 已回覆'
  $('notice').textContent='本次僅傳送這份草稿。請求 ID '+(r.requestId||'—')+'，共 '+(r.tokens||'—')+' tokens。'
 }catch(e){$('status').textContent='未取得回覆';$('notice').textContent=e.message+' 未自動重試。';$('model').textContent='未取得回覆'}
 finally{$('next').textContent='本次確認已結束';busy(false)}
}
welcome();example('trip')

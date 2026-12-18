// Browser-only preview. Keys are never persisted or added to either model prompt.
const badge=document.querySelector('.badge'),foot=document.querySelector('footer')
const offlineFoot=foot.textContent
const switcher=document.createElement('button')
switcher.id='toggleGPT'
badge.before(switcher)
let live=location.hash==='#gpt'&&!localStorage.getItem('pending'),run=null
function syncMode(){
  badge.textContent=live?'●　GPT 模式':'●　離線模擬'
  switcher.textContent=live?'切換離線':'雙 GPT 模式'
  foot.textContent=live?'兩個 GPT 均透過 OpenAI API 處理合成資料　·　商家與付款保持離線模擬':offlineFoot
  document.body.classList.toggle('live',live)
  switcher.disabled=!!localStorage.getItem('pending')
}
switcher.onclick=()=>{
 if(busy||localStorage.getItem('pending'))return
 live=!live;location.hash=live?'gpt':'offline';syncMode();edit()
}
function decorate(){
 if(!live||!view.querySelector('.cloud h2'))return
 $('approve').innerHTML='預覽兩個 GPT 請求 '+icon('arrow')
 $('json').textContent='查看公開查詢與目錄'
 $('json').onclick=()=>{modal('查詢與公開目錄','<pre id="raw"></pre>');$('raw').textContent=JSON.stringify(payload,null,2)}
 $('approve').onclick=begin
 view.querySelector('.sub').textContent='先調整合成條件，再分別預覽、核准兩次付費 API 呼叫。'
 view.querySelector('.cloud h2').innerHTML=icon('cloud',24)+'兩個 GPT 的公開資料'
 view.querySelector('.cloud .banner p').textContent='解析只看合成句，分析另看公開目錄'
}
async function begin(){
 if(busy)return
 busy=true
 const sentence=$('sentence').textContent
 view.querySelectorAll('button,input,select').forEach(el=>el.disabled=true)
 try{
   const r=await post('gpt/prepare',x)
   run={...r,phase:'parse',reports:{},sentence}
   draw();window.scrollTo(0,0)
 }catch(e){edit();error(e)}finally{busy=false}
}
const names={parse:'01　模擬地端解析',research:'02　雲端分析'}
function trace(p){
 const body=JSON.parse(run.raw[p]),info=run.reports[p]
 const card=document.createElement('section')
 card.className='box trace '+p
 const state=info?(info.error?'未通過':'已收到回覆'):(run.phase===p?'待核准':'預覽 · 未傳送')
 card.innerHTML=`<div class="bar"><b>${names[p]}</b><small>${state}</small></div><h2></h2><p class="muted">${p==='parse'?'只解析固定合成句，不接觸私人表單。':'僅使用已驗證條件和全部公開候選。'}</p>
 <h4>模型指令 · instructions</h4><div class="guide"></div><h4>輸入內容 · input</h4><pre class="input"></pre>
 <details><summary>完整 HTTP 請求本文與 SHA-256</summary><small>POST https://api.openai.com/v1/responses<br>不含驗證標頭</small><pre class="request"></pre><code></code></details><div class="report"></div>`
 card.querySelector('h2').textContent=body.model
 card.querySelector('.guide').textContent=body.instructions
 card.querySelector('.input').textContent=body.input
 card.querySelector('.request').textContent=run.raw[p]
 card.querySelector('code').textContent=run.hashes[p]
 const report=card.querySelector('.report')
 if(info){
   const message=document.createElement('p')
   message.className=info.error?'notice':'good'
   message.textContent=info.error||'地端校驗通過 · 請求摘要一致'
   report.append(message)
   const meta=document.createElement('small')
   meta.textContent=[info.http&&'HTTP '+info.http,info.model,info.ms+' ms',info.tokens&&('輸入 '+info.inputTokens+' / 輸出 '+info.outputTokens+' tokens'),info.requestId].filter(Boolean).join(' · ')
   report.append(meta)
   if(info.result){
     const output=document.createElement('pre')
     output.textContent=JSON.stringify(info.result,null,2)
     report.append(output)
   }
 }
 return card
}
function draw(){
 view.innerHTML=head('雙 GPT 請求檢視','兩個模型都在雲端。請逐次核准，兩次請求各自計費。')+
 '<div class="box private"><b>僅留在本機的原句</b><p id="original"></p><small>不傳送姓名、地址、預算、座位偏好、卡片與回饋規則。</small></div><div class="pair" id="traces"></div><section id="control"></section>'
 $('original').textContent=run.sentence
 $('traces').append(trace('parse'),trace('research'))
 const phase=run.phase
 $('control').innerHTML='<div class="actions">'+btn('revise','返回修改','link')+btn('stop','停止流程')+
 (phase==='done'?btn('results','查看地端排序與訂單','primary'):phase==='failed'?btn('redo','重建預覽','primary'):btn('sendGPT',phase==='parse'?'核准並呼叫解析 GPT':'核准並呼叫分析 GPT','primary'))+'</div>'
 $('revise').onclick=edit
 $('stop').onclick=async()=>{
   if(run.key)await post('action',{op:'cancel',key:run.key}).catch(()=>{})
   run=null;finish('已停止流程','不會再呼叫模型，已送出的資料無法撤回。')
 }
 if(phase==='done'){$('results').onclick=()=>{review(run.review);window.scrollTo(0,0)};return}
 if(phase==='failed'){$('redo').onclick=edit;return}
 $('control').insertAdjacentHTML('afterbegin','<div class="box creds"><b>OpenAI API 金鑰</b><label id="credentials"></label><small>核准有效 2 分鐘。store: false 不等於零留存。僅使用信任的本機瀏覽器，請勿將金鑰貼到聊天中。</small></div>')
 if(run.configured)$('credentials').textContent='後端環境變數已設定，尚未驗證模型存取權。'
 else{
   $('credentials').innerHTML='<input id="secret" type="password" autocomplete="off" placeholder="sk-…" aria-label="OpenAI API 金鑰"><small>僅供本次呼叫，使用後清空。可改用後端 OPENAI_API_KEY。</small>'
   $('sendGPT').disabled=true
   $('secret').oninput=()=>{$('sendGPT').disabled=!/^sk-[!-~]+$/.test($('secret').value.trim())}
 }
 $('sendGPT').onclick=sendGPT
}
async function sendGPT(){
 if(busy)return
 const p=run.phase,headers={'X-Demo':'local','Content-Type':'application/json'}
 if($('secret')){headers['X-Local-Key']=$('secret').value.trim();$('secret').value=''}
 busy=true
 view.querySelectorAll('button,input').forEach(el=>el.disabled=true)
 $('sendGPT').textContent='等待 API 回覆…'
 try{
   const res=await fetch('/gpt/send',{method:'POST',headers,body:JSON.stringify({phase:p,key:run.key,sha256:run.hashes[p]})})
   if(!res.ok)throw Error(res.status===409?'預覽已失效，請重新核准。':'本機無法完成請求，請確認金鑰設定。')
   const r=await res.json()
   if(r.info.sha256!==run.hashes[p])throw Error('請求摘要不符，流程停止。')
   run.reports[p]=r.info;run.key=r.key||r.review?.key;run.review=r.review
   run.phase=r.info.error?'failed':p==='parse'?'research':'done'
 }catch(e){run.phase='failed';run.reports[p]={error:e.message,ms:'—'}}
 finally{busy=false;draw();document.querySelector('.'+p+' .report').scrollIntoView({block:'center'})}
}
function showTraces(){
 modal('本次 GPT 呼叫','<div id="receiptTrace"></div>')
 $('receiptTrace').append(trace('parse'),trace('research'))
}
syncMode()
window.addEventListener('hashchange',()=>{
 if(!busy&&!localStorage.getItem('pending')&&live!==(location.hash==='#gpt')){
   live=location.hash==='#gpt';syncMode();edit()
 }
})
if(localStorage.getItem('pending')){x={mode:'train',budget:1500,hour:'09:00',window:true,share:true};pending()}else defaults('train')


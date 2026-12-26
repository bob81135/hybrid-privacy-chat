// Live mode accepts only the four server-owned scenarios.
const mode=$('#mode'), confirmRun=$('#confirmRun'), inspect=$('#inspect')
const offline=$('form').onsubmit
const fixtures=[initial,...['省錢優先','只看東京','避開去過的城市'].map(s=>initial+' '+s)]
const modes={
  chat:['GPT-6 Luna','GPT-6.3 Astra','透過本機 Codex 的 ChatGPT 登入，使用帳戶額度。可檢視交給 CLI 的提示與輸出格式，無法看到 Codex 額外加入的系統內容。'],
  api:['GPT-5.4 mini','GPT-5.4','直接呼叫 OpenAI Chat Completions，依 API 用量計費。顯示送出的 JSON 本文，不含授權標頭。']
}
const actions={brief:'整理需求',ask_group:'詢問同行人數',ask_meal:'詢問飲食',ask_start:'詢問作息',check:'請求本機篩選',compare:'同意比對',compare_and_exclude:'同意比對與排除',deny:'拒絕提供',share:'核准摘要',finish:'完成規劃'}
function configure(){
  const pair=modes[mode.value]
  $('#localBox').hidden=!pair
  $('#localCalls').replaceChildren()
  $('#explain').textContent=pair?pair[1]+' · 點開每次輸入與回覆':'離線模擬 · 點開每次傳輸內容'
  $('footer').textContent=pair?'兩端皆使用雲端 GPT · 僅支援四組合成訊息':'兩端均由瀏覽器規則模擬，沒有呼叫外部 API。'
  $('#status').textContent=pair?pair[0]+' → '+pair[1]:'支援日本五日遊 · 示範資料'
  if(pair)add($('#localCalls'),'small',pair[0]+' · 模擬地端')
  input.readOnly=!!pair
  input.value=initial
  packets.replaceChildren()
  add(packets,'div','送出後，這裡會顯示每次傳輸的內容與回覆。','empty')
  $('#count').textContent=$('#badge').textContent=0
  historyBox.replaceChildren()
  $('.intro').hidden=false
  $('.intro p').textContent=pair?'選擇下方旅行條件，送出後觀察兩個 GPT 如何選擇摘要、追問與規劃。你可以逐筆查看兩端的輸入與輸出。':'先整理家庭需求，再由模擬雲端規劃行程。'
}
mode.onchange=configure
configure()
$('#dismiss').onclick=()=>inspect.close()
$('#cancelRun').onclick=()=>confirmRun.close()
confirmRun.onclose=()=>{$('#apiKey').value=''}
function view(parent,event){
  const b=add(parent,'button','輸入與回覆 ↗','inspect')
  b.onclick=()=>{
    $('#detailTitle').textContent=event.model+' · '+event.ms+' ms'
    $('#scope').textContent=modes[event.mode][2]
    $('#detail').textContent=JSON.stringify(event,null,2)
    inspect.showModal()
    inspect.scrollTop=0
  }
}
$('form').onsubmit=e=>{
  e.preventDefault()
  if(mode.value==='offline'){
    mode.disabled=true
    offline(e)
    if(!worker)mode.disabled=false
    return
  }
  if(mode.disabled||!fixtures.includes(input.value))return
  $('#terms').textContent=modes[mode.value][2]
  $('#keyLabel').hidden=mode.value!=='api'
  const allowed=['與太太、5 歲女兒同行','太太吃素','不喜歡早起'].filter((_,i)=>$('#'+Object.keys(fields)[i]).checked)
  $('#preview').textContent=[input.value,...allowed,'授權本機比對預算，只回傳合格編號。若選擇避開舊地，另由本機排除。'].join('\n')
  confirmRun.showModal()
}
$('#go').onclick=async()=>{
  const payload={mode:mode.value,case:fixtures.indexOf(input.value),budget:Number($('#budget').value.replace(',','')),consent:true}
  for(const k of Object.keys(fields))payload[k]=$('#'+k).checked
  const headers={'content-type':'application/json','x-demo':'local'}
  if(mode.value==='api')headers['x-openai-key']=$('#apiKey').value.trim()
  confirmRun.close()
  $('#apiKey').value=''
  busy(true)
  $('#pause').hidden=true
  $('.intro').hidden=true
  packets.replaceChildren()
  $('#localCalls').replaceChildren()
  $('#count').textContent=$('#badge').textContent=0
  count=0
  add(historyBox,'div',input.value,'user')
  const track=add(historyBox,'div','','track')
  const heading=add(track,'h3','第 '+(++round)+' 輪 · 等待模型')
  let n=0,finished=false
  function render(event){
    const local=event.role==='local'
    if(event.kind==='waiting'){
      $('#status').textContent=event.model+' 回應中…'
      heading.textContent='第 '+round+' 輪 · 第 '+(n+1)+' 次呼叫'
    }else if(event.kind==='call'){
      const card=add(local?$('#localCalls'):packets,'div','','packet')
      const action=event.output?.action
      add(card,'h3','#'+(++n)+'　'+event.model)
      add(card,'small',event.failed?'未成功 · '+(event.status||event.error||'格式錯誤'):actions[action]+' · '+(event.ms/1000).toFixed(1)+' 秒')
      const ctx=event.request?.messages?.[1]?.content||event.request?.stdin?.split('\n').at(-1)
      if(ctx){
        const c=JSON.parse(ctx)
        add(card,'div',local?[c.synthetic_input,...Object.values(c.permitted)].join(' · '):[c.goal,...Object.values(c.preferences),c.eligible?'合格 '+(c.eligible.join('、')||'無'):''].filter(Boolean).join(' · '))
      }
      view(card,event)
      const line=add(track,'div','',local?'local':'cloud')
      add(line,'b',(local?'地端角色':'雲端')+' #'+n)
      add(line,'span',event.failed?'呼叫失敗':event.output.note)
      view(line,event)
      if(!local&&!event.failed)$('#count').textContent=$('#badge').textContent=++count
    }else if(event.kind==='policy'){
      const r=event.result
      add(track,'small','本機裁定　'+(r.denied?'拒絕提供':r.eligible?'合格方案 '+(r.eligible.join('、')||'無'):Object.values(r).join('、')))
    }else if(event.kind==='done'){
      const a=add(historyBox,'div','','answer')
      if(event.trip){
        const [city,price]=event.trip
        add(a,'h2','小明，推薦你去'+city+'玩五天！')
        add(a,'p',event.note)
        event.days.forEach((day,i)=>add(a,'div','Day '+(i+1)+'　'+day.replace(/^(?:第[一二三四五1-5]天|Day\s*[1-5])\s*[：:、.\-]?\s*/i,'')))
        add(a,'h3','預估總費用　'+money(price))
        add(a,'div','地端補充　剩餘 '+money(payload.budget-price)+' · A 卡回饋 '+money(Math.round(price*.03))+'（假設全額適用 3%）','note')
      }else add(a,'p','這輪沒有符合條件的方案。'+event.note)
      heading.textContent='第 '+round+' 輪 · '+n+' 次模型呼叫'
      $('#status').textContent='已完成 · 可逐筆查看輸入與回覆'
      finished=true
    }else if(event.kind==='error')throw Error(event.message)
    feed.scrollTop=feed.scrollHeight
  }
  try{
    const r=await fetch('/travel/run',{method:'POST',headers,body:JSON.stringify(payload)})
    if(!r.ok)throw Error(r.status===400?'缺少 OpenAI API 金鑰':'本機服務未接受請求')
    const reader=r.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer=''
    while(true){
      const {value,done}=await reader.read()
      if(done)break
      buffer+=value
      const lines=buffer.split('\n')
      buffer=lines.pop()
      for(const line of lines)if(line)render(JSON.parse(line))
    }
    if(!finished)throw Error('連線中斷')
  }catch(err){
    heading.textContent='第 '+round+' 輪 · 已停止'
    add(track,'div',err.message,'note')
    $('#status').textContent='未完成 · 請檢查呼叫紀錄'
    feed.scrollTop=feed.scrollHeight
  }finally{busy(false)}
}

const $=s=>document.querySelector(s)
const feed=$('#feed'), historyBox=$('#history'), packets=$('#packets'), input=$('textarea')
const initial=input.value, money=n=>'NT$'+n.toLocaleString('en-US')
const fields={group:'兩位成人、一位兒童',meal:'需要素食選項',start:'避免清晨行程'}
const labels={task:'需求',group:'人數',meal:'飲食',start:'作息',strategy:'排序',city:'城市',conditions:'額外條件',eligible:'預算合格編號',exclude:'排除編號'}
let worker, timer, paused=false, pending, count=0, round=0
function add(parent,tag,text='',cls=''){
  const el=document.createElement(tag)
  el.className=cls
  el.textContent=text
  parent.append(el)
  return el
}
function json(parent,data){
  const detail=add(parent,'details')
  add(detail,'summary','查看 JSON')
  add(detail,'pre',JSON.stringify(data,null,2))
}
function showPrivate(){
  $('#private').replaceChildren()
  for(const label of ['姓名','住址','家人身分','女兒年齡','信用卡','精確預算','旅遊紀錄','訊息原文']){
    add($('#private'),'span',label)
  }
}
showPrivate()
const tabs=[...document.querySelectorAll('nav button')]
tabs.forEach((button,i)=>button.onclick=()=>{
  tabs.forEach((b,j)=>{
    b.classList.toggle('active',i===j)
    $('main').children[j].classList.toggle('active',i===j)
  })
})
$('#reset').onclick=()=>location.reload()
for(const b of document.querySelectorAll('#choices button')){
  b.onclick=()=>{input.value=b.textContent==='綜合推薦'?initial:initial+' '+b.textContent;input.focus()}
}
function later(fn){
  pending=fn
  if(!paused) timer=setTimeout(()=>{pending=null;fn()},1300)
}
$('#pause').onclick=()=>{
  paused=!paused
  $('#pause').textContent=paused?'繼續':'暫停'
  if(paused) clearTimeout(timer)
  else if(pending) later(pending)
}
function busy(value){
  $('#mode').disabled=value
  $('#send').hidden=value
  $('#pause').hidden=!value
  for(const item of document.querySelectorAll('aside input,select,#choices button,textarea')) item.disabled=value
  if(!value){
    worker?.terminate()
    worker=null
    paused=false
    $('#pause').textContent='暫停'
  }
}
input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit()}
}
$('form').onsubmit=e=>{
  e.preventDefault()
  const text=input.value.trim()
  if(!text||worker)return
  if(!/日本|東京|福岡|大阪|北海道|省錢|便宜|去過|家人|旅遊|旅行/.test(text)){
    $('#status').textContent='請選上方範例或輸入日本旅行需求'
    return
  }
  const budget=Number($('#budget').value.replace(',',''))
  const request={task:'下個月日本五日遊', strategy:/省錢|便宜/.test(text)?'省錢優先':/去過/.test(text)?'避開去過的城市':'綜合推薦'}
  const city=text.match(/東京|大阪|北海道|福岡/)?.[0]
  if(city)request.city=city
  for(const [key,value] of Object.entries(fields)) if($('#'+key).checked)request[key]=value
  worker=new Worker('/planner.js')
  busy(true)
  input.value=text
  $('.intro').hidden=true
  count=0
  $('#count').textContent=$('#badge').textContent=0
  packets.replaceChildren()
  add(historyBox,'div',text,'user')
  const track=add(historyBox,'div','','track')
  const heading=add(track,'h3','第 '+(++round)+' 輪 · 協作中')
  function step(role,title,data){
    const line=add(track,'div','',role==='地端'?'local':'cloud')
    add(line,'b',role)
    add(line,'span',title)
    if(data) json(line,data)
    feed.scrollTop=feed.scrollHeight
  }
  function send(data,title){
    step('地端',title,data)
    const card=add(packets,'div','','packet')
    add(card,'h3',String(++count).padStart(2,'0')+'　'+title)
    $('#count').textContent=$('#badge').textContent=count
    for(const [key,v] of Object.entries(data)){
      const row=add(card,'div')
      add(row,'small',labels[key])
      add(row,'strong',typeof v==='string'?v:Array.isArray(v)?v.join('、')||'無':'未提供')
    }
    json(card,data)
    $('.remote').scrollTop=packets.offsetTop+packets.offsetHeight-$('.remote').clientHeight+12
    worker.postMessage(data)
  }
  function finish(message){
    busy(false)
    heading.textContent='第 '+round+' 輪 · '+count+' 筆傳給模擬雲端'
    $('#status').textContent=message
    feed.scrollTop=feed.scrollHeight
  }
  worker.onerror=()=>finish('模擬中斷，請重新送出')
  worker.onmessage=({data})=>later(()=>{
    if(data.tool==='ask_preferences'){
      step('雲端','還能提供'+data.fields.map(k=>labels[k]).join('、')+'偏好嗎？',data)
      later(()=>send({conditions:{}},'依設定略過未授權偏好'))
    }else if(data.tool==='exclude_visited'){
      step('雲端','哪些城市需要排除？',data)
      later(()=>send({exclude:data.options.filter(t=>t.city==='大阪').map(t=>t.id)},'比對旅遊紀錄'))
    }else if(data.tool==='evaluate_budget'){
      step('雲端','請在地端比對預算，只回傳合格編號。',data)
      for(const t of data.options)add(track,'small',t.id+'　'+t.city+'　'+money(t.price)+(t.price<=budget?'　✓ 符合':'　超出預算'))
      feed.scrollTop=feed.scrollHeight
      later(()=>send({eligible:data.options.filter(t=>t.price<=budget).map(t=>t.id)},'只提供預算篩選結果'))
    }else{
      const trip=data.result
      step('雲端',trip?'推薦'+trip.city+'，回傳五日行程。':'沒有符合預算的方案。',data)
      later(()=>{
        step('地端',trip?'補上姓名、預算餘額與信用卡回饋。':'保留原預算，未自動調高。')
        const answer=add(historyBox,'div','','answer')
        if(trip){
          add(answer,'h2','小明，推薦你去'+trip.city+'玩五天！')
          add(answer,'p',data.notes)
          trip.days.split('、').forEach((d,i)=>add(answer,'div','Day '+(i+1)+'　'+d))
          add(answer,'h3','預估總費用　'+money(trip.price))
          add(answer,'div','地端補充　剩餘 '+money(budget-trip.price)+' · A 卡回饋 '+money(Math.round(trip.price*.03))+'（假設全額適用 3%）','note')
        }else add(answer,'p','這次沒有符合預算的行程。可以試試其他城市，或在地端調整旅行預算。')
        finish('本輪完成 · 可更換條件再送出')
      })
    }
  })
  $('#status').textContent='協作中 · 點選 JSON 可檢查內容'
  step('地端','從訊息擷取旅行條件，套用分享設定。')
  later(()=>send(request,'傳送行程需求與授權摘要'))
}

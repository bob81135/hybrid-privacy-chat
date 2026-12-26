// Offline cloud worker. The only input is the sequence of messages shown in the inspector.
const trips = [
  ['東京',92000,'淺草散步、上野動物園、台場海濱、新宿御苑、東京車站'],
  ['大阪',76000,'大阪城、海遊館、天王寺公園、萬博紀念公園、梅田'],
  ['福岡',68000,'博多運河城、海之中道海濱公園、太宰府、大濠公園、天神商圈'],
  ['北海道',79000,'札幌市區、小樽運河、圓山動物園、白色戀人公園、千歲']
].map(([city,price,days],i)=>({id:'ABCD'[i],city,price,days}))
let request, constraints, candidates
onmessage = ({data}) => {
  if(data.task){
    request=data
    candidates=trips.filter(t=>!request.city || request.city===t.city)
    if(request.group) candidates.sort((a,b)=>Number(b.city==='福岡')-Number(a.city==='福岡'))
    if(request.strategy==='省錢優先') candidates.sort((a,b)=>a.price-b.price)
    if(request.strategy==='避開去過的城市'){
      return postMessage({tool:'exclude_visited', options:candidates.map(t=>({id:t.id,city:t.city}))})
    }
  }
  if(data.exclude) candidates=candidates.filter(t=>!data.exclude.includes(t.id))
  if(!constraints && (!request.meal || !request.start)){
    if(!data.conditions) return postMessage({tool:'ask_preferences', fields:['meal','start'].filter(k=>!request[k])})
    constraints=data.conditions
  }
  if(!data.eligible) return postMessage({tool:'evaluate_budget',currency:'TWD',options:candidates.map(({id,city,price})=>({id,city,price}))})
  const pick=candidates.find(t=>data.eligible.includes(t.id))
  const rules={...request,...constraints}
  postMessage({result:pick||null,notes:[
    request.group?'每天安排一個親子景點，午後留休息時間。':'每天安排一個主要景點。',
    rules.start?'建議上午十點再出發。':'',
    rules.meal?'午餐先找有素食選項的餐廳，預訂前確認高湯成分。':''
  ].join('')})
}

// Run with node --test test_travel.cjs. No network or browser required.
const fs = require('node:fs')
const vm = require('node:vm')
const test = require('node:test')
const assert = require('node:assert/strict')
const source = name => fs.readFileSync(__dirname+'/'+name+'.js','utf8')
function demo(){
  const inbox=[], outbox=[], elements={}, tasks=new Set()
  const element=()=>({checked:true,children:[],append(el){this.children.push(el)},replaceChildren(){this.children=[]}})
  const get=s=>elements[s]??=element()
  class Worker {
    constructor(){
      this.ctx=vm.createContext({postMessage:data=>{
        outbox.push(structuredClone(data))
        this.onmessage({data:structuredClone(data)})
      }})
      vm.runInContext(source('planner'),this.ctx)
    }
    postMessage(data){
      inbox.push(structuredClone(data))
      this.ctx.onmessage({data:structuredClone(data)})
    }
    terminate(){}
  }
  const ctx={Worker,document:{querySelector:get,querySelectorAll:()=>[],createElement:element},
    setTimeout(fn){tasks.add(fn);return fn},clearTimeout:fn=>tasks.delete(fn)}
  vm.runInNewContext(source('travel'),ctx)
  return {inbox,outbox,get,start(text,budget){
    get('textarea').value=text
    get('#budget').value=budget
    get('form').onsubmit({preventDefault(){}})
  },run(){for(const task of tasks){ tasks.delete(task);task() }}}
}
test('private details stay out of both cloud messages and pause stops delivery',()=>{
  const d=demo()
  d.start('陳小明 日本 80000 板橋 女兒5歲','80,000')
  d.get('#pause').onclick()
  d.run()
  assert.equal(d.inbox.length,0)
  d.get('#pause').onclick()
  d.run()
  assert.equal(d.inbox.length,2)
  assert.deepEqual(d.inbox[1],{eligible:['C','B','D']})
  assert.doesNotMatch(JSON.stringify(d.inbox),/陳|80000|板橋|女兒/)
  assert.equal(d.outbox.at(-1).result.city,'福岡')
})
test('withheld preferences, repeat destinations and no affordable trip',()=>{
  const d=demo()
  d.get('#meal').checked=false
  d.start('日本 避開去過的城市','60,000')
  d.run()
  assert.deepEqual(d.outbox.slice(0,-1).map(x=>x.tool),['exclude_visited','ask_preferences','evaluate_budget'])
  assert.deepEqual(d.inbox.slice(1),[{exclude:['B']},{conditions:{}},{eligible:[]}])
  assert.doesNotMatch(JSON.stringify(d.inbox),/大阪|素食|meal|60000/)
  assert.equal(d.outbox.at(-1).result,null)
})
test('city selection changes the candidates',()=>{
  const d=demo()
  d.start('只看東京','100,000')
  d.run()
  assert.deepEqual(d.inbox[1],{eligible:['A']})
  assert.equal(d.outbox.at(-1).result.city,'東京')
})

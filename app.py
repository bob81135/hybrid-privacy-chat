from pathlib import Path
import sys, secrets, sqlite3, time, json, threading, webbrowser
from typing import Literal
ROOT = Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'lib'))
import uvicorn
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, ConfigDict, Field

URL='http://127.0.0.1:8765'
app=FastAPI(openapi_url=None, docs_url=None,redoc_url=None)
dbpath=ROOT/'mock.sqlite3'
with sqlite3.connect(dbpath) as db:
    db.execute('CREATE TABLE IF NOT EXISTS orders(key TEXT PRIMARY KEY, owner TEXT, receipt TEXT)')
sessions={}
uid=lambda:secrets.token_hex(16)

@app.middleware('http')
async def local(req:Request,call_next):
    if req.headers.get('host')!='127.0.0.1:8765' or (req.method=='POST' and
        (req.headers.get('origin')!=URL or req.headers.get('x-demo')!='local')):
        return Response(status_code=403)
    sid=req.cookies.get('demo')
    now=time.time()
    for k in list(sessions):
        if sessions[k]['until']<now: del sessions[k]
    if sid not in sessions:
        sid=uid()
        sessions[sid]={'log':[]}
    req.state.s=sessions[sid]
    req.state.s['until']=now+900
    req.state.owner=sid
    res=await call_next(req)
    res.set_cookie('demo',sid,httponly=True,samesite='strict')
    res.headers.update({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff'})
    return res

@app.get('/')
def home(): return FileResponse(ROOT/'index.html')
@app.get('/{file}')
def asset(file:Literal['app.js','style.css']): return FileResponse(ROOT/file)

class Strict(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
class Settings(Strict):
    mode:Literal['train','shop']
    budget:int=Field(ge=1,le=999999)
    hour:Literal['08:45','09:00','09:15']
    window:bool
    share:bool
class Action(Strict):
    op:Literal['approve','cancel','buy','log']
    key:str=''
    offer:str=''
    fault:Literal['normal','price','timeout']='normal'

class Lookup(Strict):
    key:str=Field(pattern='^[a-f0-9]{32}$')
    offer:str=Field(pattern='^(MOCK-10[123]|NB-[ABC])$')

@app.post('/lookup')
async def lookup(x:Lookup):
    # The unguessable per-draft handle permits only recovery of a simulated receipt.
    with sqlite3.connect(dbpath) as db:
        record=db.execute('SELECT receipt FROM orders WHERE key=?',(x.key+'|'+x.offer,)).fetchone()
    return json.loads(record[0]) if record else {'pending':True}

trains=[dict(id='MOCK-'+str(101+i),depart=t,arrive=a,totalTWD=p,window=w)
        for i,(t,a,p,w) in enumerate([('08:45','10:20',1490,True),('09:00','10:40',1350,True),('09:15','10:55',1530,False)])]
products=[dict(id='NB-'+c,merchant='SHOP-'+c,name=n,cores=cpu,ramGB=ram,ssdGB=disk,rating=r,priceTWD=p,discountTWD=d,shippingTWD=f)
          for c,n,cpu,ram,disk,r,p,d,f in [('A','雲杉 Pro 16',12,32,1024,4.8,42900,2000,0),
          ('B','森野 Dev 14',8,32,1024,4.7,38800,1000,0),('C','輕舟 Air 14',8,16,512,4.5,37600,500,300)]]

class MockLocalLLM:
    @staticmethod
    def prepare(x):
        if x.mode=='train':
            q={'task':'search_train','from':'台北','to':'左營','date':'2027-01-15'}
            if x.share: q['departureTime']=x.hour
            return dict(query=q,offers=trains)
        q={'task':'search_product','category':'laptop'}
        if x.share: q['useCase']='programming'
        return dict(query=q,offers=products)

def research(payload):
    # The mock receives only the JSON displayed in the preview.
    data=json.loads(payload)
    rows=data['offers']
    def mins(t): return int(t[:2])*60+int(t[3:])
    if 'departureTime' in data['query']:
        rows.sort(key=lambda v:abs(mins(v['depart'])-mins(data['query']['departureTime'])))
    return [v['id'] for v in rows]

def rank(x,ids,delta):
    rows=[]
    for v in (trains if x.mode=='train' else products):
        row=dict(v,cloud=ids.index(v['id'])+1)
        if x.mode=='train':
            row.update(card='A •••• 1001',reward=0,seat='05A' if x.window and v['window'] else '05C')
            distance=abs(['08:45','09:00','09:15'].index(x.hour)-trains.index(v))
            score=(distance,x.window and not v['window'])
        else:
            price=v['priceTWD']-v['discountTWD']
            a=min(price*2//100,800)
            b=min(price*(5 if v['id']=='NB-B' else 1)//100,1500)
            row.update(totalTWD=price+v['shippingTWD'],card='A •••• 1001' if a>=b else 'B •••• 2002',reward=max(a,b),a=a,b=b)
            score=()
        row['totalTWD']+=delta.get(v['id'],0)
        row['net']=row['totalTWD']-row['reward']
        row['allowed']=row['totalTWD']<=x.budget
        row['score']=(not row['allowed'],*score,row['net'],row['cloud'])
        rows.append(row)
    return sorted(rows,key=lambda r:r['score'])

def log(s,event,fields=()):
    s['log']=[dict(at=time.strftime('%H:%M:%S'),event=event,fields=list(fields))]+s['log'][:29]

@app.post('/preview')
async def preview(x:Settings,req:Request):
    s=req.state.s
    data=MockLocalLLM.prepare(x)
    s.update(key=uid(),stage='preview',expires=time.time()+120,x=x,data=json.dumps(data,ensure_ascii=False),delta={})
    return dict(key=s['key'],payload=data)

def review(s):
    s.update(stage='review',key=uid(),expires=time.time()+300)
    s['rows']=rank(s['x'],s['ids'],s['delta'])
    return dict(key=s['key'],rows=s['rows'],expires=s['expires'],ids=s['ids'],payload=json.loads(s['data']))

@app.post('/action')
async def act(x:Action,req:Request):
    s=req.state.s
    if x.op=='log': return s['log']
    transaction=x.key+'|'+x.offer
    if x.op=='buy':
        with sqlite3.connect(dbpath) as db:
            found=db.execute('SELECT receipt FROM orders WHERE key=? AND owner=?',(transaction,req.state.owner)).fetchone()
            if found: return json.loads(found[0])
    if not x.key or s.get('key')!=x.key or s['expires']<=time.time():
        raise HTTPException(409,'操作已過期或已被更新，請重新預覽。')
    if x.op=='cancel':
        log(s,'已取消查詢，未傳送' if s['stage']=='preview' else '已取消交易，未建單')
        s['key']=None
        return {}
    if x.op=='approve' and s['stage']=='preview':
        s['ids']=research(s['data'])
        log(s,'已送至本機模擬雲端',list(json.loads(s['data'])['query'])+['offers'])
        return review(s)
    if x.op!='buy' or s['stage']!='review': raise HTTPException(403)
    row=next((v for v in s['rows'] if v['id']==x.offer and v['allowed']),None)
    if not row: raise HTTPException(403)
    if x.fault=='price':
        s['delta'][x.offer]=s['delta'].get(x.offer,0)+100
        log(s,'報價變更，已撤銷原確認')
        return dict(**review(s),changed=x.offer)
    receipt=dict(order='MOCK-'+('BOOK' if s['x'].mode=='train' else 'ORDER')+'-'+uid()[:7].upper(),
                 item=x.offer,total=row['totalTWD'],realCharge=False)
    with sqlite3.connect(dbpath) as db:
        db.execute('INSERT INTO orders VALUES(?,?,?)',(transaction,req.state.owner,json.dumps(receipt)))
    s['key']=None
    log(s,'模擬訂單成立')
    if x.fault=='timeout':
        log(s,'模擬回覆逾時，等待查單')
        return {'pending':True}
    return receipt

if __name__=='__main__':
    if '--open' in sys.argv: threading.Timer(1,lambda:webbrowser.open(URL)).start()
    uvicorn.run(app,host='127.0.0.1',port=8765,access_log=False)


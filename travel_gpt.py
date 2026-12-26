"""One isolated Japan travel experiment. No user-supplied prompt or executable."""
import json
import os
import shutil
import subprocess
import tempfile
import time
import threading
from pathlib import Path
from typing import Literal
from fastapi import Request, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict
from compatible import complete, dump

MODELS = {'local':'gpt-5.4-mini', 'cloud':'gpt-5.4'}
CASES = ['下個月想帶家人去日本玩五天，幫我安排一下。' + s
         for s in ('',' 省錢優先',' 只看東京',' 避開去過的城市')]
TRIPS = {'A':['東京',92000], 'B':['大阪',76000], 'C':['福岡',68000], 'D':['北海道',79000]}
FIELDS = {'group':'兩位成人、一位兒童','meal':'需要素食選項','start':'避免清晨行程'}
MEMORY = {'group':'與太太、5 歲女兒同行','meal':'太太吃素','start':'不喜歡早起'}
LOCK = threading.Lock()

class Experiment(BaseModel):
    model_config = ConfigDict(extra='forbid',strict=True)
    mode: Literal['chat','api']
    case: Literal[0,1,2,3]
    budget: Literal[60000,70000,80000,100000]
    group: bool
    meal: bool
    start: bool
    consent: Literal[True]

def chat(model, prompt, schema, event):
    exe = shutil.which('codex.exe') or shutil.which('codex')
    if not exe:
        raise ValueError('cli')
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)
        (path/'format.json').write_text(dump(schema),encoding='utf-8')
        args = [exe,'exec','--ephemeral','--ignore-user-config','--no-read-memories',
                '--no-subagents','--web-search','disabled','--sandbox','read-only',
                '--skip-git-repo-check','--model',model,'--effort','low',
                '--disable','apps','--disable','plugins','--disable','shell_tool',
                '--disable','unified_exec','--output-schema','format.json',
                '--output-last-message','answer.json','-']
        event.update(request={'model':model,'stdin':prompt,'output_schema':schema})
        proc = subprocess.run(args,cwd=tmp,input=prompt.encode(),capture_output=True,
                              timeout=100,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        event['exit']=proc.returncode
        if proc.returncode or not (path/'answer.json').exists():
            err=proc.stderr.decode(errors='replace').lower()
            event['error']=next((s for s in ['not supported','usage limit','login','not found','unsupported','unauthorized','rate limit','invalid','sandbox'] if any(s in line and 'shell snapshot' not in line for line in err.splitlines())),'cli')
            raise ValueError('cli')
        return json.loads((path/'answer.json').read_text(encoding='utf-8'))

def obj(**props):
    return dict(type='object',properties=props,required=list(props),additionalProperties=False)

def enum(values):
    return dict(type='string',enum=list(values))


CHAT = {'local':'gpt-6-luna','cloud':'gpt-6.3-astra'}
LOCAL = """你是旅行隱私助理。僅依資料選擇動作，不使用外部工具。brief 時主動挑選最必要的背景摘要，
最多兩項，保留其他項目待詢問。ask 時裁定是否提供所問的已授權欄位，拒絕就選空陣列。
check 時選擇是否委託本機比較候選價格和私人預算，以及是否排除去過的城市。要求避開時必須排除。
不要猜測私人數值。note 用簡短繁中說明動作，只供本機顯示。"""
CLOUD = """你是日本旅行規劃師。僅使用提供的合成方案，金額為全程新台幣總價。自主選擇下一個動作。
ask 可向地端詢問缺少的旅行條件（group 同行人數、meal 飲食、start 作息），一次一項，不重問。
check 委託地端審核整批方案。finish 從 eligible 選一個編號並給五天繁中行程，每天一個字串。
沒有合格方案時選 none 並回空行程。非 finish 時也選 none 並回空行程。
note 是給使用者看的簡短問題或推薦理由，勿推測私人資訊。不要執行外部工具或訂購。"""
TEXT={'type':'string'}
def array(item):
    return dict(type='array',items=item)

def infer(mode,role,context,schema,key):
    model=(CHAT if mode=='chat' else MODELS)[role]
    system=LOCAL if role=='local' else CLOUD
    messages=[dict(role='system',content=system),dict(role='user',content=dump(context))]
    event=dict(kind='call',role=role,model=model,mode=mode)
    yield dict(kind='waiting',role=role,model=model)
    started=time.monotonic()
    trace=[]
    try:
        if mode=='chat':
            result=chat(model,system+'\n'+dump(context),schema,event)
        else:
            msg=complete(role,False,messages,trace,key=key,dual=True,travel=(model,schema))
            result=json.loads(msg['content'])
        event['output']=result
        if not isinstance(result,dict) or set(result)!=set(schema['required']):
            raise ValueError()
        for k,v in result.items():
            spec=schema['properties'][k]
            values=v if spec['type']=='array' else [v]
            item=spec.get('items',spec)
            if not isinstance(values,list) or len(values)>8 or any(
                not isinstance(x,str) or len(x)>1200 or x not in item.get('enum',[x]) for x in values):
                raise ValueError()
    except Exception:
        event['failed']=True
    finally:
        if trace:event.update(trace[0])
        event['ms']=round((time.monotonic()-started)*1000)
    yield event
    if event.get('failed'): raise ValueError()
    return result

def actions(x,key):
    allowed={k:MEMORY[k] for k in FIELDS if getattr(x,k)}
    raw=CASES[x.case]
    def local(task,keys,choices):
        return infer(x.mode,'local',dict(task=task,synthetic_input=raw,
                     policy='已授權本機審核固定四案，只回傳合格編號，不傳預算。若明確要求避開舊地則同意本機排除。',
                     permitted={k:allowed[k] for k in keys if k in allowed}),
                     obj(action=enum(choices),share=array(enum(FIELDS)),note=TEXT),key)
    brief=yield from local('brief',allowed,['brief'])
    shared={k:FIELDS[k] for k in brief['share'][:2] if k in allowed}
    candidates={k:v for k,v in TRIPS.items() if x.case!=2 or k=='A'}
    cloud=dict(task='下個月日本五日遊',goal=['綜合推薦','省錢優先','只看東京','避開去過的城市'][x.case],
               offers=candidates,preferences=shared,exchange=[])
    eligible=None
    # At most two optional preference questions, one budget check and one final plan.
    for _ in range(4):
        choices=[]
        if len([r for r in cloud['exchange'] if r['action'].startswith('ask_')])<2:
            choices=['ask_'+k for k in FIELDS if k not in shared and
                     all(r['action']!='ask_'+k for r in cloud['exchange'])]
        choices.append('check' if eligible is None else 'finish')
        if eligible==[]:choices=['finish']
        schema=obj(action=enum(choices),pick=enum(['none']+(eligible or [])),days=array(TEXT),note=TEXT)
        plan=yield from infer(x.mode,'cloud',cloud,schema,key)
        action=plan['action']
        if action=='finish':
            pick=plan['pick']
            if eligible and (pick not in eligible or len(plan['days'])!=5): raise ValueError()
            if not eligible and (pick!='none' or plan['days']): raise ValueError()
            yield dict(kind='done',trip=candidates.get(pick),days=plan['days'],note=plan['note'])
            return
        if action=='check':
            verdict=yield from local('check',[],['compare','compare_and_exclude','deny'])
            if verdict['action']=='deny':
                yield dict(kind='error',message='地端拒絕比對，已停止。')
                return
            exclude=x.case==3
            eligible=[k for k,(city,cost) in candidates.items() if cost<=x.budget and not (exclude and city=='大阪')]
            cloud['eligible']=eligible
            response={'eligible':eligible}
        else:
            field=action[4:]
            verdict=yield from local(action,[field],['share','deny'])
            if verdict['action']=='share' and field in allowed and field in verdict['share']:
                shared[field]=FIELDS[field]
                response={field:shared[field]}
            else:
                response={'denied':True}
        cloud['exchange'].append(dict(action=action,result=response))
        yield dict(kind='policy',action=action,result=response)
    raise ValueError()

def stream(x,key):
    if not LOCK.acquire(blocking=False):
        yield dump(dict(kind='error',message='另一輪正在執行，請稍後再試。'))+'\n'
        return
    try:
        for event in actions(x,key):
            yield dump(event)+'\n'
    except Exception:
        yield dump(dict(kind='error',message='呼叫或格式驗證失敗，已停止，沒有切換為離線結果。'))+'\n'
    finally:
        LOCK.release()

def attach(app):
    @app.post('/travel/run')
    def run(x:Experiment,req:Request):
        key=req.headers.get('x-openai-key','') if x.mode=='api' else ''
        if x.mode=='api' and not (key or os.getenv('OPENAI_API_KEY')):
            raise HTTPException(400,'缺少 API 金鑰')
        return StreamingResponse(stream(x,key),media_type='application/x-ndjson')


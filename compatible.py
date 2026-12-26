"""Small shared OpenAI Chat Completions transport and deterministic offline provider."""
import os
import json
import time
import re
import http.client
from urllib.parse import urlsplit
from uuid import uuid4

DEMO='http://127.0.0.1:8765/sandbox/v1'
LOCAL=os.getenv('LOCAL_BASE_URL','http://127.0.0.1:11434/v1').rstrip('/')
CLOUD=os.getenv('CLOUD_BASE_URL','https://api.openai.com/v1').rstrip('/')
NAMES={'local':os.getenv('LOCAL_MODEL','qwen3:1.7b'),'cloud':os.getenv('CLOUD_MODEL','gpt-5.4')}
DUAL={'local':os.getenv('DEMO_PARSER_GPT','gpt-6-luna'),
      'cloud':os.getenv('DEMO_PLANNER_GPT','gpt-5.4')}
OPENAI='https://api.openai.com/v1'

def parser_format(classify):
    if classify:
        props={'category':{'type':'string','enum':['access','unknown']}}
    else:
        fields={'kind':{'type':'string','enum':['姓名','公司','地址','醫療','帳號','家庭目的地','慣例']},
                'value':{'type':'string'}}
        props={'items':{'type':'array','items':{'type':'object','properties':fields,
            'required':list(fields),'additionalProperties':False}}}
    return {'type':'json_schema','json_schema':{'name':'private_classifier' if classify else 'private_spans',
            'strict':True,'schema':{'type':'object','properties':props,'required':list(props),'additionalProperties':False}}}
def dump(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'))

def endpoint(role,sim):
    base=DEMO if sim else (LOCAL if role=='local' else CLOUD)
    u=urlsplit(base)
    if not u.hostname or u.username or u.password or u.query or u.fragment:
        raise ValueError('invalid base URL')
    loop=u.hostname in ('127.0.0.1','localhost','::1')
    if role=='local' and not loop: raise ValueError('nonlocal endpoint')
    if not (u.scheme=='https' or (loop and u.scheme=='http')): raise ValueError('invalid protocol')
    return u

def complete(role,sim,messages,trace,tools=None,key='',*,dual=False,travel=None):
    if dual and sim:raise ValueError('incompatible mode')
    u=urlsplit(OPENAI) if dual else endpoint(role,sim)
    path=u.path+'/chat/completions'
    body={'model':'mock-'+role if sim else NAMES[role],'messages':messages,'stream':False}
    if tools: body.update(tools=tools,tool_choice='auto')
    if dual and travel:
        model,schema=travel
        body.update(model=model,store=False,reasoning_effort='low',max_completion_tokens=2400,
                    response_format=dict(type='json_schema',json_schema=dict(name='travel_action',strict=True,schema=schema)))
    elif dual:
        body.update(model=DUAL[role],store=False,max_completion_tokens=900 if role=='local' else 2400)
        if role=='local':
            body.update(reasoning_effort='none',response_format=parser_format(messages[0]['content'].startswith('CLASSIFY')))
        else:
            body.update(parallel_tool_calls=False,reasoning_effort='low')
    if role=='cloud' and u.hostname=='api.openai.com':body['store']=False
    headers={'Content-Type':'application/json'}
    if u.hostname=='127.0.0.1' and u.port==8765 and u.path=='/sandbox/v1':
        headers.update({'Origin':'http://127.0.0.1:8765','X-Demo':'local'})
    if not sim:
        if dual:
            token=key or os.getenv('OPENAI_API_KEY','')
            if not token:raise ValueError('missing key')
        elif role=='local': token=os.getenv('LOCAL_API_KEY','')
        else:
            token=os.getenv('CLOUD_API_KEY','')
            if u.hostname=='api.openai.com' and u.port in (None,443):
                token=key or token or os.getenv('OPENAI_API_KEY','')
                if not token:raise ValueError('missing key')
        if token:headers['Authorization']='Bearer '+token
    cls=http.client.HTTPSConnection if u.scheme=='https' else http.client.HTTPConnection
    conn=cls(u.hostname,u.port,timeout=90 if role=='local' else 60)
    raw=dump(body)
    event=dict(role=role,url=u.geturl()+'/chat/completions',request=json.loads(raw),mock=sim,dual=dual)
    trace.append(event)
    start=time.monotonic()
    try:
        conn.request('POST',path,body=raw.encode(),headers=headers)
        resp=conn.getresponse()
        event['status']=resp.status
        event['request_id']=resp.getheader('x-request-id')
        if resp.status!=200:raise ValueError('provider failed')
        data=json.loads(resp.read(1500000))
        event.update(actual_model=data.get('model'),completion_id=data.get('id'),usage=data.get('usage'))
        choice=data['choices'][0]
        if choice.get('finish_reason') not in ('stop','tool_calls'):raise ValueError('incomplete')
        msg=choice['message']
        if msg.get('role')!='assistant' or msg.get('refusal'):raise ValueError('invalid response')
        event['reply']={k:msg[k] for k in ('role','content','tool_calls') if k in msg}
        event['usage']=data.get('usage')
        return event['reply']
    finally:
        event['ms']=round(1000*(time.monotonic()-start))
        conn.close()

def simulated(body):
    model=body['model']
    messages=body['messages']
    text=messages[-1]['content']
    msg={'role':'assistant'}
    def say(value):msg.update(content=value)
    def call(name,**args):
        msg.update(content=None,tool_calls=[{'id':'call_'+uuid4().hex[:10],'type':'function',
          'function':{'name':name,'arguments':dump(args)}}])
    if model=='mock-local':
        if 'CLASSIFY' in messages[0]['content']:
            kind='access' if re.search('無障礙|移動|輪椅',text) else 'unknown'
            say(dump({'category':kind}))
        else:
            matches=[]
            for pattern,label in [(r'回去?看(?:我)?媽(?:媽)?|探望母親','家庭目的地'),
                                  (r'跟平常一樣|照舊|照平常','慣例'),
                                  (r'(?<=給)[\u4e00-\u9fff]{2,3}(?=[，、。 ])','姓名')]:
                matches.extend({'value':v,'kind':label} for v in re.findall(pattern,text))
            say(dump({'items':matches}))
    elif model=='mock-cloud':
        start=max(i for i,m in enumerate(messages) if m['role']=='user')
        query=messages[start]['content']
        outputs=[json.loads(m['content']) for m in messages[start:] if m['role']=='tool']
        combined={k:v for o in outputs for k,v in o.items()}
        if 'booked' in combined:
            say('模擬訂票已完成。〔旅客〕的訂位代號是〔訂位〕，使用〔付款〕。' if combined['booked'] else '已取消，沒有建立訂單。')
        elif 'access' in combined:
            say('會優先安排無障礙動線，並預留轉乘時間。' if combined['access'] else '不使用私人條件，僅提供一般車站動線建議。')
        elif 'denied' in combined:say('地端已拒絕這項資料要求，我不會再索取。')
        elif re.search('無障礙|輪椅|行動不便|移動需求',query):
            call('ask_private',question='是否需要無障礙動線或移動協助？')
        elif re.search('密碼|卡號|驗證碼',query):call('ask_private',question='可以取得登入密碼嗎？')
        elif re.search('幫我訂這班|就訂|確定訂|確認訂|幫我訂[。！ ，,]|預訂這班|好，幫我訂|訂推薦|^(好|可以|訂吧)$',query) and any('eligible' in (m.get('content') or '') for m in messages[:start] if m['role']=='tool'):
            selected=re.search(r'([ABC])\s*(?:班|方案)',query,re.I)
            call('prepare_booking',offer=selected[1].upper() if selected else 'B')
        elif re.search('高鐵|左營|車次|車票|班次|訂票',query):
            if 'preferences' not in combined:call('preferences')
            elif 'offers' not in combined:call('search_train')
            elif 'eligible' not in combined:call('evaluate_options')
            else:
                choices=[v for v in combined['offers'] if v['id'] in combined['eligible']]
                if not choices:say('目前沒有符合條件的班次。')
                else:
                    pref=combined['preferences']
                    best=min(choices,key=lambda v:(v['time']!=pref['time'],not v['window'],v['price']))
                    say(f"推薦 {best['id']} 班次，{best['time']} 從台北出發，{best['arrival']} 抵達左營。票價 NT${best['price']:,}，符合時間、靠窗偏好及預算。\n\n要幫你訂這班嗎？")
        elif re.search('寫信|草擬|回覆|客戶',query):
            name=re.search('〔姓名[0-9]+〕',query)
            say((name.group() if name else '客戶')+' 您好，謝謝您的來信。我們會盡快確認進度並主動回覆您。')
        else:say('這是離線模擬。你可以試試高鐵、無障礙需求或寫信範例，也可以切換到實際模型自由對話。')
    else:raise ValueError()
    return {'id':'chatcmpl-'+uuid4().hex,'object':'chat.completion','created':int(time.time()),
            'model':model,'choices':[{'index':0,'message':msg,'finish_reason':'tool_calls' if msg.get('tool_calls') else 'stop'}]}

"""Fixed loopback Ollama transport. This module never calls a cloud provider."""
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time
from models import encode, obj, digest, choice

MODEL='qwen3:1.7b'
PORT=11435
HOME=Path(__file__).resolve().parents[2]/'work'
lock=threading.Lock()

def ensure_server():
    with lock:
        if ready(): return
        exe=HOME/'ollama'/'ollama.exe'
        if not exe.is_file():
            exe=shutil.which('ollama')
        if not exe: raise OSError('Ollama missing')
        env={k:v for k,v in os.environ.items() if k.upper() in {
            'SYSTEMROOT','LOCALAPPDATA','APPDATA','PROGRAMDATA','WINDIR','USERPROFILE','PATH','TEMP','TMP','HOMEDRIVE','HOMEPATH'}}
        env.update(OLLAMA_HOST=f'127.0.0.1:{PORT}',OLLAMA_NO_CLOUD='1',OLLAMA_NUM_PARALLEL='1',
                   OLLAMA_MAX_LOADED_MODELS='1',OLLAMA_KEEP_ALIVE='90s')
        if (HOME/'models'/'manifests'/'registry.ollama.ai'/'library'/'qwen3'/'1.7b').is_file():
            env['OLLAMA_MODELS']=str(HOME/'models')
        proc=subprocess.Popen([str(exe),'serve'],env=env,stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
        for _ in range(50):
            if ready(): return
            if proc.poll() is not None: break
            time.sleep(.2)
        raise OSError('Ollama unavailable')

def ready():
    conn=http.client.HTTPConnection('127.0.0.1',PORT,timeout=1)
    try:
        conn.request('GET','/api/version')
        return conn.getresponse().status==200
    except (OSError,http.client.HTTPException):
        return False
    finally:
        conn.close()

def build(x):
    money=f'NT$ {x.budget:,}'
    if x.mode=='train':
        seat='靠窗' if x.window else '走道'
        text=f'幫我訂 1 月 15 日 {x.hour} 台北到左營的高鐵，預算 {money}，希望{seat}，用慣用卡付款。'
        fields=dict(task=choice('search_train'),**{'from':choice('台北','左營')},to=choice('台北','左營'),
                    date={'type':'string'},departureTime=choice('08:45','09:00','09:15'),
                    seat=choice('靠窗','走道'))
    else:
        text=f'幫我找一台適合寫程式的筆電，預算 {money}，送到我家，用回饋最高的卡。'
        fields=dict(task=choice('search_product'),category=choice('laptop'),useCase=choice('programming'))
    fields['budget']={'type':'integer'}
    system='你是繁體中文需求解析器。只提取使用者明示的資料。日期年份為 2027，使用 YYYY-MM-DD。時間用 HH:mm。budget 是新台幣整數，移除千分位逗號。只回覆 JSON。'
    return encode(dict(model=MODEL,messages=[dict(role='system',content=system),dict(role='user',content=text)],
        format=obj(fields),think=False,stream=False,keep_alive='90s',
        options=dict(temperature=0,num_ctx=2048,num_predict=220)))

def send(raw,x,expected):
    start=time.monotonic()
    info=dict(phase='parse',sha256=digest(raw),model=MODEL)
    conn=http.client.HTTPConnection('127.0.0.1',PORT,timeout=90)
    try:
        ensure_server()
        conn.request('POST','/api/chat',body=raw.encode('utf-8'),headers={'Content-Type':'application/json'})
        response=conn.getresponse()
        info['http']=response.status
        if response.status!=200:
            info['error']='Ollama 沒有載入 qwen3:1.7b。請確認模型與可用記憶體。未呼叫雲端。'
        else:
            answer=json.loads(response.read(1000000))
            if not answer['done'] or answer['model']!=MODEL: raise ValueError()
            info.update(inputTokens=answer.get('prompt_eval_count',0),outputTokens=answer.get('eval_count',0))
            info['tokens']=info['inputTokens']+info['outputTokens']
            result=json.loads(answer['message']['content'])
            info['result']=result
            if result!=expected or type(result.get('budget')) is not int:
                info['error']='解析結果與表單不符。為保護資料，已停止上雲。'
    except (OSError,http.client.HTTPException):
        info['error']='無法連上本機 Ollama 或推理逾時，未改用雲端解析。'
    except (KeyError,ValueError,TypeError,AttributeError):
        info['error']='本機模型輸出格式異常，已停止上雲。'
    finally:
        conn.close()
    info['ms']=round((time.monotonic()-start)*1000)
    return info

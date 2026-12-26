"""Run via py -3.13 -m unittest test_collab. No Ollama, credentials or internet needed."""
import os
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent/'lib'))
import asyncio
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import threading
import json
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from fastapi import FastAPI,HTTPException
import compatible as api
import collab as agent

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.server.calls.append((self.path,self.headers.get('Authorization'),data))
        local=self.path.startswith('/local/') or data['model']==api.DUAL['local']
        response=api.simulated(dict(data,model='mock-local' if local else 'mock-cloud'))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(api.dump(response).encode())

class Contract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.server.calls=[]
        base='http://127.0.0.1:'+str(self.server.server_port)
        config=patch.multiple(api,LOCAL=base+'/local/v1',CLOUD=base+'/cloud/v1',NAMES={'local':'aipc-test','cloud':'remote-test'})
        config.start()
        self.addCleanup(config.stop)
        env=patch.dict(os.environ,LOCAL_API_KEY='fixture-l',CLOUD_API_KEY='fixture-c')
        env.start()
        self.addCleanup(env.stop)
        app=FastAPI()
        agent.attach(app)
        self.route=next(r.endpoint for r in app.routes if r.path=='/agent/turn')
        self.req=SimpleNamespace(state=SimpleNamespace(s={}),headers={})

    def call(self,text='',op='chat',key='',consent=True):
        x=agent.Turn(text=text,op=op,key=key,local_mock=False,cloud_mock=False,consent=consent)
        out=asyncio.run(self.route(self.req,x))
        self.assertNotIn('error',out)
        return out
    def cloud(self):
        return api.dump([body for path,_,body in self.server.calls if path.startswith('/cloud/')])

    def test_booking(self):
        r=self.call('這星期六幫我訂一張回去看我媽的高鐵，跟平常一樣。')
        self.assertIn('1,350',r['reply'])
        self.assertNotIn('看我媽',self.cloud())
        self.assertNotIn('1500',self.cloud())
        pending=self.call('好，幫我訂這班。')['pending']
        self.assertEqual(pending['kind'],'booking')
        self.assertNotIn('receipt',self.req.state.s['agent'])
        final=self.call(op='allow',key=pending['key'])
        self.assertIn('王小明',final['reply'])
        self.assertNotIn('王小明',self.cloud())
        self.assertNotIn('•••• 1234',self.cloud())
        with self.assertRaises(HTTPException):self.call(op='allow',key=pending['key'])
        for path,auth,body in self.server.calls:
            local=path.startswith('/local/')
            self.assertIn(path,['/local/v1/chat/completions','/cloud/v1/chat/completions'])
            self.assertEqual(auth,'Bearer fixture-l' if local else 'Bearer fixture-c')
            self.assertEqual(body['model'],'aipc-test' if local else 'remote-test')
            self.assertEqual('tools' in body,not local)
        self.assertEqual(sum(p.startswith('/local/') for p,_,_ in self.server.calls),1)

    def test_private(self):
        p=self.call('需要無障礙動線嗎？')['pending']
        self.assertEqual(p['kind'],'access')
        with self.assertRaises(HTTPException):self.call(op='allow',key='wrong')
        r=self.call(op='allow',key=p['key'])
        self.assertIn('優先安排',r['reply'])
        self.server.calls=[]
        self.call('再試試')
        self.assertNotIn('無障礙動線或移動協助',self.cloud())
        p=self.call('請確認無障礙動線')['pending']
        self.assertIn('拒絕',self.call(op='deny',key=p['key'])['reply'])

    def test_redaction(self):
        r=self.call('請幫我寫信給陳小明，請他確認。')
        self.assertIn('陳小明',r['reply'])
        self.assertIn('拒絕',self.call('我的密碼是 exampleOnly42 請記住')['reply'])
        self.assertNotIn('陳小明',self.cloud())
        self.assertNotIn('exampleOnly42',api.dump(self.server.calls))
    def test_boundary(self):
        with self.assertRaises(HTTPException):self.call('高鐵',consent=False)
        self.assertFalse(self.server.calls)
        with patch.object(api,'LOCAL','https://example.com/v1'):
            with self.assertRaises(ValueError):api.endpoint('local',False)
        with self.assertRaises(ValueError):
            agent.execute({},'preferences_not_allowed',{},'bad')

    def dual(self,**kw):
        x=agent.Turn(local_mock=False,cloud_mock=False,dual=True,consent=True,**kw)
        return asyncio.run(self.route(self.req,x))

    def test_two_gpt_transport(self):
        self.req.headers['x-local-key']='sk-fixture'
        with patch.object(api,'OPENAI',f'http://127.0.0.1:{self.server.server_port}/official/v1'):
            out=self.dual(text=agent.CASES[0])
            self.assertIn('1,350',out['reply'])
            self.assertNotIn('sk-fixture',api.dump(out))
            self.assertNotIn('看我媽',api.dump(self.server.calls[-1][2]))
            self.assertNotIn('1500',api.dump(self.server.calls[-1][2]['messages']))
            self.assertIn('看我媽',api.dump(self.server.calls[0][2]))
            pending=self.dual(text=agent.CASES[1])['pending']
            self.assertEqual(pending['kind'],'access')
            self.assertIn('優先安排',self.dual(op='allow',key=pending['key'])['reply'])
            self.assertIn('陳小明',self.dual(text=agent.CASES[2])['reply'])
            for path,auth,body in self.server.calls:
                self.assertEqual(path,'/official/v1/chat/completions')
                self.assertEqual(auth,'Bearer sk-fixture')
                self.assertFalse(body['store'])
                if body['model']==api.DUAL['local']:
                    self.assertEqual(body['response_format']['type'],'json_schema')
                else:
                    self.assertEqual(body['model'],api.DUAL['cloud'])
                    self.assertFalse(body['parallel_tool_calls'])
                    self.assertEqual(body['tool_choice'],'auto')
                    self.assertNotIn('陳小明',api.dump(body))

    def test_dual_guards(self):
        with patch.dict(os.environ,OPENAI_API_KEY=''):
            with self.assertRaises(HTTPException) as err:self.dual(text=agent.CASES[0])
            self.assertEqual(err.exception.status_code,401)
        self.req.headers['x-local-key']='sk-fixture'
        with self.assertRaises(HTTPException) as err:self.dual(text='未核准的自由文字')
        self.assertEqual(err.exception.status_code,422)
        with self.assertRaises(HTTPException):
            asyncio.run(self.route(self.req,agent.Turn(dual=True,text=agent.CASES[0])))
        self.assertFalse(self.server.calls)


import json
import unittest
from unittest.mock import patch
import app
import travel_gpt as travel


class TravelTests(unittest.TestCase):
    def setUp(self):
        self.x=travel.Experiment(mode='api',case=0,budget=80000,group=True,
                                 start=True,meal=False,consent=True)

    def test_real_transport_with_synthetic_responses(self):
        results=[
            dict(action='brief',share=['meal','group'],note='不應轉送的文字'),
            dict(action='ask_meal',pick='none',days=[],note='飲食？'),
            dict(action='share',share=['meal'],note='允許'),
            dict(action='check',pick='none',days=[],note='比對'),
            dict(action='compare',share=[],note='比對'),
            dict(action='finish',pick='C',days=list('一二三四五'),note='福岡')]
        with patch('compatible.http.client.HTTPSConnection') as factory:
            conn=factory.return_value
            resp=conn.getresponse.return_value
            resp.status=200
            resp.getheader.return_value='req_test'
            resp.read.side_effect=[travel.dump({'choices':[{'finish_reason':'stop',
               'message':dict(role='assistant',content=travel.dump(result))}]}).encode() for result in results]
            lines=list(travel.stream(self.x,'test-only-secret'))
            events=[json.loads(s) for s in lines]
            self.assertEqual(events[-1]['trip'],['福岡',68000])
            self.assertNotIn('test-only-secret',''.join(lines))
            calls=[e for e in events if e['kind']=='call']
            self.assertEqual(len(calls),6)
            for e,req in zip(calls,conn.request.call_args_list):
                body=json.loads(req.kwargs['body'])
                self.assertEqual(e['request'],body)
                self.assertEqual(req.args,('POST','/v1/chat/completions'))
                self.assertFalse(body['store'])
                self.assertNotIn('太太吃素',travel.dump(body))
                if e['role']=='cloud':
                    for word in ('5 歲','80000','不應轉送','太太','陳小明','需要素食選項'):
                        self.assertNotIn(word,travel.dump(body))
            self.assertIn('denied',travel.dump(calls[-1]['request']))

    def test_no_silent_fallback(self):
        with patch('travel_gpt.complete',side_effect=TimeoutError):
            events=[json.loads(s) for s in travel.stream(self.x,'test')]
            self.assertTrue(events[-2]['failed'])
            self.assertEqual(events[-1]['kind'],'error')

    def test_no_raw_text(self):
        with self.assertRaises(ValueError):
            travel.Experiment(**self.x.model_dump(),text='私人訊息')


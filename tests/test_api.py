import importlib.util
from pathlib import Path
import tempfile
import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]

class APITests(unittest.TestCase):
    def setUp(self):
        path = ROOT/'dashboard/plugin_api.py'
        self.assertTrue(path.exists(), 'plugin API missing')
        spec = importlib.util.spec_from_file_location('mail_api_test', path)
        self.api = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.api)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name)
        app = FastAPI()
        app.include_router(self.api.router, prefix='/api/plugins/mail-reader')
        app.dependency_overrides[self.api.current_home] = lambda: self.home
        self.client = TestClient(app)
        self.prefix = '/api/plugins/mail-reader'
    def test_initial_read_only_empty(self):
        self.assertFalse(self.client.get(self.prefix+'/account').json()['configured'])
        response = self.client.get(self.prefix+'/messages')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['items'], [])
    def test_account_save_no_network_no_secret_return(self):
        code = 'synthetic-test-secret-only'
        response = self.client.put(self.prefix+'/account', json={'email':'unit@163.com','authorization_code':code})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.json()['configured'])
        self.assertNotIn(code, response.text)
        self.assertNotIn(code, self.client.get(self.prefix+'/account').text)
        self.assertEqual(self.client.get(self.prefix+'/messages').json()['total'], 0)
    def test_invalid_input_never_echoes_credentials(self):
        code='synthetic-test-secret-only'
        for data in ({'email':42,'authorization_code':code}, {'email':'unit@163.com','authorization_code':[code]}, [code]):
            response=self.client.put(self.prefix+'/account', json=data)
            self.assertEqual(response.status_code, 400, response.text)
            self.assertNotIn(code, response.text)
    def test_missing_account_actionable(self):
        response=self.client.post(self.prefix+'/refresh',json={})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['detail']['code'],'ACCOUNT_REQUIRED')
    def test_bad_flags_and_large_payload_rejected(self):
        r=self.client.post(self.prefix+'/flags',json={'ids':['77:1'],'flag':'seen','value':'true'})
        self.assertEqual(r.status_code,400)
        r=self.client.put(self.prefix+'/account', content=b'x'*40000)
        self.assertEqual(r.status_code,413)
    def test_profile_isolation(self):
        self.client.put(self.prefix+'/account',json={'email':'unit@126.com','authorization_code':'synthetic-only'})
        app=FastAPI(); app.include_router(self.api.router)
        app.dependency_overrides[self.api.current_home]=lambda:self.home/'other'
        self.assertFalse(TestClient(app).get('/account').json()['configured'])
    def test_real_service_account_bound_id_roundtrip(self):
        from test_core import FakeClient
        original=self.api.MailService
        self.api.MailService=lambda home:original(home,client_factory=FakeClient)
        self.addCleanup(setattr,self.api,'MailService',original)
        saved=self.client.put(self.prefix+'/account',json={'email':'unit@163.com','authorization_code':'synthetic-only'})
        self.assertEqual(saved.status_code,200)
        response=self.client.post(self.prefix+'/refresh',json={})
        self.assertEqual(response.status_code,200,response.text)
        ident=response.json()['items'][0]['id']
        self.assertRegex(ident,r'^[0-9a-f]{16}:77:2$')
        body=self.client.get(self.prefix+'/messages/'+ident+'/body')
        self.assertEqual(body.status_code,200,body.text)
        self.assertEqual(body.json()['id'],ident)
        flags=self.client.post(self.prefix+'/flags',json={'ids':[ident],'flag':'seen','value':True})
        self.assertEqual(flags.status_code,200,flags.text)
        self.assertTrue(flags.json()['results'][0]['ok'])
        selected=self.client.put(self.prefix+'/account',json={'email':'other@126.com','authorization_code':'synthetic-only'}).json()['id']
        stale=self.client.get(self.prefix+'/messages/'+ident+'/body?account_id='+selected)
        self.assertNotEqual(stale.status_code,200)
        self.assertEqual(stale.json()['detail']['code'],'STALE_ACCOUNT')
        flags=self.client.post(self.prefix+'/flags',json={'ids':[ident],'flag':'seen','value':True,'account_id':selected})
        self.assertFalse(flags.json()['results'][0]['ok'])
    def test_contract_dispatch(self):
        class Fake:
            def messages(self,view,page,remote): return {'view':view,'page':page,'remote':remote}
            def search(self,q,page): return {'q':q,'page':page}
            def body(self,id): return {'id':id,'text':'example'}
            def flags(self,ids,flag,value): return {'results':[{'id':ids[0],'ok':True}]}
            def attachment(self,id,aid): return {'path':'synthetic','name':'test.txt','size':1}
        original=self.api.MailService
        self.api.MailService=lambda home:Fake()
        self.addCleanup(setattr,self.api,'MailService',original)
        self.assertEqual(self.client.get(self.prefix+'/messages?view=starred&page=2&remote=true').json(),{'view':'starred','page':2,'remote':True})
        self.assertEqual(self.client.get(self.prefix+'/search?q=hello&page=3').json(),{'q':'hello','page':3})
        self.assertEqual(self.client.get(self.prefix+'/messages/77:1/body').json()['id'],'77:1')
        self.assertTrue(self.client.post(self.prefix+'/flags',json={'ids':['77:1'],'flag':'seen','value':True}).json()['results'][0]['ok'])
        self.assertEqual(self.client.post(self.prefix+'/messages/77:1/attachments/2',json={}).json()['name'],'test.txt')

if __name__=='__main__': unittest.main()

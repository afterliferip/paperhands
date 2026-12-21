import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {app} from '../server.mjs'
import {createReader} from '../lib/read.mjs'
import {address} from '../web/address.mjs'
import {solMint} from '../lib/sales.mjs'

const wallet='1'.repeat(32)
async function start(t,reader){
  const server=app(reader)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
  })
  const base='http://127.0.0.1:'+server.address().port
  const get=(path,options)=>fetch(base+path,options)
  const post=(body,headers={})=>get('/sales',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)})
  return {get,post}
}

test('only 32-byte public addresses are accepted',()=>{
  for(const key of [wallet,solMint])assert(address(key))
  for(const value of [null,[],{},'0'.repeat(32),'1'.repeat(33),'z'.repeat(44),solMint+'abc',solMint+' '])assert(!address(value))
})
test('sample mode serves a fixed file list and makes no external requests',async t=>{
  const {get,post}=await start(t)
  const index=await get('/')
  assert.equal(index.status,200)
  assert.match(index.headers.get('content-security-policy'),/default-src 'self'/)
  assert.match(await index.text(),/Paperhands/)
  for(const url of ['/app.mjs','/style.css','/compare.mjs','/address.mjs'])assert.equal((await get(url)).status,200)
  for(const url of ['/.env','/lib/read.mjs','/server.mjs','/.git/config','/sales?wallet=invalid'])assert.equal((await get(url)).status,404)
  assert.deepEqual(await (await get('/config')).json(),{live:false})
  assert.equal((await post({wallet})).status,503)
})
test('malformed, oversized and cross-origin inputs never reach the provider',async t=>{
  let reads=0
  const {get,post}=await start(t,async key=>{reads++;return {wallet:key,sales:[]}})
  assert.equal((await get('/sales')).status,405)
  assert.equal((await post({wallet},{origin:'https://example.com'})).status,403)
  assert.equal((await post({wallet},{'content-type':'text/plain'})).status,415)
  assert.equal((await post({wallet:'a'.repeat(2048)})).status,413)
  for(const body of [null,[],{wallet,extra:true},{wallet:'bad'},{wallet:solMint+'12'}])assert.equal((await post(body)).status,400)
  assert.equal(reads,0)
  for(let i=0;i<5;i++)assert.equal((await post({wallet})).status,200)
  assert.equal((await post({wallet})).status,429)
  assert.equal(reads,5)
})
test('provider failures reveal no upstream URL or details',async t=>{
  const {post}=await start(t,async()=>{throw Error('private upstream error')})
  const result=await post({wallet})
  assert.equal(result.status,502)
  assert.doesNotMatch(await result.text(),/private upstream/)
})
test('history request uses a fixed host and finalized commitment, and validates rows',async()=>{
  let calls=0
  const lookup=createReader({heliusKey:'test',fetcher:async(url,opts)=>{
    calls++
    assert.equal(url.origin,'https://mainnet.helius-rpc.com')
    assert.equal(url.pathname,'/v1/parsed-events/transaction-history')
    assert.equal(opts.redirect,'error')
    assert.deepEqual(JSON.parse(opts.body),{address:wallet,limit:100,commitment:'finalized',sortOrder:'desc',includeRawTransaction:true})
    if(calls===1)return Response.json({data:[]})
    if(calls===2)return Response.json({data:[{}]})
    if(calls===3)return new Response('error',{status:503})
    return Response.json({data:[]},{headers:{'content-length':'99999999'}})
  }})
  await assert.rejects(lookup('bad'))
  assert.equal(calls,0)
  assert.equal((await lookup(wallet)).scanned,0)
  for(let i=0;i<3;i++)await assert.rejects(lookup(wallet))
  assert.equal(calls,4)
})

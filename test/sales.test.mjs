import {test} from 'node:test'
import assert from 'node:assert/strict'
import {findSales,priceSales,solMint} from '../lib/sales.mjs'
import {compare,example} from '../web/compare.mjs'
import {createReader} from '../lib/read.mjs'

// Deterministic synthetic addresses and signatures, never live users.
function repeated(length,byte){
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n=BigInt('0x'+Buffer.alloc(length,byte).toString('hex')),value=''
  while(n>0n){value=alphabet[Number(n%58n)]+value;n/=58n}
  return value
}
const address=i=>repeated(32,i)
const wallet=address(1),pool=address(2),mint=address(3)
function sale(i=1,token=mint){
  const signature=repeated(64,i)
  const balance=amount=>({accountIndex:1,owner:wallet,mint:token,uiTokenAmount:{amount,decimals:6}})
  const rawTransaction={
    transaction:{signatures:[signature],message:{accountKeys:[wallet,address(50)],header:{numRequiredSignatures:1}}},
    meta:{err:null,fee:5000,preBalances:[1e9,2039280],postBalances:[1899995000,2039280],
      preTokenBalances:[balance('1500000')],postTokenBalances:[balance('0')]}
  }
  return {signature,rawTransaction,parserStatus:'OK',parsed:{
    transactionStatus:'OK',blockTime:1766505600,nativeTransfers:[],
    summary:{type:'swap',parsedData:{input_mint:token,output_mint:solMint,in_amount:'1500000',actual_out_amount:'900000000'}},
    tokenTransfers:[
      {mint:token,decimals:6,fromUserAccount:wallet,toUserAccount:pool,rawTokenAmount:1500000},
      {mint:solMint,decimals:9,fromUserAccount:pool,toUserAccount:wallet,rawTokenAmount:900000000}
    ]
  }}
}
const price=(id,usdPrice,extra={})=>({id,usdPrice,symbol:'TEST',decimals:id===solMint?9:6,priceBlockId:45670,...extra})

test('a live adapter prices by mint, isolates provider access and preserves exact large units',async()=>{
  const tx=sale()
  const amount='9007199254740993'
  tx.rawTransaction.meta.preTokenBalances[0].uiTokenAmount.amount=amount
  tx.parsed.summary.parsedData.in_amount=amount
  tx.parsed.tokenTransfers[0].rawTokenAmount='raw-units'
  const responses=[]
  const lookup=createReader({heliusKey:'test-history',jupiterKey:'test-price',fetcher:async(url,opts)=>{
    responses.push([url.origin,url.pathname,opts.headers?.['x-api-key'],url.searchParams.get('api-key')])
    if(url.pathname.includes('transaction-history'))return new Response(JSON.stringify({data:[tx]}).replace('"raw-units"',amount))
    if(url.pathname==='/tokens/v2/search'){
      assert.equal(url.searchParams.get('query'),solMint+','+mint)
      return Response.json([price(solMint,100),price(mint,50)])
    }
    return Response.json({id:1,result:45671})
  }})
  const report=await lookup(wallet)
  assert.equal(report.sales[0].amount,amount)
  assert.equal(report.sales[0].rate,.5)
  assert.deepEqual(responses,[
    ['https://mainnet.helius-rpc.com','/v1/parsed-events/transaction-history',undefined,'test-history'],
    ['https://api.jup.ag','/tokens/v2/search','test-price',null],
    ['https://mainnet.helius-rpc.com','/',undefined,'test-history']
  ])
  assert.doesNotMatch(JSON.stringify(report),/rawTransaction|test-price|test-history/)
})
test('a price outage retains receipts without an invented valuation',async()=>{
  const lookup=createReader({heliusKey:'test',fetcher:async url=>url.origin==='https://api.jup.ag'?
    new Response('unavailable',{status:503}):Response.json({data:[sale()]})})
  const report=await lookup(wallet)
  assert.equal(report.sales[0].received,'900000000')
  assert.equal(compare(report.sales).net,null)
})

test('sample includes both directions and omits missing prices from the net',()=>{
  const result=compare(example.sales)
  assert.deepEqual(result.rows.map(row=>row.diff),[3,-1,null])
  assert.equal(result.net,2)
  assert.equal(result.unpriced,1)
  assert.equal(compare([]).net,null)
})
test('reconciles both ends and aggregates repeated exits in exact units',()=>{
  const second=sale(2)
  second.parsed.tokenTransfers.pop()
  second.parsed.nativeTransfers=[{fromUserAccount:pool,toUserAccount:wallet,amount:900000000n}]
  const report=findSales([sale(),second],wallet)
  assert.equal(report.sales[0].amount,'3000000')
  assert.equal(report.sales[0].received,'1800000000')
  assert.equal(report.sales[0].count,2)
  assert.equal(report.sales[0].trades.length,2)
  const priced=priceSales(report,[price(solMint,100),price(mint,80)],45671)
  const result=compare(priced.sales)
  assert(Math.abs(result.net-.6)<1e-12)
  assert.equal(result.rows[0].quantity,3)
})
test('excludes incidental route tokens, other wallets, fee-only movements, buys, mismatches, failures and malformed amounts',()=>{
  for(const edit of [
    t=>{t.summary.type='transfer'}, t=>{t.transactionStatus='ERROR'},
    t=>{t.summary.parsedData.input_mint=pool},t=>{t.summary.parsedData.output_mint=pool},
    t=>{t.tokenTransfers[0].toUserAccount=wallet}, t=>{t.tokenTransfers[0].fromUserAccount=pool},
    t=>{t.tokenTransfers[1].toUserAccount=pool}, t=>{t.tokenTransfers[1].rawTokenAmount=900000001},
    t=>{t.tokenTransfers[0].rawTokenAmount=5}, t=>{t.tokenTransfers[0].decimals=30},
    t=>{t.tokenTransfers.push({...t.tokenTransfers[0],fromUserAccount:pool,toUserAccount:wallet})},
    t=>{t.summary.parsedData.in_amount='9e4'},t=>{t.summary.parsedData.actual_out_amount=0},
    t=>{t.summary.parsedData.in_amount=Number.MAX_SAFE_INTEGER+1},
  ]){
    const row=sale()
    edit(row.parsed)
    assert.equal(findSales([row],wallet).sales.length,0)
  }
  const failed={parserStatus:'ERROR',signature:sale().signature}
  assert.equal(findSales([failed],wallet).skipped,1)
  assert.throws(()=>findSales([sale(),sale()],wallet))
  assert.throws(()=>findSales([sale()],'bad'))
})
test('bounds the price query and clearly counts excluded sales',()=>{
  const rows=Array.from({length:35},(_,i)=>sale(i+1,address(i+5)))
  const report=findSales(rows,wallet)
  assert.equal(report.sales.length,30)
  assert.equal(report.limited,5)
  assert.throws(()=>findSales(Array(101).fill(sale()),wallet))
})
test('invalid, stale and missing quotes never turn into a zero valuation',()=>{
  const report=findSales([sale()],wallet)
  for(const row of [price(mint,null),price(mint,0),price(mint,-5),price(mint,Infinity),price(mint,1,{decimals:8}),
    price(mint,12,{priceBlockId:1}),price(mint,12,{priceBlockId:null}),price(pool,12)]){
    const result=compare(priceSales(report,[price(solMint,100),row],45670n).sales)
    assert.equal(result.net,null)
    assert.equal(result.rows[0].worth,null)
  }
  assert.equal(priceSales(report,[],45670).sales[0].rate,null)
  assert.throws(()=>priceSales(report,[price(solMint,100),price(solMint,200)]))
  const only=priceSales(report,[price(solMint,100),price(mint,1,{symbol:'<bad>'})],45671).sales[0]
  assert.equal(only.symbol,null)
  assert.equal(only.rate,.01)
})
test('a forwarded payment is excluded and an exact deduction uses only the SOL retained',()=>{
  const row=sale()
  const out={mint:solMint,fromUserAccount:wallet,toUserAccount:pool,rawTokenAmount:900000000,decimals:9}
  row.parsed.tokenTransfers.push(out)
  row.rawTransaction.meta.postBalances[0]=999995000
  assert.equal(findSales([row],wallet).sales.length,0)
  out.rawTokenAmount=10000000
  row.rawTransaction.meta.postBalances[0]=1889995000
  const matched=findSales([row],wallet).sales[0]
  assert.equal(matched.received,'890000000')
  assert.equal(matched.trades[0].gross,'900000000')
  row.rawTransaction.meta.postBalances[0]++
  assert.equal(findSales([row],wallet).sales.length,0)
})
test('requires a signed sale, matching source balance, known counterparties and raw ledger evidence',()=>{
  for(const edit of [
    t=>delete t.rawTransaction,t=>{t.rawTransaction.transaction.signatures=[]},
    t=>{t.rawTransaction.transaction.message.header.numRequiredSignatures=0},
    t=>{t.rawTransaction.meta.postTokenBalances[0].uiTokenAmount.amount='1'},
    t=>{t.parsed.tokenTransfers[0].toUserAccount=null},t=>{t.parsed.tokenTransfers[1].fromUserAccount=null},
    t=>{t.rawTransaction.meta.err={}},t=>{t.rawTransaction.meta.preBalances[0]=Number.MAX_SAFE_INTEGER+1}
  ]){
    const row=sale();edit(row)
    assert.equal(findSales([row],wallet).sales.length,0)
  }
  const closed=sale()
  closed.rawTransaction.meta.postTokenBalances=[]
  closed.rawTransaction.meta.postBalances=[1899995000+2039280,0]
  assert.equal(findSales([closed],wallet).sales[0].received,'900000000')
})
test('anchors prices to an independent slot, accepts exact bigint slots, and preserves sales on an outage',()=>{
  const report=findSales([sale()],wallet)
  const tokens=[price(solMint,100),price(mint,55,{priceBlockId:45670n})]
  for(const slot of [null,45669,55555n,Number.MAX_SAFE_INTEGER+1]){
    const result=priceSales(report,tokens,slot).sales[0]
    assert.equal(result.rate,null)
    assert.equal(result.received,'900000000')
  }
  assert.equal(priceSales(report,tokens,45672).sales[0].rate,.55)
  assert.equal(priceSales(report,[tokens[0],price(mint,55,{priceBlockId:46000})],45671).sales[0].rate,null)
})
test('a decimal tie has zero difference, including large raw units',()=>{
  for(const decimals of [0,9,18]){
    const result=compare([{amount:String(3n*10n**BigInt(decimals)),decimals,rate:.1,received:'300000000'}])
    assert.equal(result.net,0)
    assert.equal(result.rows[0].diff,0)
  }
})

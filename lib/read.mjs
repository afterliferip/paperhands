import {address} from '../web/address.mjs'
import {findSales,priceSales,solMint,maxRows,Unreadable} from './sales.mjs'

async function readJson(fetcher,url,options,timeout,limit){
  const response=await fetcher(url,{...options,signal:AbortSignal.timeout(timeout),redirect:'error'})
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel()
    throw new Unreadable()
  }
  const chunks=[]
  let size=0
  for await(const chunk of response.body){
    size+=chunk.length
    if(size>limit)throw new Unreadable()
    chunks.push(chunk)
  }
  // Keep large raw units exact. Older runtimes without a source token still
  // reject unsafe numeric units in the receipt parser.
  return JSON.parse(Buffer.concat(chunks).toString('utf8'),(_key,value,context)=>
    typeof value==='number'&&!Number.isSafeInteger(value)&&Number.isInteger(value)&&
    /^[0-9]{16,20}$/.test(context?.source)?context.source:value)
}

export function createReader({heliusKey, jupiterKey, fetcher=fetch}){
  if(!heliusKey?.trim())throw new Unreadable()
  function helius(path,body,timeout,limit){
    const url=new URL(path,'https://mainnet.helius-rpc.com')
    url.searchParams.set('api-key',heliusKey.trim())
    return readJson(fetcher,url,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify(body)},timeout,limit)
  }
  return async function lookup(wallet){
    if(!address(wallet))throw new Unreadable()
    let history
    try{
      const data=await helius('/v1/parsed-events/transaction-history',{
        address:wallet,limit:maxRows,commitment:'finalized',sortOrder:'desc',includeRawTransaction:true
      },15000,32*1024*1024)
      if(data?.error)throw new Unreadable()
      history=findSales(data?.data,wallet)
    }catch{
      // Provider errors may include request URLs. Never forward them to a client.
      throw new Unreadable()
    }
    if(!history.sales.length)return {wallet,...history,checked:Date.now()}
    let report
    try{
      const priceUrl=new URL('https://api.jup.ag/tokens/v2/search')
      priceUrl.searchParams.set('query',[solMint,...history.sales.map(row=>row.mint)].join(','))
      const headers=jupiterKey?.trim()?{'x-api-key':jupiterKey.trim()}:{}
      const tokens=await readJson(fetcher,priceUrl,{headers},6000,1024*1024)
      if(!Array.isArray(tokens)||tokens.length>31)throw new Unreadable()
      const slot=await helius('/',{jsonrpc:'2.0',id:1,method:'getSlot',params:[{commitment:'processed'}]},4000,32768)
      if(slot?.error||slot?.id!==1||!Number.isSafeInteger(slot.result)||slot.result<=0)throw new Unreadable()
      report=priceSales(history,tokens,slot.result)
    }catch{
      // History still has value without a current price. Keep its receipts.
      report=priceSales(history,[],null)
    }
    return {wallet,...report,checked:Date.now()}
  }
}

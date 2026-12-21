import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {address} from './web/address.mjs'
import {createReader} from './lib/read.mjs'

const files=new Map([
  ['/',['index.html','text/html']],
  ['/style.css',['style.css','text/css']],
  ['/app.mjs',['app.mjs','text/javascript']],
  ['/address.mjs',['address.mjs','text/javascript']],
  ['/compare.mjs',['compare.mjs','text/javascript']]
].map(([url,[file,type]])=>[url,{type,body:readFileSync(new URL('web/'+file,import.meta.url))}]))
const policy="default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
const headers={'Content-Security-Policy':policy,'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}

export function app(lookup){
  let active=false
  let recent=[]
  return createServer({requestTimeout:10000,headersTimeout:8000},async(req,res)=>{
    const reply=(status,payload)=>{
      res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(payload))
    }
    const host='127.0.0.1:'+req.socket.localPort
    if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!=='http://'+host))
      return reply(403,{error:'Open Paperhands at its local address.'})
    if(req.method==='GET'&&files.has(req.url)){
      const {type,body}=files.get(req.url)
      res.writeHead(200,{...headers,'Content-Type':type+'; charset=utf-8'})
      return res.end(body)
    }
    if(req.url==='/config'&&req.method==='GET')return reply(200,{live:!!lookup})
    if(req.url!=='/sales')return reply(404,{error:'Unknown route.'})
    if(req.method!=='POST')return reply(405,{error:'Use POST.'})
    if(!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type']||''))
      return reply(415,{error:'Send JSON.'})
    if(Number(req.headers['content-length'])>1024)return reply(413,{error:'Request too large.'})
    let wallet
    try{
      let body=''
      for await(const chunk of req){
        body+=chunk.toString()
        if(Buffer.byteLength(body)>1024)return reply(413,{error:'Request too large.'})
      }
      const data=JSON.parse(body)
      if(Object.keys(data).length!==1||!address(data.wallet))throw Error()
      wallet=data.wallet
    }catch{return reply(400,{error:'Enter one public Solana address.'})}
    if(!lookup)return reply(503,{error:'Live lookups are off. Try the sample.'})
    const now=Date.now()
    recent=recent.filter(time=>time>now-60000)
    if(active||recent.length>=5)return reply(429,{error:'Wait before trying another lookup.'})
    active=true
    recent.push(now)
    try{return reply(200,await lookup(wallet))}
    catch{return reply(502,{error:'Wallet history unavailable. Check your provider access and try again.'})}
    finally{active=false}
  })
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const port=Number(process.env.PORT||4391)
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Choose a valid local port.')
  const heliusKey=process.env.HELIUS_API_KEY?.trim()
  const lookup=heliusKey?createReader({heliusKey,jupiterKey:process.env.JUPITER_API_KEY}):null
  const server=app(lookup)
  server.listen(port,'127.0.0.1',()=>console.log('Paperhands at http://127.0.0.1:'+port+(lookup?' (live lookups enabled)':' (sample only)')))
}

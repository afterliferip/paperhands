import {compare,example} from './compare.mjs'
import {address} from './address.mjs'

const ui=id=>document.getElementById(id)
const form=document.querySelector('form')
const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:6})
function format(n,signed=false){
  if(n===null)return 'n/a'
  const sign=n<0?'−':n>0&&signed?'+':''
  return sign+(n!==0&&Math.abs(n)<0.000001?'<0.000001':number.format(Math.abs(n)))
}
function exact(amount,decimals){
  const s=amount.padStart(decimals+1,'0')
  if(!decimals)return s
  const fraction=s.slice(-decimals).replace(/0+$/,'')
  return s.slice(0,-decimals)+(fraction?'.'+fraction:'')
}
function node(tag,text,cls){
  const el=document.createElement(tag)
  if(text!==undefined)el.textContent=text
  if(cls)el.className=cls
  return el
}
function receipt(row,sample){
  const details=node('details')
  const heading=node('summary',undefined,'grid')
  const coin=node('strong',row.symbol||row.mint.slice(0,5)+'…')
  heading.append(coin,node('span',format(row.received)),node('span',format(row.worth)),
    node('b',format(row.diff,true),row.diff===null?'':row.diff<0?'loss':'gain'))
  details.append(heading,node('p',exact(row.amount,row.decimals)+' tokens · '+row.count+' sale'+(row.count===1?'':'s')))
  if(!sample)details.append(node('code',row.mint))
  if(row.rate===null)details.append(node('p','No current price. Excluded from the total.'))
  else details.append(node('p','Estimated at '+String(row.rate)+' SOL per token.'))
  for(const trade of row.trades||[]){
    const link=node('a',new Date(trade.at*1000).toISOString().slice(0,10)+' · '+exact(trade.amount,row.decimals)+' tokens for '+exact(trade.received,9)+' SOL')
    link.href='https://solscan.io/tx/'+trade.signature
    link.rel='noreferrer'
    details.append(link)
  }
  return details
}
function render(data){
  const report=compare(data.sales)
  ui('summary').textContent=(data.sample?'Fictional sample':'Checked '+new Date(data.checked).toLocaleString())+' · All values in SOL'
  ui('net').textContent=report.net===null?'No priced sales':format(report.net,true)+' SOL'
  ui('count').textContent=report.priced+' priced · '+report.unpriced+' unpriced'
  ui('rows').replaceChildren(...report.rows.map(row=>receipt(row,data.sample)))
  ui('coverage').textContent=data.sample?'Open a token to see the sample calculation.':
    data.scanned+' transactions checked · '+data.skipped+' skipped · '+data.limited+' over the mint limit'
  if(!data.sample&&!report.rows.length)ui('coverage').textContent+=' · No matching sales found.'
  ui('report').hidden=false
}

let request
function reset(){
  request?.abort()
  request=null
  ui('check').disabled=false
  ui('mode').textContent=''
  ui('report').hidden=true
  ui('rows').replaceChildren()
}
ui('wallet').addEventListener('input',reset)
ui('sample').addEventListener('click',()=>{reset();ui('wallet').value='';render(example)})
form.addEventListener('submit',async event=>{
  event.preventDefault()
  reset()
  const wallet=ui('wallet').value.trim()
  if(!address(wallet)){
    ui('mode').textContent='Enter one public Solana address. Never paste a private key or seed phrase.'
    ui('wallet').focus()
    return
  }
  const current=new AbortController()
  request=current
  ui('check').disabled=true
  ui('mode').textContent='Reading finalized sales…'
  try{
    const result=await fetch('/sales',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({wallet}),signal:AbortSignal.any([current.signal,AbortSignal.timeout(30000)])})
    const data=await result.json()
    if(current!==request)return
    if(!result.ok){ui('mode').textContent=data.error;return}
    if(data.wallet!==wallet||!Array.isArray(data.sales))throw Error()
    render(data)
    ui('mode').textContent='Lookup complete.'
  }catch{
    if(current===request)ui('mode').textContent='Lookup unavailable. Try again.'
  }finally{
    if(request===current){request=null;ui('check').disabled=false}
  }
})
render(example)
try{
  const response=await fetch('/config',{redirect:'error'})
  const config=await response.json()
  form.hidden=config.live!==true
  ui('mode').textContent=form.hidden?'Sample mode. See the README to enable live lookups.':''
}catch{ui('mode').textContent='Local server unavailable. Showing the sample.'}

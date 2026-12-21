import {address} from '../web/address.mjs'

export class Unreadable extends Error {}

function classify(raw) {
  if (typeof raw !== 'string' || !raw.length || raw.length > 20 || /[^0-9]/.test(raw)
    || (raw.length > 1 && raw.startsWith('0')) || BigInt(raw) > 18446744073709551615n) return 'Unknown'
  return raw === '0' ? 'Empty' : 'Has a balance'
}

export const solMint='So11111111111111111111111111111111111111112'
export const maxRows=100, maxMints=30
const units=n=>{
  if(typeof n==='number'&&!Number.isSafeInteger(n))return null
  if(!['bigint','number','string'].includes(typeof n))return null
  const value=String(n)
  return classify(value)==='Unknown'?null:BigInt(value)
}
const validSig=s=>typeof s==='string'&&/^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(s)

// Sum the wallet and its token accounts so wrapping SOL and reclaiming account
// rent do not look like sale proceeds. Only pass the small receipt to the UI.
function walletChange(raw,wallet,mint,decimals,signature){
  const {meta,transaction}=raw??{}
  const keys=transaction?.message?.accountKeys
  const index=Array.isArray(keys)?keys.indexOf(wallet):-1
  const signed=transaction?.message?.header?.numRequiredSignatures
  if(index<0||!Number.isSafeInteger(signed)||index>=signed||transaction.signatures?.[0]!==signature||
    meta?.err!==null||!Array.isArray(meta.preBalances)||meta.preBalances.length!==meta.postBalances?.length)return
  function at(balances,accounts){
    let sol=units(balances[index]),tokens=0n
    if(sol===null||!Array.isArray(accounts))return
    const seen=new Set([index])
    for(const acct of accounts){
      if(acct?.owner!==wallet)continue
      const i=acct.accountIndex
      if(!Number.isSafeInteger(i)||i<0||seen.has(i))return
      seen.add(i)
      const lamports=units(balances[i])
      if(lamports===null)return
      sol+=lamports
      if(acct.mint===mint){
        const amount=units(acct.uiTokenAmount?.amount)
        if(amount===null||acct.uiTokenAmount.decimals!==decimals)return
        tokens+=amount
      }
    }
    return {sol,tokens}
  }
  const pre=at(meta.preBalances,meta.preTokenBalances),post=at(meta.postBalances,meta.postTokenBalances)
  const fee=index===0?units(meta.fee):0n
  if(!pre||!post||fee===null)return
  return {received:post.sol-pre.sol+fee,sold:pre.tokens-post.tokens}
}

// A route can pass through several tokens that this wallet never owned.
// Use the two ends of a parsed swap, then reconcile both against the wallet.
function saleFor(row,wallet){
  const tx=row.parsed
  const d=tx.summary?.parsedData
  if(tx.transactionStatus!=='OK'||tx.summary?.type!=='swap'||!d||
    d.output_mint!==solMint||d.input_mint===solMint||!address(d.input_mint))return
  const amount=units(d.in_amount),gross=units(d.actual_out_amount)
  if(!amount||!gross||!Number.isSafeInteger(tx.blockTime)||tx.blockTime<=0)return
  if(!Array.isArray(tx.tokenTransfers)||!Array.isArray(tx.nativeTransfers)||
    [...tx.tokenTransfers,...tx.nativeTransfers].some(t=>!t||typeof t!=='object'))return
  const transfers=tx.tokenTransfers
  const sold=transfers.filter(t=>t.mint===d.input_mint&&t.fromUserAccount===wallet&&t.toUserAccount!==wallet)
  if(!sold.length||transfers.some(t=>t.mint===d.input_mint&&t.toUserAccount===wallet&&t.fromUserAccount!==wallet))return
  const decimals=sold[0].decimals
  if(!Number.isInteger(decimals)||decimals<0||decimals>18||
    sold.some(t=>!address(t.toUserAccount)||t.decimals!==decimals||units(t.rawTokenAmount)===null)||
    sold.reduce((sum,t)=>sum+units(t.rawTokenAmount),0n)!==amount)return
  const change=walletChange(row.rawTransaction,wallet,d.input_mint,decimals,row.signature)
  if(!change||change.sold!==amount||change.received<=0n||change.received>gross)return
  const wsol=transfers.filter(t=>t.mint===solMint&&t.fromUserAccount!==t.toUserAccount)
  const paid=wsol.some(t=>t.decimals===9&&t.toUserAccount===wallet&&address(t.fromUserAccount)&&units(t.rawTokenAmount)===gross)||
    tx.nativeTransfers.some(t=>t.toUserAccount===wallet&&address(t.fromUserAccount)&&t.fromUserAccount!==wallet&&units(t.amount)===gross)
  if(!paid)return
  const forwarded=wsol.filter(t=>t.fromUserAccount===wallet)
  if(forwarded.some(t=>!address(t.toUserAccount)||t.decimals!==9||!units(t.rawTokenAmount)))return
  if(forwarded.reduce((sum,t)=>sum+units(t.rawTokenAmount),0n)!==gross-change.received)return
  return {mint:d.input_mint,decimals,amount,received:change.received,gross,at:tx.blockTime}
}

export function findSales(rows,wallet){
  if(!address(wallet)||!Array.isArray(rows)||rows.length>maxRows)throw new Unreadable()
  const receipts=new Map(),seen=new Set()
  let skipped=0,limited=0
  for(const row of rows){
    if(!validSig(row?.signature)||seen.has(row.signature))throw new Unreadable()
    seen.add(row.signature)
    if(row.parserStatus!=='OK'){skipped++;continue}
    if(row.parsed?.summary?.type!=='swap')continue
    const sale=saleFor(row,wallet)
    if(!sale){skipped++;continue}
    const existing=receipts.get(sale.mint)
    if(!existing&&receipts.size>=maxMints){limited++;continue}
    if(existing&&existing.decimals!==sale.decimals)throw new Unreadable()
    const group=existing??{mint:sale.mint,decimals:sale.decimals,amount:0n,received:0n,count:0,trades:[]}
    group.amount+=sale.amount
    group.received+=sale.received
    group.count++
    group.trades.push({signature:row.signature,at:sale.at,amount:String(sale.amount),received:String(sale.received),gross:String(sale.gross)})
    receipts.set(sale.mint,group)
  }
  const sales=Array.from(receipts.values(),g=>({...g,amount:String(g.amount),received:String(g.received)}))
  return {scanned:rows.length,skipped,limited,sales}
}

function price(token,currentSlot,maxAge){
  const slot=units(token?.priceBlockId)
  return currentSlot&&slot&&slot<=currentSlot&&currentSlot-slot<=maxAge&&
    Number.isFinite(token.usdPrice)&&token.usdPrice>0?token.usdPrice:null
}
export function priceSales(report,tokens,slot){
  const lookup=new Map()
  for(const item of tokens){
    if(!address(item?.id)||lookup.has(item.id))throw new Unreadable()
    lookup.set(item.id,item)
  }
  const base=lookup.get(solMint)
  const current=units(slot)
  const sol=base?.decimals===9?price(base,current,300n):null
  return {...report,sales:report.sales.map(row=>{
    const item=lookup.get(row.mint)
    const symbol=typeof item?.symbol==='string'&&/^[a-zA-Z0-9.$_-]{1,18}$/.test(item.symbol.trim())?item.symbol.trim():null
    const usd=item?.decimals===row.decimals?price(item,current,9000n):null
    const rate=sol&&usd?usd/sol:null
    return {...row,symbol,rate:Number.isFinite(rate)&&rate>0?rate:null}
  })}
}

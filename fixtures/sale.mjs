import {solMint} from '../lib/sales.mjs'

// Deterministic synthetic addresses and signatures, never live users.
function repeated(length,byte){
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n=BigInt('0x'+Buffer.alloc(length,byte).toString('hex')),value=''
  while(n>0n){value=alphabet[Number(n%58n)]+value;n/=58n}
  return value
}
export const address=i=>repeated(32,i)
export const wallet=address(1),pool=address(2),mint=address(3)
export function sale(i=1,token=mint){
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

// The recorded wallet balance and the amount forwarded are independent.
// Change either field to model inconsistent data without moving any funds.
export function forwardedSale({walletDelta=0,forwardedDelta=0,sequence=1}={}){
  const row=sale(sequence)
  row.parsed.tokenTransfers.push({
    mint:solMint,fromUserAccount:wallet,toUserAccount:pool,
    rawTokenAmount:10_000_000+forwardedDelta,decimals:9
  })
  row.rawTransaction.meta.postBalances[0]=1_889_995_000+walletDelta
  return row
}

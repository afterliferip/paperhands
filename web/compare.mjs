// The opening example is fictional. Never substitute it for a failed public lookup.
export const example={
  sample:true, scanned:8, skipped:0, limited:0, checked:null,
  sales:[
    {mint:'demo-1',symbol:'GHOST',amount:'40000',decimals:2,received:'1200000000',count:1,rate:.0105},
    {mint:'demo-2',symbol:'MOSS',amount:'1250000',decimals:2,received:'2500000000',count:2,rate:.00012},
    {mint:'demo-3',symbol:'DUSK',amount:'500',decimals:0,received:'800000000',count:1,rate:null}
  ]
}

// Convert the quoted decimal once, then round the estimated value to whole lamports.
// Keeping sales and differences as integers avoids phantom gains on a tie.
function estimatedLamports(row){
  if(!Number.isFinite(row.rate)||row.rate<=0)return null
  const [number,exponent='0']=String(row.rate).split('e')
  const [digits,fraction='']=number.split('.')
  const shift=9+Number(exponent)-fraction.length-row.decimals
  const numerator=BigInt(row.amount)*BigInt(digits+fraction)*10n**BigInt(Math.max(shift,0))
  const divisor=10n**BigInt(Math.max(-shift,0))
  return (numerator+divisor/2n)/divisor
}
export function compare(sales){
  let net=0n,unpriced=0
  const rows=sales.map(row=>{
    const quantity=Number(row.amount)/10**row.decimals
    const received=Number(row.received)/1e9
    const estimated=estimatedLamports(row)
    if(estimated===null||!Number.isFinite(Number(estimated))){
      unpriced++
      return {...row,quantity,received,worth:null,diff:null}
    }
    const diff=estimated-BigInt(row.received)
    net+=diff
    return {...row,quantity,received,worth:Number(estimated)/1e9,diff:Number(diff)/1e9}
  }).sort((a,b)=>a.diff===null?(b.diff===null?0:1):b.diff===null?-1:b.diff-a.diff)
  return {rows,net:unpriced===rows.length?null:Number(net)/1e9,unpriced,priced:rows.length-unpriced}
}

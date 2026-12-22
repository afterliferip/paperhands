// Run with node examples/replay.mjs. All transfers are synthetic.
import {findSales} from '../lib/sales.mjs'
import {forwardedSale,wallet} from '../fixtures/sale.mjs'

const cases=[
  {scenario:'Original',walletDelta:0,forwardedDelta:0},
  {scenario:'Extra lamport',walletDelta:1,forwardedDelta:0},
  {scenario:'Forward one less',walletDelta:1,forwardedDelta:-1},
  {scenario:'Missing lamport',walletDelta:-1,forwardedDelta:0},
  {scenario:'Forward one more',walletDelta:-1,forwardedDelta:1}
]
const rows=cases.map(({scenario,walletDelta,forwardedDelta})=>{
  const row=forwardedSale({walletDelta,forwardedDelta})
  const {fee,preBalances,postBalances}=row.rawTransaction.meta
  const sent=row.parsed.tokenTransfers[2].rawTokenAmount
  const {sales}=findSales([row],wallet)
  return {
    scenario,
    forwarded:sent,
    expected:Number(row.parsed.summary.parsedData.actual_out_amount)-sent,
    observed:postBalances[0]-preBalances[0]+fee,
    counted:sales[0]?.received??'skipped'
  }
})
console.log('Synthetic swap paid 900,000,000 lamports. All amounts exclude the network fee.')
console.table(rows)

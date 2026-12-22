import {test} from 'node:test'
import assert from 'node:assert/strict'
import {findSales} from '../lib/sales.mjs'
import {address,forwardedSale,wallet} from '../fixtures/sale.mjs'

test('a one-lamport discrepancy in either direction skips the sale until the transfers reconcile',()=>{
  for(const walletDelta of [-1,1]){
    const row=forwardedSale({walletDelta})
    const skipped=findSales([row],wallet)
    assert.equal(skipped.skipped,1)
    assert.deepEqual(skipped.sales,[])
    const fixed=forwardedSale({walletDelta,forwardedDelta:-walletDelta})
    const report=findSales([fixed],wallet)
    assert.equal(report.skipped,0)
    assert.equal(report.sales[0].received,String(890_000_000+walletDelta))
    assert.equal(report.sales[0].trades[0].gross,'900000000')
  }
})

test('split forwards count only when the total matches, independent of recipient order',()=>{
  const row=forwardedSale()
  const transfers=row.parsed.tokenTransfers
  const first=transfers.pop()
  const second={...first,toUserAccount:address(4),rawTokenAmount:3_000_001}
  first.rawTokenAmount=6_999_999
  transfers.push(first,second)
  const initial=findSales([row],wallet)
  assert.equal(initial.sales[0].received,'890000000')
  transfers.reverse()
  assert.deepEqual(findSales([row],wallet),initial)
  second.rawTokenAmount++
  assert.equal(findSales([row],wallet).skipped,1)
})

test('one mismatched sale cannot add tokens or SOL to two matching sales of the same mint',()=>{
  const first=forwardedSale()
  const invalid=forwardedSale({sequence:2,walletDelta:1})
  const last=forwardedSale({sequence:3,walletDelta:-1,forwardedDelta:1})
  const report=findSales([first,invalid,last],wallet)
  assert.equal(report.scanned,3)
  assert.equal(report.skipped,1)
  assert.equal(report.sales.length,1)
  const [sale]=report.sales
  assert.equal(sale.count,2)
  assert.equal(sale.received,'1779999999')
  assert.equal(sale.amount,'3000000')
  assert.deepEqual(sale.trades.map(t=>t.signature),[first.signature,last.signature])
})

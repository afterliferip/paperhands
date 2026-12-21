const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

// Shared by the browser and the server. A leading 1 represents a zero byte.
export function address(input){
  if(typeof input!=='string'||input.length<32||input.length>44)return false
  let n=0n
  for(const ch of input){
    const i=alphabet.indexOf(ch)
    if(i===-1)return false
    n=n*58n+BigInt(i)
  }
  let bytes=input.match(/^1*/)[0].length
  while(n>0n){n>>=8n;bytes++}
  return bytes===32
}

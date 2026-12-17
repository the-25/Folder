export async function openArchive(file:File) {
  const tail = new DataView(await file.slice(-65557).arrayBuffer())
  let end = tail.byteLength - 22
  while (end >= 0 && (tail.getUint32(end,true)!==0x06054b50 ||
    end+22+tail.getUint16(end+20,true)!==tail.byteLength)) end--
  if (end<0) throw Error('ZIP directory missing')
  const count=tail.getUint16(end+10,true), size=tail.getUint32(end+12,true), start=tail.getUint32(end+16,true)
  if (count>20000 || size>8*1024*1024 || start+size>file.size) throw Error('ZIP limit')
  const dir=new DataView(await file.slice(start,start+size).arrayBuffer())
  const entries=new Map<string,{offset:number,method:number,length:number,packed:number}>()
  const decoder=new TextDecoder()
  let pos=0
  for(let i=0;i<count;i++){
    if(dir.getUint32(pos,true)!==0x02014b50)throw Error('ZIP record')
    const len=dir.getUint16(pos+28,true)
    const name=decoder.decode(new Uint8Array(dir.buffer,pos+46,len))
    if(!(dir.getUint16(pos+8,true)&1))entries.set(name,{
      offset:dir.getUint32(pos+42,true),method:dir.getUint16(pos+10,true),
      length:dir.getUint32(pos+24,true),packed:dir.getUint32(pos+20,true)
    })
    pos+=46+len+dir.getUint16(pos+30,true)+dir.getUint16(pos+32,true)
  }
  let budget=48*1024*1024
  async function bytes(path:string) {
    const entry=entries.get(path)
    if(!entry) throw Error('Missing archive entry')
    const {offset,method,length,packed}=entry
    if(length>16*1024*1024 || packed>18*1024*1024 || (budget-=length)<0 || ![0,8].includes(method))throw Error('Preview limit')
    const header=new DataView(await file.slice(offset,offset+30).arrayBuffer())
    if(header.getUint32(0,true)!==0x04034b50)throw Error('ZIP header')
    const from=offset+30+header.getUint16(26,true)+header.getUint16(28,true)
    if(from+packed>start)throw Error('ZIP bounds')
    const stream=file.slice(from,from+packed).stream()
    const reader=(method===8 ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream).getReader()
    const result=new Uint8Array(length)
    let used=0
    while(true){
      const {value,done}=await reader.read()
      if(done)break
      if(used+value.length>length){await reader.cancel();throw Error('ZIP overflow')}
      result.set(value,used)
      used+=value.length
    }
    if(used!==length)throw Error('Incomplete ZIP entry')
    return result
  }
  return {names:[...entries.keys()],bytes,text:async(path:string)=>decoder.decode(await bytes(path))}
}

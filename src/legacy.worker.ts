import * as CFB from 'cfb'

const maxChars = 250_000
const utf16 = new TextDecoder('utf-16le')
const view = (bytes: Uint8Array) => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
type Stream = (name:string) => Uint8Array
function check(ok:boolean) {
  if (!ok) throw new Error('Unsupported or malformed document')
}
function clean(text:string) {
  return text.replace(/[\r\v\f]/g,'\n').replace(/\x07/g,'\t').replace(/[\x00-\x08\x0e-\x1f]/g,'').trim()
}

// Read the current main story via the FIB and CLX piece table, never unused sectors.
function word(stream:Stream) {
  const bytes = stream('WordDocument')
  const fib = view(bytes)
  const flags = fib.getUint16(10,true)
  check(fib.getUint16(0,true)===0xa5ec && !(flags & 0x8100))
  const table = view(stream(flags & 0x200 ? '1Table':'0Table'))
  const chars = fib.getUint32(76,true)
  let p = fib.getUint32(418,true)
  const end = p + fib.getUint32(422,true)
  check(end<=table.byteLength)
  while (p<end && table.getUint8(p)===1) p+=3+table.getUint16(p+1,true)
  check(table.getUint8(p)===2)
  const pieces = (table.getUint32(p+1,true)-4)/12
  p+=5
  check(Number.isInteger(pieces) && pieces>0 && p+12*pieces+4<=end)
  const decoder = new TextDecoder('windows-1252')
  let text=''
  for (let i=0;i<pieces;i++) {
    const cp = table.getUint32(p+i*4,true)
    if (cp>=Math.min(chars,maxChars)) break
    const next = Math.min(table.getUint32(p+i*4+4,true),chars,maxChars)
    const fc = table.getUint32(p+(pieces+1)*4+i*8+2,true)
    const compact = !!(fc & 0x40000000)
    const start = (fc & 0x3fffffff)/(compact ? 2 : 1)
    const stop = start+(next-cp)*(compact ? 1 : 2)
    check(cp===text.length && next>=cp && stop<=bytes.length)
    text+=(compact ? decoder : utf16).decode(bytes.subarray(start,stop))
  }
  // Omit field instructions, retain their displayed result.
  let visible='', hidden=0
  for (const c of text) {
    if (c==='\x13') hidden++
    else if (c==='\x14'||c==='\x15') hidden=Math.max(0,hidden-1)
    else if (!hidden) visible+=c
  }
  return {pages:[clean(visible)],partial:chars>maxChars}
}

// Walk the newest persist directory first, resolving only the active slide list.
function powerpoint(stream:Stream) {
  const bytes=stream('PowerPoint Document'), data=view(bytes)
  const u32=(pos:number)=>data.getUint32(pos,true)
  const u16=(pos:number)=>data.getUint16(pos,true)
  function record(pos:number,end=bytes.length) {
    const stop=pos+8+u32(pos+4)
    check(stop<=end)
    return {type:u16(pos+2),flags:u16(pos),start:pos+8,stop}
  }
  function *children(parent:ReturnType<typeof record>) {
    for(let pos=parent.start;pos<parent.stop;) {
      const item=record(pos,parent.stop)
      yield item
      pos=item.stop
    }
  }
  const user=view(stream('Current User'))
  check(user.getUint32(12,true)===0xe391c05f)
  let edit=user.getUint32(16,true),doc=0
  const directory=new Map<number,number>()
  for(let i=0;edit && i<256;i++) {
    const revision=record(edit)
    check(revision.type===4085)
    if(!i) doc=u32(revision.start+16)
    const persist=record(u32(revision.start+12))
    check(persist.type===6002 || persist.type===6001)
    for(let p=persist.start;p<persist.stop;) {
      const entry=u32(p)
      p+=4
      for(let id=entry&0xfffff,n=entry>>>20;n;n--,id++,p+=4) {
        check(p+4<=persist.stop && directory.size<100_000)
        if(!directory.has(id))directory.set(id,u32(p))
      }
    }
    edit=u32(revision.start+8)
  }
  function resolve(id:number) {
    const offset=directory.get(id)
    if(offset===undefined) throw new Error('No object')
    return record(offset)
  }
  const root=resolve(doc)
  const pages:string[]=[]
  let total=0,partial=false
  function extract(item:ReturnType<typeof record>,depth=0):string {
    if(total>=maxChars) { partial=true; return '' }
    if(item.type===4000 || item.type===4008) {
      const wide=item.type===4000
      const end=Math.min(item.stop,item.start+(maxChars-total)*(wide?2:1))
      if(end<item.stop)partial=true
      const slice=bytes.subarray(item.start,end)
      let text=''
      if(wide)text=utf16.decode(slice)
      else for(const b of slice) text+=String.fromCharCode(b)
      total+=text.length
      return clean(text)+'\n'
    }
    let text=''
    // OfficeArtClientTextbox holds PPT records despite its non-container flag.
    if(depth<24 && ((item.flags&15)===15 || item.type===0xf00d)) {
      for(const child of children(item))text+=extract(child,depth+1)
    }
    return text
  }
  for(const list of children(root)) {
    if(list.type!==4080 || list.flags>>>4!==0)continue
    let slide=0,outline=''
    function finish() {
      if(!slide)return
      const shapes=extract(resolve(slide)).trim()
      pages.push([outline.trim(),shapes].filter(Boolean).join('\n'))
    }
    for(const atom of children(list)) {
      if(atom.type===1011) {
        finish()
        if(pages.length>=150 || total>=maxChars)return {pages,partial:true}
        slide=u32(atom.start)
        outline=''
      } else outline+=extract(atom)
    }
    finish()
    break
  }
  return {pages,partial}
}

const ignored = new Set('fonttbl colortbl stylesheet info pict object fldinst header footer headerl headerr footerl footerr listtable listoverridetable generator datastore filetbl revtbl xmlnstbl'.split(' '))
const symbols=new Map(Object.entries({par:'\n',line:'\n',row:'\n',cell:'\t',tab:'\t',emdash:'—',endash:'–',bullet:'•',ldblquote:'“',rdblquote:'”',lquote:'‘',rquote:'’','~':' ','\\':'\\','{':'{','}':'}'}))
function richText(bytes:Uint8Array) {
  let state={skip:false,uc:1,hidden:false},fallback=0,text=''
  const stack:typeof state[]=[]
  let decoder=new TextDecoder('windows-1252')
  let p=0
  while(p<bytes.length && text.length<maxChars) {
    const c=bytes[p++]
    if(c===123) {
      check(stack.length<256)
      stack.push(state)
      state={...state}
      fallback=0
    } else if(c===125) {
      check(stack.length>0)
      state=stack.pop()!
      fallback=0
    } else if(c===92) {
      const begin=p
      while((bytes[p]>=65 && bytes[p]<=90)||(bytes[p]>=97 && bytes[p]<=122))p++
      if(p===begin)p++
      check(p-begin<=64)
      const key=String.fromCharCode(...bytes.subarray(begin,p))
      const arg=p
      const word=/^[a-z]/i.test(key)
      if(word && bytes[p]===45)p++
      while(word && bytes[p]>=48 && bytes[p]<=57)p++
      const hasValue=p>arg
      check(p-arg<=11)
      const value=Number(String.fromCharCode(...bytes.subarray(arg,p)))
      if(bytes[p]===32 && word)p++
      if(key==='bin') { check(value>=0); p+=value; continue }
      if(key==='*'||ignored.has(key))state.skip=true
      if(state.skip)continue
      if(key==='ansicpg')decoder=new TextDecoder('windows-'+value)
      if(key==='uc')state.uc=Math.min(32,Math.max(0,value))
      if(key==='v')state.hidden=!hasValue || value!==0
      if(key==='plain')state.hidden=false
      if(state.hidden)continue
      if(key==='u') { text+=String.fromCharCode(value);fallback=state.uc }
      else if(key==="'") {
        const code=parseInt(String.fromCharCode(bytes[p],bytes[p+1]),16)
        p+=2
        if(fallback)fallback--
        else text+=decoder.decode(Uint8Array.of(code))
      } else if(symbols.has(key)) {
        if(fallback)fallback--
        else text+=symbols.get(key)
      }
    } else if(!state.skip && !state.hidden && c!==10 && c!==13) {
      if(fallback)fallback--
      else text+=c<128 ? String.fromCharCode(c) : decoder.decode(bytes.subarray(p-1,p))
    }
  }
  return {pages:[clean(text)],partial:p<bytes.length}
}

async function parse(file:File) {
  check(file.size<=32*1024*1024)
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(String.fromCharCode(...bytes.subarray(0,5))==='{\\rtf')return richText(bytes)
  check(view(bytes).getUint32(0)===0xd0cf11e0 && view(bytes).getUint32(4)===0xa1b11ae1)
  const compound=CFB.read(bytes,{type:'array'})
  const stream:Stream=name=>{
    const entry=CFB.find(compound,'/'+name)
    if(!entry?.content)throw new Error('No stream')
    return new Uint8Array(entry.content)
  }
  return /\.ppt$/i.test(file.name)?powerpoint(stream):word(stream)
}
self.onmessage=async ({data}:{data:File})=>{
  try {
    const result=await parse(data)
    self.postMessage(result.pages.some(Boolean)?result:null)
  } catch { self.postMessage(null) }
}

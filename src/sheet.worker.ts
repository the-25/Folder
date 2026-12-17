import {read,utils,type WorkBook} from 'xlsx'

export type SheetResult = {error:'limit'|'invalid'} | {
  names:string[], index:number, columns:string[], firstRow:number, rows:string[][], limited:boolean
}

const maxRows=300, maxColumns=48, maxSheets=64, maxText=512_000
const MiB=1024*1024
let book:WorkBook
let names:string[]

// Reject large Office containers before asking the workbook parser to expand them.
function fitsArchive(bytes:Uint8Array) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  for(let end=bytes.length-22;end>=Math.max(0,bytes.length-65557);end--){
    if(view.getUint32(end,true)!==0x06054b50 || end+22+view.getUint16(end+20,true)!==bytes.length)continue
    let offset=view.getUint32(end+16,true), size=0
    const count=view.getUint16(end+10,true)
    if(count>4096)return false
    for(let i=0;i<count;i++){
      if(offset+46>end || view.getUint32(offset,true)!==0x02014b50)return false
      size+=view.getUint32(offset+24,true)
      if(size>48*MiB)return false
      offset+=46+view.getUint16(offset+28,true)+view.getUint16(offset+30,true)+view.getUint16(offset+32,true)
    }
    return offset===end
  }
  return false
}

function decodeText(bytes:Uint8Array) {
  if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le').decode(bytes)
  if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes) }
  catch { return new TextDecoder('windows-1251').decode(bytes) }
}

function preview(index:number):SheetResult {
  const sheet=book.Sheets[names[index]]
  const ref=sheet['!ref']
  const range=ref ? utils.decode_range(ref) : {s:{r:0,c:0},e:{r:-1,c:-1}}
  const {s,e}=range
  if(ref && (![s.c,s.r,e.c,e.r].every(Number.isSafeInteger) || s.c<0 || s.r<0 || e.c>16383 || e.r>1048575))
    return {error:'invalid'}
  const columns:string[]=[], rows:string[][]=[]
  let limited=!!sheet['!fullref'] || e.r-s.r>=maxRows || e.c-s.c>=maxColumns
  let remaining=maxText
  for(let c=s.c;c<=Math.min(e.c,s.c+maxColumns-1);c++)columns.push(utils.encode_col(c))
  for(let r=s.r;r<=Math.min(e.r,s.r+maxRows-1);r++){
    const row:string[]=[]
    for(const col of columns){
      const cell=sheet[col+(r+1)]
      // Cached display values only. Formulas without cached values are shown as plain text.
      const value=String(cell?.w ?? cell?.v ?? (cell?.f ? '='+cell.f : ''))
      const length=Math.min(2048,remaining)
      if(value.length>length)limited=true
      row.push(value.length>length ? value.slice(0,length)+'…' : value)
      remaining-=Math.min(value.length,length)
    }
    rows.push(row)
    if(remaining<=0){limited=true;break}
  }
  return {names,index,columns,firstRow:s.r+1,rows,limited}
}

async function processSheet(data:File|number):Promise<SheetResult> {
  if(typeof data==='number')return preview(data)
  const text=/\.(csv|tsv)$/i.test(data.name)
  if(data.size>(text?4:16)*MiB)return {error:'limit'}
  const bytes=new Uint8Array(await data.arrayBuffer())
  if(!text && bytes[0]===80 && bytes[1]===75 && !fitsArchive(bytes))return {error:'limit'}
  const options={sheetRows:maxRows+1,cellHTML:false,cellText:true,bookVBA:false,raw:true}
  book=text ? read(decodeText(bytes),{...options,type:'string',FS:/\.tsv$/i.test(data.name)?'\t':undefined}) :
    read(bytes,{...options,type:'array'})
  names=book.SheetNames.filter((_,i)=>!book.Workbook?.Sheets?.[i]?.Hidden)
  if(!names.length)return {error:'invalid'}
  if(names.length>maxSheets)return {error:'limit'}
  return preview(0)
}

self.onmessage=({data}:MessageEvent<File|number>)=>{
  void processSheet(data).then(result=>self.postMessage(result)).catch(()=>self.postMessage({error:'invalid'}))
}

// Pure, bounded teaching models. No system calls, devices, or arbitrary execution.
export type Fd = 3 | 4 | 5
export type FdState = { fds: Partial<Record<Fd, number>>; offsets: Record<number, number>; next: number; event: string }
export const fdInitial = (): FdState => ({ fds: {}, offsets: {}, next: 1, event: '—' })
export type FdAction = { type: 'open' | 'dup' | 'read' | 'close'; fd: Fd }
export const fileData = 'ABCD'
export function fdStep(s: FdState, a: FdAction): FdState {
  const fds = { ...s.fds }, offsets = { ...s.offsets }, n = s.next
  const fail = (event: string) => ({ ...s, event })
  if (a.type === 'open') {
    if (fds[a.fd] !== undefined) return fail('slot occupied (model)')
    fds[a.fd] = n
    return { fds, offsets: { ...offsets, [n]: 0 }, next: n+1, event: 'fd '+a.fd+' → OFD '+n+'; offset=0' }
  }
  if (a.type === 'dup') {
    if (fds[3] === undefined) return fail('EBADF')
    if (fds[a.fd] !== undefined) return fail('slot occupied (model)')
    fds[a.fd] = fds[3]
    return { ...s, fds, event: 'fd '+a.fd+' → OFD '+fds[3]+' (shared)' }
  }
  const ofd = fds[a.fd]
  if (ofd === undefined) return fail('EBADF')
  if (a.type === 'read') {
    const i = offsets[ofd]
    if (i >= fileData.length) return fail('read('+a.fd+') = 0 (EOF)')
    offsets[ofd]++
    return { ...s, offsets, event: 'read('+a.fd+') = 1; "'+fileData[i]+'"; f_pos='+offsets[ofd] }
  }
  delete fds[a.fd]
  if (!Object.values(fds).includes(ofd)) delete offsets[ofd]
  return { ...s, fds, offsets, event: 'close('+a.fd+') = 0' }
}

export type Ring = { slots: (number | null)[]; head: number; used: number; next: number; event: string }
export const ringInitial = (): Ring => ({ slots:[null,null,null,null,null,null,1,2], head:6, used:2, next:3, event:'—' })
export const tailOf = (s: Ring) => (s.head+s.used)%s.slots.length
export function ringStep(s: Ring, action: 'enqueue' | 'dequeue'): Ring {
  const slots = [...s.slots], cap = slots.length
  if (action === 'enqueue') {
    if (s.used === cap) return {...s,event:'FULL — no write'}
    const tail = tailOf(s)
    slots[tail] = s.next
    return {...s, slots, used:s.used+1, next:s.next+1,event:'enqueue '+s.next+' @ slot '+tail}
  }
  if (!s.used) return {...s,event:'EMPTY — no read'}
  const value = slots[s.head]
  slots[s.head] = null
  return {...s,slots,head:(s.head+1)%cap,used:s.used-1,event:'dequeue '+value+' @ slot '+s.head}
}
export function logicalRing(s: Ring) {
  return Array.from({length:s.used}, (_,i)=>s.slots[(s.head+i)%s.slots.length])
}
export const hex = (n:number, digits=2) => '0x'+n.toString(16).toUpperCase().padStart(digits,'0')
export function maskStep(word:number, bit:number, action:'set'|'clear'|'toggle'|'test') {
  const mask = 1<<bit
  return {mask, value: action==='set' ? word|mask : action==='clear' ? word&~mask : action==='toggle' ? word^mask : word, set: (word&mask)!==0 }
}

export const pageSize = 4096
export const mapping: Record<number, number> = { 1: 7, 2: 4, 4: 9 }
export function translateAddress(va:number) {
  const vpn=Math.floor(va/pageSize), offset=va%pageSize, pfn=mapping[vpn]
  return {vpn,offset,pfn,physical:pfn===undefined?null:pfn*pageSize+offset}
}

// T11 vchar write assumes O_APPEND disabled, valid nonnegative offset, lock acquired.
export function vcharWrite(pos:number, count:number, residual:number) {
  const cap=256, requested=Math.min(count, Math.max(0,cap-pos))
  if(count===0) return {requested:0,copied:0,pos,result:'0'}
  if(pos>=cap) return {requested:0,copied:0,pos,result:'-ENOSPC'}
  const copied=requested-Math.min(requested,Math.max(0,residual))
  return {requested,copied,pos:pos+copied,result:copied?String(copied):'-EFAULT'}
}

// Idealized synthetic raw trace; settle on timers at the end of a stable window.
export const bounceTrace = [{t:10,v:1},{t:14,v:0},{t:19,v:1},{t:23,v:0},{t:27,v:1},{t:90,v:0},{t:94,v:1},{t:100,v:0}]
export function debounceAt(now:number, windowMs:number) {
  let stable=0, raw=0, since=0
  const accepted:{t:number;v:number}[]=[]
  const settle=(time:number)=>{
    if(raw!==stable && since+windowMs<=time) {
      stable=raw;accepted.push({t:since+windowMs,v:stable})
    }
  }
  for(const edge of bounceTrace){
    if(edge.t>now)break
    settle(edge.t)
    raw=edge.v; since=edge.t
  }
  settle(now)
  return {stable,raw,since,accepted,pending:stable!==raw}
}
export function pwmTiming(periodUs:number,duty:number) {
  return {hz:1_000_000/periodUs, high:periodUs*duty/100, low:periodUs*(100-duty)/100}
}

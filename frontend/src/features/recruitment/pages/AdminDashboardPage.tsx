import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, BarChart3, Check, ChevronLeft, ChevronRight, Code2, Download, FileJson, LogOut, Menu, Moon, Pencil, Plus, Search, Sun, Mail, ClipboardList, Trash2, Settings, Shield, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { getRecruitmentRole, type RecruitmentRole } from '../lib/auth'
import { Analytics, Audit, Kpis, ProfileLink, StudentDrawer, StudentModal } from '../nexus/Views'
import { sections, verticals, profiles, completeness, csv, download, validate, clean, type Student, type Details } from '../nexus/model'
import '../nexus/nexus.css'

type View = 'roster' | 'analytics' | 'audit' | 'directory' | 'settings'
type Round = 2 | 3

type Prefs = { glow:'subtle'|'medium'|'high'; density:'comfortable'|'compact'; theme:'dark'|'light' }
const defaults: Prefs = { glow:'medium', density:'comfortable', theme:'dark' }
function readPrefs(): Prefs {
  try {
    const p=JSON.parse(localStorage.getItem('vision-nexus-preferences')||'{}')
    return { glow:['subtle','medium','high'].includes(p.glow)?p.glow:defaults.glow, density:['comfortable','compact'].includes(p.density)?p.density:defaults.density, theme:p.theme==='light'?'light':'dark' }
  } catch { return defaults }
}
const navItems = [
  {id:'roster', label:'Admin', icon:Users},
  {id:'analytics', label:'Analytics', icon:BarChart3},
  {id:'audit', label:'Profiles audit', icon:Code2},
  {id:'directory', label:'Team directory', icon:Users},
  {id:'settings', label:'Settings & data', icon:Settings},
] as const
const optionalFilters=['Any','All 4 Provided','Has Resume','Missing Resume','Has Coding ID','All 3 Coding IDs','None Provided']
const decisionFilters=[
  {value:'2-selected',label:'Selected in Round 2'}, {value:'2-rejected',label:'Rejected in Round 2'},
  {value:'2-pending',label:'Pending in Round 2'}, {value:'3-selected',label:'Selected in Round 3'},
  {value:'3-rejected',label:'Rejected in Round 3'}, {value:'3-pending',label:'Pending in Round 3'},
]
const titles: Record<View,string> = {roster:'Admin',analytics:'Analytics',audit:'Optional profiles audit',directory:'Team directory',settings:'Settings & data'}

function ThemeSwitch({theme, onChange}: {theme:Prefs['theme']; onChange:(theme:Prefs['theme'])=>void}) {
  return <div className="nx-theme-switch" role="group" aria-label="Dashboard theme">
    <button type="button" aria-pressed={theme==='light'} onClick={()=>onChange('light')}><Sun size={16}/> Light</button>
    <button type="button" aria-pressed={theme==='dark'} onClick={()=>onChange('dark')}><Moon size={16}/> Dark</button>
  </div>
}

export default function AdminDashboardPage() {
  const navigate=useNavigate()
  const [ready,setReady]=useState(false),[allowed,setAllowed]=useState(false),[email,setEmail]=useState(''),[role,setRole]=useState<RecruitmentRole|null>(null)
  const [rows,setRows]=useState<Student[]>([]),[error,setError]=useState('')
  const [view,setView]=useState<View>('roster'),[menu,setMenu]=useState(false)
  const [prefs,setPrefs]=useState<Prefs>(readPrefs)
  const [query,setQuery]=useState(''),[search,setSearch]=useState('')
  const [branch,setBranch]=useState(''),[section,setSection]=useState(''),[vertical,setVertical]=useState(''),[optional,setOptional]=useState('Any')
  const [decisionFilter,setDecisionFilter]=useState('')
  const [sort,setSort]=useState<keyof Student>('created_at'),[asc,setAsc]=useState(false)
  const [page,setPage]=useState(1),[size,setSize]=useState(12),[selected,setSelected]=useState<Set<string>>(new Set())
  const [marksStudent,setMarksStudent]=useState<Student|null>(null)
  const [marksRound,setMarksRound]=useState<Round>(2)
  const [mailOpen,setMailOpen]=useState(false),[mailSubject,setMailSubject]=useState(''),[mailBody,setMailBody]=useState('')
  const [mailBatch,setMailBatch]=useState(0)
  const [mailRound,setMailRound]=useState<Round>(2)
  const [mailMode,setMailMode]=useState<'round'|'manual'>('round')
  const [mailIds,setMailIds]=useState<Set<string>>(new Set())
  const [drawer,setDrawer]=useState<Student|null>(null),[modal,setModal]=useState<Student|null|undefined>(undefined)
  const [confirm,setConfirm]=useState<{title:string; message:string; action:()=>void}|null>(null)
  const [busy,setBusy]=useState(false),[toast,setToast]=useState('')
  const searchRef=useRef<HTMLInputElement>(null), toastTimer=useRef<number>(0)
  const notify=useCallback((message:string)=>{setToast(message);window.clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setToast(''),3500)},[])
  const canManage=role==='admin'||role==='superadmin'
  useEffect(()=>()=>window.clearTimeout(toastTimer.current),[])
  useEffect(()=>{const timer=window.setTimeout(()=>{setSearch(query.trim().toLowerCase());setPage(1)},250);return()=>window.clearTimeout(timer)},[query])
  useEffect(()=>{try{localStorage.setItem('vision-nexus-preferences',JSON.stringify(prefs))}catch{/* preferences remain in memory */}},[prefs])
  useEffect(()=>{
    let active=true
    async function load() {
      try {
        if(!supabase) throw Error('Supabase is not configured')
        const {data:{session},error:se}=await supabase.auth.getSession()
        if(se) throw se
        if(!session){if(active)setReady(true);return}
        if(active)setEmail(session.user.email??'')
        const accountRole=await getRecruitmentRole(session.user.id)
        if(!accountRole){if(active){setError('This account has no recruitment role.');setReady(true)}return}
        const all:Student[]=[]
        for(let offset=0;;offset+=1000){
          const {data,error:re}=await supabase.from('recruitment_applications').select('*').order('created_at',{ascending:false}).order('id').range(offset,offset+999)
          if(re)throw re
          const batch=(data??[]) as Student[]
          all.push(...batch)
          if(batch.length<1000)break
        }
        if(active){setRows(all);setRole(accountRole);setAllowed(true);setReady(true)}
      }catch(e){if(active){setError(e instanceof Error?e.message:'Could not load applications');setReady(true)}}
    }
    void load();return()=>{active=false}
  },[])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        if(confirm){if(!busy)setConfirm(null)}
        else if(mailOpen){if(!busy)setMailOpen(false)}
        else if(marksStudent){if(!busy)setMarksStudent(null)}
        else if(modal!==undefined){if(!busy)setModal(undefined)}
        else if(drawer)setDrawer(null)
        else setMenu(false)
      } else if(e.key==='/'&&view==='roster'&&!drawer&&modal===undefined&&!confirm&&!['INPUT','SELECT','TEXTAREA'].includes((document.activeElement as HTMLElement)?.tagName)){
        e.preventDefault();searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  },[view,drawer,modal,confirm,busy,mailOpen,marksStudent])
  useEffect(()=>{
    if(!drawer&&modal===undefined&&!confirm&&!mailOpen&&!marksStudent)return
    const previous=document.activeElement as HTMLElement|null
    const dialogs=document.querySelectorAll<HTMLElement>('.nx-app [role="dialog"], .nx-app [role="alertdialog"]')
    const dialog=dialogs[dialogs.length-1]
    const focusable=()=>Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]')??[])
    focusable()[0]?.focus()
    const trap=(e:KeyboardEvent)=>{
      if(e.key!=='Tab')return
      const items=focusable(), first=items[0], last=items[items.length-1]
      if(!first){e.preventDefault();return}
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
    }
    window.addEventListener('keydown',trap)
    return()=>{window.removeEventListener('keydown',trap);previous?.focus()}
  },[drawer,modal,confirm,mailOpen,marksStudent])
  const filtered=useMemo(()=>{
    const list=rows.filter(s=>{
      const match=!search||[s.full_name,s.email,s.contact,s.scholar_number,s.branch,s.section,s.vertical,s.leetcode,s.codechef,s.codeforces].some(v=>v?.toLowerCase().includes(search))
      const coding=profiles.slice(1).filter(k=>Boolean(s[k]?.trim())).length, n=completeness(s)
      const opt=optional==='Any'||(optional==='All 4 Provided'&&n===4)||(optional==='Has Resume'&&Boolean(s.resume?.trim()))||(optional==='Missing Resume'&&!s.resume?.trim())||(optional==='Has Coding ID'&&coding>0)||(optional==='All 3 Coding IDs'&&coding===3)||(optional==='None Provided'&&n===0)
      const decisionMatch=!decisionFilter||(
        decisionFilter.startsWith('2-')
          ? (s.round_2_status??'pending')===decisionFilter.slice(2)
          : (s.round_3_status??'pending')===decisionFilter.slice(2)
      )
      return match&&(!branch||s.branch===branch)&&(!section||s.section===section)&&(!vertical||s.vertical===vertical)&&opt&&decisionMatch
    })
    return list.sort((a,b)=>{
      if(sort==='round_2_marks'||sort==='round_3_marks'){
        const x=a[sort], y=b[sort]
        if(x==null&&y==null)return a.full_name.localeCompare(b.full_name)
        if(x==null)return 1
        if(y==null)return -1
        return Number(y)-Number(x)||a.full_name.localeCompare(b.full_name)
      }
      return String(a[sort]??'').localeCompare(String(b[sort]??''),undefined,{numeric:true})*(asc?1:-1)
    })
  },[rows,search,branch,section,vertical,optional,decisionFilter,sort,asc])
  const pages=Math.max(1,Math.ceil(filtered.length/size)), current=Math.min(page,pages)
  const visible=filtered.slice((current-1)*size,current*size)
  const selectedRows=rows.filter(s=>selected.has(s.id))
  const reset=()=>{setQuery('');setSearch('');setBranch('');setSection('');setVertical('');setOptional('Any');setDecisionFilter('');setPage(1)}
  const toggle=(id:string)=>setSelected(p=>{const n=new Set(p);if(n.has(id))n.delete(id);else n.add(id);return n})
  const allVisible=visible.length>0&&visible.every(s=>selected.has(s.id))
  const sortBy=(k:keyof Student)=>{if(sort===k)setAsc(!asc);else{setSort(k);setAsc(true)}setPage(1)}
  const exportCsv=(list:Student[])=>{if(!role)return;download('vision-students.csv',csv(list),'text/csv;charset=utf-8');notify('CSV exported')}
  const copyEmails=async()=>{if(!canManage)return;try{await navigator.clipboard.writeText(selectedRows.map(s=>s.email).join(', '));notify('Emails copied')}catch{notify('Could not copy emails')}}
  async function updateReview(id:string, patch:Partial<Student>) {
    if(!supabase||(!canManage&&role!=='moderator'))return
    if(role==='moderator'&&Object.keys(patch).some(field=>!['round_2_marks','round_2_admin_email','round_2_status'].includes(field))){
      notify('Moderators can only update Round 2 marks and decisions.')
      return
    }
    setBusy(true)
    try {
      const {data,error:e}=await supabase.from('recruitment_applications').update(patch).eq('id',id).select('*').single()
      if(e)throw e
      setRows(p=>p.map(s=>s.id===id?data as Student:s))
      setMarksStudent(null);setConfirm(null);notify('Review updated')
    } catch(e) { notify(typeof e==='object'&&e&&'message' in e?String(e.message):'Could not update review') }
    finally {setBusy(false)}
  }
  function saveMarks(s:Student, round:Round, value:string, status:'pending'|'selected'|'rejected') {
    if(role==='moderator'&&round!==2){notify('Moderators can only update Round 2 marks.');return}
    const n=value.trim()===''?null:Number(value)
    const previous=round===2?s.round_2_marks:s.round_3_marks
    if(previous!=null&&n===null){notify('An existing mark cannot be cleared.');return}
    if(n!==null&&(!Number.isFinite(n)||n<0)){notify('Enter nonnegative marks');return}
    if(status!=='pending'&&n===null){notify('Add marks before selecting or rejecting this student.');return}
    const field=round===2?'round_2_marks':'round_3_marks'
    const admin=round===2?'round_2_admin_email':'round_3_admin_email'
    const decision=round===2?'round_2_status':'round_3_status'
    const patch:Partial<Student>={}
    if(n!==(s[field]??null)){
      if(!email){notify('Admin email is unavailable');return}
      patch[field]=n;patch[admin]=n===null?null:email
    }
    if((canManage||(role==='moderator'&&round===2))&&status!==(s[decision]??'pending')){
      patch[decision]=status
      if(round===3)patch.selection_status=status
    }
    if(!Object.keys(patch).length){setMarksStudent(null);return}
    void updateReview(s.id,patch)
  }
  const roundSelected=(round:Round)=>rows.filter(s=>(round===2?s.round_2_status:s.round_3_status)==='selected')
  const eligible=mailMode==='manual'?rows.filter(s=>selected.has(s.id)):roundSelected(mailRound)
  const recipients=eligible.filter(s=>mailIds.has(s.id))
  const validEmail=(email:string)=>/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email.trim())
  const invalidRecipients=recipients.filter(s=>!validEmail(s.email??''))
  const addresses=[...new Set(recipients.filter(s=>validEmail(s.email??'')).map(s=>s.email.trim().toLowerCase()))]
  function chooseMailRound(round:Round){setMailRound(round);setMailIds(new Set(roundSelected(round).map(s=>s.id)));setMailBatch(0)}
  function openBulkMail(){if(!canManage)return;setMailMode('manual');setMailSubject('');setMailBody('');setMailBatch(0);setMailIds(new Set(selected));setMailOpen(true)}
  function toggleMailId(id:string){setMailIds(p=>{const next=new Set(p);if(next.has(id))next.delete(id);else next.add(id);return next});setMailBatch(0)}
  function mailLink(list:string[]){return 'mailto:?bcc='+encodeURIComponent(list.join(','))+'&subject='+encodeURIComponent(mailSubject.trim())+'&body='+encodeURIComponent(mailBody.trim())}
  function composeMail() {
    if(!addresses.length||invalidRecipients.length||!mailSubject.trim()||!mailBody.trim())return
    const batches:string[][]=[]
    for(const address of addresses){
      const last=batches.length-1
      if(last<0||mailLink([...batches[last],address]).length>1800)batches.push([address])
      else batches[last].push(address)
    }
    if(batches.some(batch=>mailLink(batch).length>1800)){notify('Shorten the subject or message to open an email draft.');return}
    const index=Math.min(mailBatch,batches.length-1)
    window.location.href=mailLink(batches[index])
    if(index+1>=batches.length){setMailOpen(false);notify('Email draft opened in your mail app')}
    else{setMailBatch(index+1);notify('Draft opened. Open the next recipient batch when ready.')}
  }
  async function save(d:Details) {
    if(!supabase||!canManage)return
    setBusy(true)
    try{
      const result=modal
        ? await supabase.from('recruitment_applications').update(clean(d)).eq('id',modal.id).select('*').single()
        : await supabase.from('recruitment_applications').insert(clean(d)).select('*').single()
      if(result.error)throw result.error
      const saved=result.data as Student
      setRows(p=>modal?p.map(s=>s.id===saved.id?saved:s):[saved,...p])
      setModal(undefined);setDrawer(null);notify(modal?'Student updated':'Student added')
    }catch(e){notify(typeof e==='object'&&e&&'message' in e?String(e.message):'Could not save student')}
    finally{setBusy(false)}
  }
  function askDelete(ids:string[]) {
    setConfirm({title:'Delete student records?',message:'Permanently remove '+ids.length+' record(s)? This cannot be undone.',action:()=>{void remove(ids)}})
  }
  async function remove(ids:string[]){
    if(!supabase||!canManage)return
    setBusy(true)
    try{
      const {error:e}=await supabase.from('recruitment_applications').delete().in('id',ids)
      if(e)throw e
      setRows(p=>p.filter(s=>!ids.includes(s.id)));setSelected(p=>new Set([...p].filter(id=>!ids.includes(id))))
      setDrawer(null);setConfirm(null);notify('Student records deleted')
    }catch(e){notify(typeof e==='object'&&e&&'message' in e?String(e.message):'Could not delete records')}
    finally{setBusy(false)}
  }
  async function importJson(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value='';if(!file||!supabase||!canManage)return
    try{
      const data:unknown=JSON.parse(await file.text())
      if(!Array.isArray(data)||!data.length)throw Error('Expected a nonempty array of students.')
      const imported:Details[]=[]
      const existing=[...rows]
      for(const item of data){
        if(!item||typeof item!=='object')throw Error('Invalid student record.')
        const d:Details={full_name:String(item.full_name??''),email:String(item.email??''),contact:String(item.contact??''),scholar_number:String(item.scholar_number??''),branch:String(item.branch??''),section:String(item.section??''),vertical:String(item.vertical??''),resume:String(item.resume??''),leetcode:String(item.leetcode??''),codechef:String(item.codechef??''),codeforces:String(item.codeforces??'')}
        if(Object.keys(validate(d,existing)).length)throw Error('Invalid or duplicate scholar number: '+d.scholar_number)
        imported.push(clean(d));existing.push({...d,id:'import-'+imported.length,application_code:'',created_at:''})
      }
      setConfirm({title:'Import students?',message:'Add '+imported.length+' records to the database?',action:()=>{void (async()=>{
        setBusy(true)
        try{const {data:added,error:err}=await supabase!.from('recruitment_applications').insert(imported).select('*');if(err)throw err;setRows(p=>[...(added as Student[]),...p]);setConfirm(null);notify('Imported '+imported.length+' students')}
        catch(err){notify(typeof err==='object'&&err&&'message' in err?String(err.message):'Import failed')}finally{setBusy(false)}
      })()}})
    }catch(err){notify(err instanceof Error?err.message:'Invalid JSON backup')}
  }
  if(!ready)return <main className="recruit-admin"><p role="status" className="recruit-admin-message">Loading registered students…</p></main>
  if(!allowed)return <main className="recruit-admin"><section className="recruit-admin-message"><h1>Admin access</h1><p role="alert">{error||'Please sign in.'}</p><button onClick={()=>navigate('/recruitment/admin/login')}>Back to log in</button></section></main>
  const chips=[['Search',query,()=>setQuery('')],['Branch',branch,()=>setBranch('')],['Section',section,()=>setSection('')],['Vertical',vertical,()=>setVertical('')],['Optional',optional==='Any'?'':optional,()=>setOptional('Any')],['Select',decisionFilters.find(f=>f.value===decisionFilter)?.label??'',()=>setDecisionFilter('')]] as const
  const roleLabel=role==='superadmin'?'Superadmin':role==='moderator'?'Moderator':'Admin'
  const reviewRounds:Round[]=canManage?[2,3]:[2]
  return <main className={'nx-app nx-glow-'+prefs.glow+' nx-density-'+prefs.density+' nx-theme-'+prefs.theme}>
    <div className="nx-backdrop" aria-hidden="true"/>
    {menu&&<button className="nx-menu-shade" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
    <aside className={'nx-sidebar '+(menu?'open':'')}>
      <div className="nx-brand"><span><Shield size={23}/></span><div><strong>{roleLabel}</strong><small>VISION CSE / DIRECTORY</small></div><button className="nx-close-menu" onClick={()=>setMenu(false)} aria-label="Close navigation"><X size={18}/></button></div>
      <div className="nx-nav-label">Workspace</div>
      <nav>{navItems.map(({id,label,icon:Icon})=><button key={id} className={view===id?'active':''} onClick={()=>{setView(id);setMenu(false)}}><Icon size={18}/>{label}{id==='roster'&&<small>{rows.length}</small>}</button>)}</nav>
      <div className="nx-sidebar-foot"><div className="nx-status"><i/> DIRECTORY ONLINE</div><div className="nx-account"><span>{(email[0]||'A').toUpperCase()}</span><div><strong>{roleLabel}</strong><small>{email}</small></div></div></div>
    </aside>
    <div className="nx-main">
      <header className="nx-topbar"><div><button className="nx-menu-toggle" onClick={()=>setMenu(true)} aria-label="Open navigation"><Menu size={20}/></button><div><small>VISION CSE / RECRUITMENT</small><h1>{titles[view]}</h1></div></div>
      <div className="nx-top-actions"><ThemeSwitch theme={prefs.theme} onChange={theme=>setPrefs(p=>({...p,theme}))}/><button onClick={()=>exportCsv(view==='roster'?filtered:rows)}><Download size={16}/> Export CSV</button>{canManage&&<button className="nx-primary" onClick={()=>setModal(null)}><Plus size={16}/> Add student</button>}<button onClick={async()=>{await supabase?.auth.signOut();navigate('/recruitment/admin/login')}} aria-label="Log out"><LogOut size={16}/></button></div></header>
      <div className="nx-content">
        {view==='roster'&&<>
          <Kpis rows={rows}/>
          <section className="nx-panel nx-toolbar">
            <div className="nx-toolbar-title"><div><small>DIRECTORY / FILTERS</small><h2>Find students</h2></div><button onClick={reset}>Clear all</button></div>
            <div className="nx-filters">
              <label className="nx-search"><Search size={17}/><input ref={searchRef} placeholder="Search students, IDs, email…" value={query} onChange={e=>setQuery(e.target.value)}/><kbd>/</kbd></label>
              <div className="nx-segments">{['','CSE','MDS'].map(b=><button className={branch===b?'active':''} key={b} onClick={()=>{setBranch(b);setPage(1)}}>{b||'All'}</button>)}</div>
              <label>Section<select value={section} onChange={e=>{setSection(e.target.value);setPage(1)}}><option value="">All sections</option>{sections.map(s=><option key={s}>{s}</option>)}</select></label>
              <label>Vertical<select value={vertical} onChange={e=>{setVertical(e.target.value);setPage(1)}}><option value="">All verticals</option>{verticals.map(s=><option key={s}>{s}</option>)}</select></label>
              <label>Select<select value={decisionFilter} onChange={e=>{setDecisionFilter(e.target.value);setPage(1)}}>
                <option value="">All decisions</option>{decisionFilters.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}
              </select></label>
              <label>Sort by marks<select value={sort==='round_2_marks'||sort==='round_3_marks'?sort:''} onChange={e=>{
                const value=e.target.value
                setSort(value==='round_2_marks'||value==='round_3_marks'?value:'created_at')
                setAsc(false);setPage(1)
              }}><option value="">Default order</option><option value="round_2_marks">Round 2 · Highest first</option><option value="round_3_marks">Round 3 · Highest first</option></select></label>
              <label>Profiles<select value={optional} onChange={e=>{setOptional(e.target.value);setPage(1)}}>{optionalFilters.map(s=><option key={s}>{s}</option>)}</select></label>
            </div>
            {chips.some(c=>c[1])&&<div className="nx-chips">{chips.filter(c=>c[1]).map(([label,value,clear])=><button key={label} onClick={clear}>{label}: {value} <X size={13}/></button>)}</div>}
          </section>
          <section className="nx-panel nx-roster">
            <div className="nx-toolbar-title"><div><small>STUDENT DATABASE</small><h2>Applications <span className="nx-count">{filtered.length}</span></h2></div>
              <button onClick={()=>setPrefs(p=>({...p,density:p.density==='compact'?'comfortable':'compact'}))}>{prefs.density==='compact'?'Compact':'Comfortable'}</button></div>
            {canManage&&selected.size>0&&<div className="nx-bulk"><span>{selected.size} selected</span><button onClick={()=>void copyEmails()}>Copy emails</button><button onClick={openBulkMail}><Mail size={14}/> Send emails</button><button onClick={()=>exportCsv(selectedRows)}>Export selected</button><button className="nx-danger" onClick={()=>askDelete([...selected])}>Delete</button><button onClick={()=>setSelected(new Set())}>Clear</button></div>}
            {filtered.length===0?<p className="nx-empty" role="status">No students match the current filters. <button onClick={reset}>Clear filters</button></p>:<>
            <div className="nx-table-wrap" tabIndex={0} aria-label="Admin applications table"><table><thead><tr>
              {canManage&&<th><input type="checkbox" aria-label="Select visible students" checked={allVisible} onChange={()=>setSelected(p=>{const n=new Set(p);visible.forEach(s=>allVisible?n.delete(s.id):n.add(s.id));return n})}/></th>}
              {([['Student','full_name'],['Scholar no.','scholar_number'],['Contact',null],['Branch / sec','branch'],['Vertical','vertical']] as const).map(([label,k])=><th key={label}>{k?<button onClick={()=>sortBy(k)}>{label} {sort===k?(asc?'↑':'↓'):'↕'}</button>:label}</th>)}
              <th className="nx-review-cell">Round 2</th><th className="nx-review-cell">Round 3</th><th className="nx-review-cell">Final status</th>
              {profiles.map(k=><th key={k}>{k==='leetcode'?'LeetCode':k==='codechef'?'CodeChef':k==='codeforces'?'Codeforces':'Resume'} <sup>*</sup></th>)}<th>Actions</th>
            </tr></thead><tbody>{visible.map(s=><tr key={s.id} onClick={()=>setDrawer(s)}>
              {canManage&&<td onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={'Select '+s.full_name} checked={selected.has(s.id)} onChange={()=>toggle(s.id)}/></td>}
              <td><button className="nx-student" onClick={e=>{e.stopPropagation();setDrawer(s)}}><span>{s.full_name.slice(0,2).toUpperCase()}</span><b>{s.full_name}<small>{completeness(s)}/4 optional</small></b></button></td>
              <td className="nx-mono">{s.scholar_number}</td><td className="nx-contact nx-mono">{s.contact}<small>{s.email}</small></td>
              <td><span className="nx-tag">{s.branch} / {s.section}</span></td><td><span className={'nx-tag nx-v'+verticals.indexOf(s.vertical)}>{s.vertical}</span></td>
              <td className="nx-review-cell"><div className="nx-review-stack"><span>{s.round_2_marks??'—'}</span><span className={'nx-tag nx-status-'+(s.round_2_status??'pending')}>{s.round_2_status??'pending'}</span></div></td>
              <td className="nx-review-cell"><div className="nx-review-stack"><span>{s.round_3_marks??'—'}</span><span className={'nx-tag nx-status-'+(s.round_3_status??'pending')}>{s.round_3_status??'pending'}</span></div></td>
              <td className="nx-review-cell"><div className="nx-review-stack"><span aria-hidden="true" className="nx-review-spacer">—</span><span className={'nx-tag nx-status-'+(s.selection_status??'pending')}>{s.selection_status??'pending'}</span></div></td>
              {profiles.map(k=><td key={k}><ProfileLink field={k} value={s[k]}/></td>)}
              <td onClick={e=>e.stopPropagation()}><div className="nx-row-actions"><button onClick={()=>setDrawer(s)}>View</button>{reviewRounds.map(round=><button key={round} title={'Enter Round '+round+' marks'} onClick={()=>{setMarksRound(round);setMarksStudent(s)}}><ClipboardList size={14}/> Round {round}</button>)}{canManage&&<><button aria-label={'Edit '+s.full_name} title="Edit" onClick={()=>setModal(s)}><Pencil size={14}/></button><button className="nx-danger" aria-label={'Delete '+s.full_name} title="Delete" onClick={()=>askDelete([s.id])}><Trash2 size={14}/></button></>}</div></td>
            </tr>)}</tbody></table></div>
            <footer className="nx-pagination"><span>Showing {(current-1)*size+1}–{Math.min(current*size,filtered.length)} of {filtered.length} · * Optional</span>
              <label>Rows <select value={size} onChange={e=>{setSize(Number(e.target.value));setPage(1)}}>{[8,12,25,50].map(n=><option key={n}>{n}</option>)}</select></label>
              <button disabled={current<=1} onClick={()=>setPage(current-1)} aria-label="Previous page"><ChevronLeft size={16}/></button><span>{current} / {pages}</span><button disabled={current>=pages} onClick={()=>setPage(current+1)} aria-label="Next page"><ChevronRight size={16}/></button></footer></>}
          </section>
        </>}
        {view==='analytics'&&<Analytics rows={rows}/>}
        {view==='audit'&&<Audit rows={rows} onView={setDrawer}/>}
        {view==='directory'&&<TeamDirectory canManage={role==='superadmin'}/>}
        {view==='settings'&&<div className="nx-settings">
          <section className="nx-panel"><h2>Appearance</h2><p>Preferences are saved on this device.</p>
            <h3>Theme</h3><ThemeSwitch theme={prefs.theme} onChange={theme=>setPrefs(p=>({...p,theme}))}/>
            <h3>Glow intensity</h3><div className="nx-segments">{(['subtle','medium','high'] as const).map(g=><button key={g} className={prefs.glow===g?'active':''} onClick={()=>setPrefs(p=>({...p,glow:g}))}>{g}</button>)}</div>
            <h3>Table density</h3><div className="nx-segments">{(['comfortable','compact'] as const).map(d=><button key={d} className={prefs.density===d?'active':''} onClick={()=>setPrefs(p=>({...p,density:d}))}>{d}</button>)}</div>
          </section>
          <section className="nx-panel"><h2>Data management</h2><p>{canManage?'Export records or import a JSON backup as new students.':'Export filtered records.'}</p><div className="nx-data-actions">
            <button onClick={()=>exportCsv(filtered)}><Download size={16}/> Export filtered CSV</button>
            {canManage&&<><button onClick={()=>{download('vision-students.json',JSON.stringify(rows,null,2),'application/json');notify('JSON backup exported')}}><FileJson size={16}/> Export JSON backup</button>
            <label className="nx-upload"><Activity size={16}/> Import JSON<input type="file" accept="application/json,.json" onChange={e=>void importJson(e)}/></label></>}
          </div></section>
        </div>}
      </div>
    </div>
    {marksStudent&&<MarksDialog key={marksStudent.id+'-'+marksRound} student={marksStudent} round={marksRound} busy={busy} canEditDecision={canManage||role==='moderator'} onClose={()=>setMarksStudent(null)} onSave={(m,status)=>saveMarks(marksStudent,marksRound,m,status)}/>}
    {mailOpen&&<div className="nx-overlay"><section className="nx-modal" role="dialog" aria-modal="true" aria-label="Compose email">
      <header><h2>Send emails</h2><button onClick={()=>setMailOpen(false)} aria-label="Close"><X size={18}/></button></header>
      <form onSubmit={e=>{e.preventDefault();composeMail()}}>
        {mailMode==='round'&&<label className="nx-field">Result round<select value={mailRound} onChange={e=>chooseMailRound(Number(e.target.value) as Round)}><option value={2}>Round 2</option><option value={3}>Round 3</option></select></label>}
        <p>{recipients.length} of {eligible.length} selected students chosen · {addresses.length} unique email address(es). BCC recipients.</p>
        <div className="nx-recipient-list">
          <div className="nx-segments"><button type="button" onClick={()=>{setMailIds(new Set(eligible.map(s=>s.id)));setMailBatch(0)}}>Select all</button><button type="button" onClick={()=>{setMailIds(new Set());setMailBatch(0)}}>Clear</button></div>
          {eligible.length?<ul>{eligible.map(s=><li key={s.id}><label><input type="checkbox" checked={mailIds.has(s.id)} onChange={()=>toggleMailId(s.id)}/> <span>{s.full_name} — {s.email||'Missing email'} {!validEmail(s.email??'')&&<strong className="nx-error">Invalid email</strong>}</span></label></li>)}</ul>:<p>{mailMode==='round'?'No students selected in Round '+mailRound+'.':'No students checked.'}</p>}
        </div>
        {invalidRecipients.length>0&&<p className="nx-error" role="alert">Correct the invalid email addresses before continuing.</p>}
        <label className="nx-field">Subject<input required value={mailSubject} onChange={e=>{setMailSubject(e.target.value);setMailBatch(0)}}/></label>
        <label className="nx-field">Message<textarea required rows={7} value={mailBody} onChange={e=>{setMailBody(e.target.value);setMailBatch(0)}}/></label>
        <p>Review and send in your email app. Large recipient lists open in separate drafts.</p>
        <footer><button type="button" onClick={()=>setMailOpen(false)}>Cancel</button><button className="nx-primary" type="submit" disabled={!addresses.length||invalidRecipients.length>0}><Mail size={16}/> {mailBatch?'Open next draft':'Open email draft'}</button></footer>
      </form>
    </section></div>}
    {drawer&&<StudentDrawer student={drawer} onClose={()=>setDrawer(null)} onEdit={canManage?()=>{setModal(drawer);setDrawer(null)}:undefined} onDelete={canManage?()=>askDelete([drawer.id]):undefined} notify={notify}/>}
    {modal!==undefined&&<StudentModal key={modal?.id??'new'} student={modal} rows={rows} busy={busy} onClose={()=>setModal(undefined)} onSave={d=>void save(d)}/>}
    {confirm&&<div className="nx-overlay"><section className="nx-confirm" role="alertdialog" aria-modal="true" aria-label={confirm.title}><h2>{confirm.title}</h2><p>{confirm.message}</p><footer><button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button className="nx-danger" disabled={busy} onClick={confirm.action}><Check size={16}/> Confirm</button></footer></section></div>}
    {toast&&<div className="nx-toast" role="status">{toast}</div>}
  </main>
}

function MarksDialog({student,round,busy,canEditDecision,onClose,onSave}:{student:Student;round:Round;busy:boolean;canEditDecision:boolean;onClose:()=>void;onSave:(m:string,status:'pending'|'selected'|'rejected')=>void}) {
  const score=round===2?student.round_2_marks:student.round_3_marks
  const admin=round===2?student.round_2_admin_email:student.round_3_admin_email
  const decision=round===2?student.round_2_status:student.round_3_status
  const [marks,setMarks]=useState(score==null?'':String(score))
  const [status,setStatus]=useState<'pending'|'selected'|'rejected'>(decision??'pending')
  const hasMarks=marks.trim()!==''&&Number.isFinite(Number(marks))&&Number(marks)>=0
  const clearingMarks=score!=null&&marks.trim()===''
  const needsMarks=status!=='pending'&&!hasMarks
  return <div className="nx-overlay"><section className="nx-modal" role="dialog" aria-modal="true" aria-label={'Round '+round+' review'}>
    <header><h2>Round {round} · {student.full_name}</h2><button disabled={busy} onClick={onClose} aria-label="Close"><X size={18}/></button></header>
    <form onSubmit={e=>{e.preventDefault();onSave(marks,status)}}>
      <label className="nx-field">Round {round} marks<input type="number" min="0" step="any" required={score!=null} value={marks} onChange={e=>setMarks(e.target.value)}/><small>Last entered by: {admin||'Not recorded'}</small></label>
      {canEditDecision&&<div className="nx-field"><span>Round {round} decision</span>
        <div className="nx-segments" role="group" aria-label={'Round '+round+' decision'}>
          <button type="button" disabled={!hasMarks||busy} aria-pressed={status==='selected'} className={'nx-select-decision '+(status==='selected'?'active':'')} onClick={()=>setStatus('selected')}>Select</button>
          <button type="button" disabled={!hasMarks||busy} aria-pressed={status==='rejected'} className={'nx-reject-decision '+(status==='rejected'?'active':'')} onClick={()=>setStatus('rejected')}>Reject</button>
          <button type="button" aria-pressed={status==='pending'} className={status==='pending'?'active':''} onClick={()=>setStatus('pending')}>Pending</button>
        </div>
        {clearingMarks&&<small className="nx-error" role="alert">An existing mark cannot be cleared.</small>}
        {!hasMarks&&<small className={needsMarks?'nx-error':''} role={needsMarks?'alert':undefined}>Add marks to select or reject. Zero is allowed.</small>}
      </div>}
      <footer><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="nx-primary" disabled={busy||needsMarks||clearingMarks} type="submit">{busy?'Saving…':'Save round'}</button></footer>
    </form>
  </section></div>
}

type DirectoryRole = 'Superadmins' | 'Admins' | 'Moderators'
type TeamDirectoryEntry = {user_id:string;display_name:string;email:string;role:DirectoryRole}
const directoryRoles:DirectoryRole[]=['Superadmins','Admins','Moderators']
function recruitmentDirectoryError(error:unknown) {
  const record=typeof error==='object'&&error!==null?error:null
  const code=record&&'code' in record&&typeof record.code==='string'?record.code:''
  const message=record&&'message' in record&&typeof record.message==='string'?record.message:error instanceof Error?error.message:''
  if(code==='PGRST202'||code==='42883')return 'A recruitment Team Directory function is missing. Apply migrations 20270101000350_recruitment_admin_team_directory.sql and 20270101000450_manage_recruitment_staff.sql, then retry.'
  if(code==='42501')return `Supabase denied access to the recruitment directory: ${message||'Recruitment staff access required.'}`
  return message||'Could not load recruitment accounts. Check the Supabase connection and try again.'
}
function TeamDirectory({canManage}:{canManage:boolean}) {
  const [role,setRole]=useState<DirectoryRole>('Superadmins')
  const [entries,setEntries]=useState<TeamDirectoryEntry[]>([])
  const [loading,setLoading]=useState(true),[error,setError]=useState('')
  const [attempt,setAttempt]=useState(0)
  const [busy,setBusy]=useState(false)
  const [editingUserId,setEditingUserId]=useState(''),[editingRole,setEditingRole]=useState<'admin'|'moderator'>('admin')
  useEffect(()=>{
    let active=true
    async function load(){
      try{
        if(!supabase)throw new Error('Supabase is not configured.')
        const {data,error:requestError}=await supabase.rpc('get_recruitment_team_directory')
        if(requestError)throw requestError
        if(active)setEntries((data??[]) as TeamDirectoryEntry[])
      }catch(error){
        if(active)setError(recruitmentDirectoryError(error))
      }finally{
        if(active)setLoading(false)
      }
    }
    void load()
    return()=>{active=false}
  },[attempt])
  async function mutate(action:'change_role'|'remove',email:string,targetRole?:'admin'|'moderator'){
    if(!supabase||!canManage)return
    setBusy(true);setError('')
    try{
      const {error:mutationError}=await supabase.rpc('manage_recruitment_staff',{p_action:action,p_email:email.trim(),p_role:targetRole??null})
      if(mutationError)throw mutationError
      const {data,error:refreshError}=await supabase.rpc('get_recruitment_team_directory')
      if(refreshError)throw refreshError
      setEntries((data??[]) as TeamDirectoryEntry[])
      setEditingUserId('')
    }catch(error){setError(recruitmentDirectoryError(error))}
    finally{setBusy(false)}
  }
  const roleEntries=entries.filter(entry=>entry.role===role)
  return <section className="nx-panel nx-directory">
    <div className="nx-toolbar-title"><div><small>VISION CSE / TEAM</small><h2>Team directory</h2></div></div>
    <p>Live recruitment accounts from Supabase.</p>
    <div className="nx-segments" role="group" aria-label="Directory group">
      {directoryRoles.map(r=><button key={r} aria-pressed={role===r} className={role===r?'active':''} onClick={()=>setRole(r)}>{r}</button>)}
    </div>
    {loading&&<p role="status">Loading recruitment accounts…</p>}
    {error&&<div><p className="nx-error" role="alert">{error}</p><button type="button" onClick={()=>{setError('');setLoading(true);setAttempt(value=>value+1)}}>Retry</button></div>}
    {!loading&&!error&&roleEntries.length===0&&<p role="status">No {role.toLowerCase()} accounts found.</p>}
    {!loading&&!error&&roleEntries.length>0&&<div className="nx-audit-grid">{roleEntries.map(entry=><article className="nx-panel" key={entry.user_id}>
      <span className="nx-tag">{entry.role.slice(0,-1)}</span><h3>{entry.display_name}</h3><p>{entry.email||'No email on account'}</p>
      {canManage&&entry.role!=='Superadmins'&&<div className="nx-row-actions">
        {editingUserId===entry.user_id?<><select aria-label={'Change role for '+entry.email} value={editingRole} onChange={event=>setEditingRole(event.target.value as 'admin'|'moderator')}><option value="admin">Admin</option><option value="moderator">Moderator</option></select><button type="button" disabled={busy} onClick={()=>void mutate('change_role',entry.email,editingRole)}>Save role</button><button type="button" disabled={busy} onClick={()=>setEditingUserId('')}>Cancel</button></>:<><button type="button" disabled={busy} onClick={()=>{setEditingUserId(entry.user_id);setEditingRole(entry.role==='Admins'?'admin':'moderator')}}>Change role</button><button type="button" className="nx-danger" disabled={busy} onClick={()=>{if(window.confirm('Remove '+entry.display_name+' from recruitment access?'))void mutate('remove',entry.email)}}>Remove</button></>}
      </div>}
    </article>)}</div>}
  </section>
}

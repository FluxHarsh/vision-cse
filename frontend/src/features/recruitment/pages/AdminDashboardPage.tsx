import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, BarChart3, Check, ChevronLeft, ChevronRight, Code2, Download, FileJson, LogOut, Menu, Moon, Pencil, Plus, Search, Sun, Trash2, Settings, Shield, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Analytics, Audit, Kpis, ProfileLink, StudentDrawer, StudentModal } from '../nexus/Views'
import { sections, verticals, profiles, completeness, csv, download, validate, clean, type Student, type Details } from '../nexus/model'
import '../nexus/nexus.css'

type View = 'roster' | 'analytics' | 'audit' | 'settings'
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
  {id:'settings', label:'Settings & data', icon:Settings},
] as const
const optionalFilters=['Any','All 4 Provided','Has Resume','Missing Resume','Has Coding ID','All 3 Coding IDs','None Provided']
const titles: Record<View,string> = {roster:'Admin',analytics:'Analytics',audit:'Optional profiles audit',settings:'Settings & data'}

function ThemeSwitch({theme, onChange}: {theme:Prefs['theme']; onChange:(theme:Prefs['theme'])=>void}) {
  return <div className="nx-theme-switch" role="group" aria-label="Dashboard theme">
    <button type="button" aria-pressed={theme==='light'} onClick={()=>onChange('light')}><Sun size={16}/> Light</button>
    <button type="button" aria-pressed={theme==='dark'} onClick={()=>onChange('dark')}><Moon size={16}/> Dark</button>
  </div>
}

export default function AdminDashboardPage() {
  const navigate=useNavigate()
  const [ready,setReady]=useState(false),[allowed,setAllowed]=useState(false),[email,setEmail]=useState('')
  const [rows,setRows]=useState<Student[]>([]),[error,setError]=useState('')
  const [view,setView]=useState<View>('roster'),[menu,setMenu]=useState(false)
  const [prefs,setPrefs]=useState<Prefs>(readPrefs)
  const [query,setQuery]=useState(''),[search,setSearch]=useState('')
  const [branch,setBranch]=useState(''),[section,setSection]=useState(''),[vertical,setVertical]=useState(''),[optional,setOptional]=useState('Any')
  const [sort,setSort]=useState<keyof Student>('created_at'),[asc,setAsc]=useState(false)
  const [page,setPage]=useState(1),[size,setSize]=useState(12),[selected,setSelected]=useState<Set<string>>(new Set())
  const [drawer,setDrawer]=useState<Student|null>(null),[modal,setModal]=useState<Student|null|undefined>(undefined)
  const [confirm,setConfirm]=useState<{title:string; message:string; action:()=>void}|null>(null)
  const [busy,setBusy]=useState(false),[toast,setToast]=useState('')
  const searchRef=useRef<HTMLInputElement>(null), toastTimer=useRef<number>(0)
  const notify=useCallback((message:string)=>{setToast(message);window.clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setToast(''),3500)},[])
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
        const {data:admin,error:ae}=await supabase.from('recruitment_admins').select('user_id').eq('user_id',session.user.id).maybeSingle()
        if(ae)throw ae
        if(!admin){if(active){setError('This account is not a recruitment admin.');setReady(true)}return}
        const all:Student[]=[]
        for(let offset=0;;offset+=1000){
          const {data,error:re}=await supabase.from('recruitment_applications').select('*').order('created_at',{ascending:false}).order('id').range(offset,offset+999)
          if(re)throw re
          const batch=(data??[]) as Student[]
          all.push(...batch)
          if(batch.length<1000)break
        }
        if(active){setRows(all);setAllowed(true);setReady(true)}
      }catch(e){if(active){setError(e instanceof Error?e.message:'Could not load applications');setReady(true)}}
    }
    void load();return()=>{active=false}
  },[])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        if(confirm){if(!busy)setConfirm(null)}
        else if(modal!==undefined){if(!busy)setModal(undefined)}
        else if(drawer)setDrawer(null)
        else setMenu(false)
      } else if(e.key==='/'&&view==='roster'&&!drawer&&modal===undefined&&!confirm&&!['INPUT','SELECT','TEXTAREA'].includes((document.activeElement as HTMLElement)?.tagName)){
        e.preventDefault();searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  },[view,drawer,modal,confirm,busy])
  useEffect(()=>{
    if(!drawer&&modal===undefined&&!confirm)return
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
  },[drawer,modal,confirm])
  const filtered=useMemo(()=>{
    const list=rows.filter(s=>{
      const match=!search||[s.full_name,s.email,s.contact,s.scholar_number,s.branch,s.section,s.vertical,s.leetcode,s.codechef,s.codeforces].some(v=>v?.toLowerCase().includes(search))
      const coding=profiles.slice(1).filter(k=>Boolean(s[k]?.trim())).length, n=completeness(s)
      const opt=optional==='Any'||(optional==='All 4 Provided'&&n===4)||(optional==='Has Resume'&&Boolean(s.resume?.trim()))||(optional==='Missing Resume'&&!s.resume?.trim())||(optional==='Has Coding ID'&&coding>0)||(optional==='All 3 Coding IDs'&&coding===3)||(optional==='None Provided'&&n===0)
      return match&&(!branch||s.branch===branch)&&(!section||s.section===section)&&(!vertical||s.vertical===vertical)&&opt
    })
    return list.sort((a,b)=>String(a[sort]??'').localeCompare(String(b[sort]??''),undefined,{numeric:true})*(asc?1:-1))
  },[rows,search,branch,section,vertical,optional,sort,asc])
  const pages=Math.max(1,Math.ceil(filtered.length/size)), current=Math.min(page,pages)
  const visible=filtered.slice((current-1)*size,current*size)
  const selectedRows=rows.filter(s=>selected.has(s.id))
  const reset=()=>{setQuery('');setSearch('');setBranch('');setSection('');setVertical('');setOptional('Any');setPage(1)}
  const toggle=(id:string)=>setSelected(p=>{const n=new Set(p);if(n.has(id))n.delete(id);else n.add(id);return n})
  const allVisible=visible.length>0&&visible.every(s=>selected.has(s.id))
  const sortBy=(k:keyof Student)=>{if(sort===k)setAsc(!asc);else{setSort(k);setAsc(true)}setPage(1)}
  const exportCsv=(list:Student[])=>{download('vision-students.csv',csv(list),'text/csv;charset=utf-8');notify('CSV exported')}
  const copyEmails=async()=>{try{await navigator.clipboard.writeText(selectedRows.map(s=>s.email).join(', '));notify('Emails copied')}catch{notify('Could not copy emails')}}
  async function save(d:Details) {
    if(!supabase)return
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
    if(!supabase)return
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
    const file=e.target.files?.[0];e.target.value='';if(!file||!supabase)return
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
  const chips=[['Search',query,()=>setQuery('')],['Branch',branch,()=>setBranch('')],['Section',section,()=>setSection('')],['Vertical',vertical,()=>setVertical('')],['Optional',optional==='Any'?'':optional,()=>setOptional('Any')]] as const
  return <main className={'nx-app nx-glow-'+prefs.glow+' nx-density-'+prefs.density+' nx-theme-'+prefs.theme}>
    <div className="nx-backdrop" aria-hidden="true"/>
    {menu&&<button className="nx-menu-shade" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
    <aside className={'nx-sidebar '+(menu?'open':'')}>
      <div className="nx-brand"><span><Shield size={23}/></span><div><strong>Admin</strong><small>VISION CSE / DIRECTORY</small></div><button className="nx-close-menu" onClick={()=>setMenu(false)} aria-label="Close navigation"><X size={18}/></button></div>
      <div className="nx-nav-label">Workspace</div>
      <nav>{navItems.map(({id,label,icon:Icon})=><button key={id} className={view===id?'active':''} onClick={()=>{setView(id);setMenu(false)}}><Icon size={18}/>{label}{id==='roster'&&<small>{rows.length}</small>}</button>)}</nav>
      <div className="nx-sidebar-foot"><div className="nx-status"><i/> DIRECTORY ONLINE</div><div className="nx-account"><span>{(email[0]||'A').toUpperCase()}</span><div><strong>Admin</strong><small>{email}</small></div></div></div>
    </aside>
    <div className="nx-main">
      <header className="nx-topbar"><div><button className="nx-menu-toggle" onClick={()=>setMenu(true)} aria-label="Open navigation"><Menu size={20}/></button><div><small>VISION CSE / RECRUITMENT</small><h1>{titles[view]}</h1></div></div>
      <div className="nx-top-actions"><ThemeSwitch theme={prefs.theme} onChange={theme=>setPrefs(p=>({...p,theme}))}/><button onClick={()=>exportCsv(view==='roster'?filtered:rows)}><Download size={16}/> Export CSV</button><button className="nx-primary" onClick={()=>setModal(null)}><Plus size={16}/> Add student</button><button onClick={async()=>{await supabase?.auth.signOut();navigate('/recruitment/admin/login')}} aria-label="Log out"><LogOut size={16}/></button></div></header>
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
              <label>Profiles<select value={optional} onChange={e=>{setOptional(e.target.value);setPage(1)}}>{optionalFilters.map(s=><option key={s}>{s}</option>)}</select></label>
            </div>
            {chips.some(c=>c[1])&&<div className="nx-chips">{chips.filter(c=>c[1]).map(([label,value,clear])=><button key={label} onClick={clear}>{label}: {value} <X size={13}/></button>)}</div>}
          </section>
          <section className="nx-panel nx-roster">
            <div className="nx-toolbar-title"><div><small>STUDENT DATABASE</small><h2>Applications <span className="nx-count">{filtered.length}</span></h2></div>
              <button onClick={()=>setPrefs(p=>({...p,density:p.density==='compact'?'comfortable':'compact'}))}>{prefs.density==='compact'?'Compact':'Comfortable'}</button></div>
            {selected.size>0&&<div className="nx-bulk"><span>{selected.size} selected</span><button onClick={()=>void copyEmails()}>Copy emails</button><button onClick={()=>exportCsv(selectedRows)}>Export selected</button><button className="nx-danger" onClick={()=>askDelete([...selected])}>Delete</button><button onClick={()=>setSelected(new Set())}>Clear</button></div>}
            {filtered.length===0?<p className="nx-empty" role="status">No students match the current filters. <button onClick={reset}>Clear filters</button></p>:<>
            <div className="nx-table-wrap" tabIndex={0} aria-label="Admin applications table"><table><thead><tr>
              <th><input type="checkbox" aria-label="Select visible students" checked={allVisible} onChange={()=>setSelected(p=>{const n=new Set(p);visible.forEach(s=>allVisible?n.delete(s.id):n.add(s.id));return n})}/></th>
              {([['Student','full_name'],['Scholar no.','scholar_number'],['Contact',null],['Branch / sec','branch'],['Vertical','vertical']] as const).map(([label,k])=><th key={label}>{k?<button onClick={()=>sortBy(k)}>{label} {sort===k?(asc?'↑':'↓'):'↕'}</button>:label}</th>)}
              {profiles.map(k=><th key={k}>{k==='leetcode'?'LeetCode':k==='codechef'?'CodeChef':k==='codeforces'?'Codeforces':'Resume'} <sup>*</sup></th>)}<th>Actions</th>
            </tr></thead><tbody>{visible.map(s=><tr key={s.id} onClick={()=>setDrawer(s)}>
              <td onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={'Select '+s.full_name} checked={selected.has(s.id)} onChange={()=>toggle(s.id)}/></td>
              <td><button className="nx-student" onClick={e=>{e.stopPropagation();setDrawer(s)}}><span>{s.full_name.slice(0,2).toUpperCase()}</span><b>{s.full_name}<small>{completeness(s)}/4 optional</small></b></button></td>
              <td className="nx-mono">{s.scholar_number}</td><td className="nx-contact nx-mono">{s.contact}<small>{s.email}</small></td>
              <td><span className="nx-tag">{s.branch} / {s.section}</span></td><td><span className={'nx-tag nx-v'+verticals.indexOf(s.vertical)}>{s.vertical}</span></td>
              {profiles.map(k=><td key={k}><ProfileLink field={k} value={s[k]}/></td>)}
              <td onClick={e=>e.stopPropagation()}><div className="nx-row-actions"><button onClick={()=>setDrawer(s)}>View</button><button aria-label={'Edit '+s.full_name} title="Edit" onClick={()=>setModal(s)}><Pencil size={14}/></button><button className="nx-danger" aria-label={'Delete '+s.full_name} title="Delete" onClick={()=>askDelete([s.id])}><Trash2 size={14}/></button></div></td>
            </tr>)}</tbody></table></div>
            <footer className="nx-pagination"><span>Showing {(current-1)*size+1}–{Math.min(current*size,filtered.length)} of {filtered.length} · * Optional</span>
              <label>Rows <select value={size} onChange={e=>{setSize(Number(e.target.value));setPage(1)}}>{[8,12,25,50].map(n=><option key={n}>{n}</option>)}</select></label>
              <button disabled={current<=1} onClick={()=>setPage(current-1)} aria-label="Previous page"><ChevronLeft size={16}/></button><span>{current} / {pages}</span><button disabled={current>=pages} onClick={()=>setPage(current+1)} aria-label="Next page"><ChevronRight size={16}/></button></footer></>}
          </section>
        </>}
        {view==='analytics'&&<Analytics rows={rows}/>}
        {view==='audit'&&<Audit rows={rows} onView={setDrawer}/>}
        {view==='settings'&&<div className="nx-settings">
          <section className="nx-panel"><h2>Appearance</h2><p>Preferences are saved on this device.</p>
            <h3>Theme</h3><ThemeSwitch theme={prefs.theme} onChange={theme=>setPrefs(p=>({...p,theme}))}/>
            <h3>Glow intensity</h3><div className="nx-segments">{(['subtle','medium','high'] as const).map(g=><button key={g} className={prefs.glow===g?'active':''} onClick={()=>setPrefs(p=>({...p,glow:g}))}>{g}</button>)}</div>
            <h3>Table density</h3><div className="nx-segments">{(['comfortable','compact'] as const).map(d=><button key={d} className={prefs.density===d?'active':''} onClick={()=>setPrefs(p=>({...p,density:d}))}>{d}</button>)}</div>
          </section>
          <section className="nx-panel"><h2>Data management</h2><p>Export records or import a JSON backup as new students.</p><div className="nx-data-actions">
            <button onClick={()=>exportCsv(filtered)}><Download size={16}/> Export filtered CSV</button>
            <button onClick={()=>{download('vision-students.json',JSON.stringify(rows,null,2),'application/json');notify('JSON backup exported')}}><FileJson size={16}/> Export JSON backup</button>
            <label className="nx-upload"><Activity size={16}/> Import JSON<input type="file" accept="application/json,.json" onChange={e=>void importJson(e)}/></label>
          </div></section>
        </div>}
      </div>
    </div>
    {drawer&&<StudentDrawer student={drawer} onClose={()=>setDrawer(null)} onEdit={()=>{setModal(drawer);setDrawer(null)}} onDelete={()=>askDelete([drawer.id])} notify={notify}/>}
    {modal!==undefined&&<StudentModal key={modal?.id??'new'} student={modal} rows={rows} busy={busy} onClose={()=>setModal(undefined)} onSave={d=>void save(d)}/>}
    {confirm&&<div className="nx-overlay"><section className="nx-confirm" role="alertdialog" aria-modal="true" aria-label={confirm.title}><h2>{confirm.title}</h2><p>{confirm.message}</p><footer><button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button className="nx-danger" disabled={busy} onClick={confirm.action}><Check size={16}/> Confirm</button></footer></section></div>}
    {toast&&<div className="nx-toast" role="status">{toast}</div>}
  </main>
}

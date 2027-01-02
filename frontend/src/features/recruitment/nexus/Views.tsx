import { useState, type FormEvent } from 'react'
import { BarChart3, Check, Clipboard, Code2, FileText, Users, X } from 'lucide-react'
import { branches, sections, verticals, profiles, labels, blank, completeness, urlFor, validate, clean, type Student, type Details, type Profile } from './model'

export function ProfileLink({ field, value }: { field: Profile; value: string | null }) {
  const url = urlFor(field, value)
  return url ? <a className="nx-link" href={url} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>Open ↗</a> : <span className="nx-muted">—</span>
}

export function Kpis({ rows }: { rows: Student[] }) {
  const total = rows.length, count = (k: Profile) => rows.filter(s=>Boolean(s[k]?.trim())).length
  const cse = rows.filter(s=>s.branch==='CSE').length, mds = rows.filter(s=>s.branch==='MDS').length
  const pct = (n:number) => total ? Math.round(n/total*100) : 0
  const v = verticals.map(x=>rows.filter(s=>s.vertical===x).length)
  const coding = rows.filter(s=>Boolean(s.leetcode?.trim() || s.codechef?.trim() || s.codeforces?.trim())).length
  const all3 = rows.filter(s=>Boolean(s.leetcode?.trim() && s.codechef?.trim() && s.codeforces?.trim())).length
  return <div className="nx-kpis">
    <article><header><span>Total students</span><Users size={18}/></header><strong>{total}</strong><div className="nx-split"><i style={{width:pct(cse)+'%'}}/></div><small>CSE {cse} · MDS {mds}</small></article>
    <article><header><span>Vertical split</span><BarChart3 size={18}/></header><strong>{v.reduce((a,b)=>a+b,0)}</strong><small>Tech {v[0]} · Sponsor {v[1]} · Design {v[2]}</small><small>{new Set(rows.map(s=>s.section).filter(s=>sections.includes(s))).size}/10 sections covered</small></article>
    <article><header><span>Resumes uploaded</span><FileText size={18}/></header><strong>{count('resume')} <em>{pct(count('resume'))}%</em></strong><div className="nx-progress"><i style={{width:pct(count('resume'))+'%'}}/></div><small>{total-count('resume')} missing</small></article>
    <article><header><span>Coding profiles</span><Code2 size={18}/></header><strong>{coding} <em>≥1 ID</em></strong><small>All 3: {all3} · LC {count('leetcode')} · CC {count('codechef')} · CF {count('codeforces')}</small></article>
  </div>
}

export function Analytics({ rows }: { rows: Student[] }) {
  const total=rows.length
  const vc=verticals.map(v=>rows.filter(s=>s.vertical===v).length)
  const colors=['#00ff66','#a6ff1a','#00f5b8']
  const p=(n:number)=>total?Math.round(100*n/total):0
  const stops=total ? 'conic-gradient('+colors[0]+' 0 '+p(vc[0])+'%, '+colors[1]+' '+p(vc[0])+'% '+p(vc[0]+vc[1])+'%, '+colors[2]+' '+p(vc[0]+vc[1])+'% 100%)' : 'var(--nx-border)'
  const counts=sections.map(sec=>branches.map(b=>rows.filter(s=>s.section===sec&&s.branch===b).length))
  const max=Math.max(1,...counts.map(c=>c[0]+c[1]))
  return <div className="nx-analytics">
    <section className="nx-panel"><h2>Section distribution</h2><p>CSE / MDS by section</p><div className="nx-chart">{counts.map((c,i)=><div key={i}><span className="nx-chart-bar"><i style={{height:c[0]/max*100+'%'}}/><b style={{height:c[1]/max*100+'%'}}/></span><small>{sections[i]}</small></div>)}</div><small>■ CSE &nbsp; <span className="nx-mint">■ MDS</span></small></section>
    <section className="nx-panel"><h2>Vertical share</h2><div className="nx-donut" style={{background:stops}}><span>{total}</span></div>{verticals.map((v,i)=><p key={v}><i className="nx-dot" style={{background:colors[i]}}/> {v} · {p(vc[i])}%</p>)}</section>
    <section className="nx-panel"><h2>Profile completion</h2>{[...profiles,'all' as const].map(k=>{const n=rows.filter(s=>k==='all'?completeness(s)===4:Boolean(s[k]?.trim())).length;return <div className="nx-rate" key={k}><span>{k==='all'?'All 4 complete':labels[k]} · {p(n)}%</span><div className="nx-progress"><i style={{width:p(n)+'%'}}/></div></div>})}</section>
    <section className="nx-panel"><h2>Section × vertical</h2><div className="nx-heat"><span/> {['Tech','Sponsor','Design'].map(v=><b key={v}>{v}</b>)}{sections.map(sec=><div className="nx-heat-row" key={sec}><b>{sec}</b>{verticals.map(v=>{const n=rows.filter(s=>s.section===sec&&s.vertical===v).length;return <span key={v} style={{background:'rgba(0,255,102,'+Math.min(.65,.06+n/Math.max(1,total)*3)+')'}}>{n}</span>})}</div>)}</div></section>
  </div>
}

export function Audit({ rows, onView }: { rows: Student[]; onView: (s:Student)=>void }) {
  const [filter,setFilter]=useState('All')
  const choices=['All','4/4 Complete','Partial','0/4 Missing']
  return <><div className="nx-kpis">{profiles.map(k=><article key={k}><header>{labels[k]}<FileText size={17}/></header><strong>{rows.filter(s=>Boolean(s[k]?.trim())).length}</strong><small>Provided</small></article>)}</div>
    <div className="nx-segments">{choices.map(c=><button key={c} className={filter===c?'active':''} onClick={()=>setFilter(c)}>{c}</button>)}</div>
    <div className="nx-audit-grid">{rows.filter(s=>filter==='All'||(filter==='4/4 Complete'&&completeness(s)===4)||(filter==='Partial'&&completeness(s)>0&&completeness(s)<4)||(filter==='0/4 Missing'&&completeness(s)===0)).map(s=><button className="nx-panel nx-audit-card" key={s.id} onClick={()=>onView(s)}><strong>{s.full_name}</strong><small>{s.scholar_number} · {completeness(s)}/4</small><div className="nx-progress"><i style={{width:completeness(s)*25+'%'}}/></div><small>{profiles.map(k=>(s[k]?.trim()?'✓ ':'— ')+labels[k]).join(' · ')}</small></button>)}</div>
  </>
}

export function StudentDrawer({ student, onClose, onEdit, onDelete, notify }: { student: Student; onClose:()=>void; onEdit?:()=>void; onDelete?:()=>void; notify:(s:string)=>void }) {
  const copy=async(v:string)=>{try{await navigator.clipboard.writeText(v);notify('Copied to clipboard')}catch{notify('Could not copy to clipboard')}}
  return <div className="nx-overlay" onMouseDown={onClose}><aside className="nx-drawer" role="dialog" aria-modal="true" aria-label="Student details" onMouseDown={e=>e.stopPropagation()}>
    <header><div><small>STUDENT RECORD</small><h2>{student.full_name}</h2></div><button onClick={onClose} aria-label="Close details"><X size={18}/></button></header>
    <div className="nx-tags"><span>{student.branch} / {student.section}</span><span>{student.vertical}</span></div>
    <h3>Contact details</h3>{[['Scholar number',student.scholar_number],['Email',student.email],['Phone',student.contact]].map(([k,v])=><div className="nx-detail" key={k}><span>{k}<b>{v}</b></span><button onClick={()=>void copy(v)} aria-label={'Copy '+k}><Clipboard size={16}/></button></div>)}
    <h3>Optional profiles · {completeness(student)}/4</h3><div className="nx-progress"><i style={{width:completeness(student)*25+'%'}}/></div>
    {profiles.map(k=><div className="nx-detail" key={k}><span>{labels[k]}</span>{urlFor(k,student[k])?<ProfileLink field={k} value={student[k]}/>:<small>Not provided</small>}</div>)}
    {(onEdit||onDelete)&&<footer>{onEdit&&<button className="nx-primary" onClick={onEdit}>Edit student</button>}{onDelete&&<button className="nx-danger" onClick={onDelete}>Delete</button>}</footer>}
  </aside></div>
}

export function StudentModal({ student, rows, busy, onClose, onSave }: { student: Student|null; rows: Student[]; busy:boolean; onClose:()=>void; onSave:(d:Details)=>void }) {
  const [form,setForm]=useState<Details>(student?{...student}:{...blank})
  const [errors,setErrors]=useState<Partial<Record<keyof Details,string>>>({})
  const change=(k:keyof Details,v:string)=>setForm(p=>({...p,[k]:v}))
  const field=(k:keyof Details,label:string,opts?:string[]) => <label className="nx-field" key={k}>{label}{opts?<select value={form[k]??''} onChange={e=>change(k,e.target.value)}>{opts.map(v=><option key={v}>{v}</option>)}</select>:<input value={form[k]??''} onChange={e=>change(k,e.target.value)}/>} {errors[k]&&<small role="alert" className="nx-error">{errors[k]}</small>}</label>
  const submit=(e:FormEvent)=>{e.preventDefault();const errs=validate(form,rows,student?.id);setErrors(errs);if(!Object.keys(errs).length)onSave(clean(form))}
  return <div className="nx-overlay" onMouseDown={()=>!busy&&onClose()}><section className="nx-modal" role="dialog" aria-modal="true" aria-label={student?'Edit student':'Add student'} onMouseDown={e=>e.stopPropagation()}>
    <header><h2>{student?'Edit student':'Add student'}</h2><button disabled={busy} onClick={onClose} aria-label="Close form"><X size={18}/></button></header>
    <form onSubmit={submit} noValidate><h3>01 // Required details</h3><div className="nx-form-grid">{field('full_name','Name')}{field('scholar_number','Scholar number')}{field('email','Email')}{field('contact','Phone')}{field('branch','Branch',branches)}{field('section','Section',sections)}{field('vertical','Vertical',verticals)}</div>
    <h3>02 // Optional profiles</h3><div className="nx-form-grid">{profiles.map(k=>field(k,labels[k]+' (optional)'))}</div>
    <footer><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="nx-primary" disabled={busy} type="submit"><Check size={16}/> {busy?'Saving…':'Save student'}</button></footer></form>
  </section></div>
}

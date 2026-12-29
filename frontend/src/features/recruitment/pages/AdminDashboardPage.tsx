import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

type Application = { id:string; application_code:string; full_name:string; email:string; contact:string; scholar_number:string; branch:string; section:string; vertical:string; resume:string|null; codeforces:string|null; codechef:string|null; leetcode:string|null; created_at:string }
export default function AdminDashboardPage(){
 const [ready,setReady]=useState(false),[allowed,setAllowed]=useState(false),[email,setEmail]=useState(''),[rows,setRows]=useState<Application[]>([]),[error,setError]=useState(''),[query,setQuery]=useState(''),[branch,setBranch]=useState(''),[domain,setDomain]=useState(''),[page,setPage]=useState(1)
 const navigate=useNavigate()
 useEffect(()=>{let active=true;async function load(){try{if(!supabase)throw Error('Supabase is not configured');const {data:{session},error:se}=await supabase.auth.getSession();if(se)throw se;if(!session){setReady(true);return}setEmail(session.user.email??'');const {data:admin,error:ae}=await supabase.from('recruitment_admins').select('user_id').eq('user_id',session.user.id).maybeSingle();if(ae)throw ae;if(!admin){setError(`Signed in as ${session.user.email}, but this user is not in recruitment_admins.`);setReady(true);return}const {data,error:re}=await supabase.from('recruitment_applications').select('*').order('created_at',{ascending:false});if(re)throw re;if(active){setRows((data??[]) as Application[]);setAllowed(true);setReady(true)}}catch(e){if(active){setError(e instanceof Error?e.message:'Could not load applications');setReady(true)}}}void load();return()=>{active=false}},[])
 const [section,setSection]=useState('')
 const verticals=['Technical','Technical + Graphic Designer','Technical + Sponsorship']
 const filtered=useMemo(()=>rows.filter(r=>[r.full_name,r.email,r.scholar_number].some(v=>String(v??'').toLowerCase().includes(query.trim().toLowerCase()))&&(!branch||r.branch===branch)&&(!domain||r.vertical===domain)&&(!section||r.section===section)),[rows,query,branch,domain,section])
 const pageSize=25,pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)),visible=filtered.slice((page-1)*pageSize,page*pageSize)
 if(!ready)return <main className="recruit-admin"><p role="status" className="recruit-admin-message">Loading registered students…</p></main>
 if(!allowed)return <main className="recruit-admin"><section className="recruit-admin-message"><h1>Admin access</h1><p role="alert">{error||'Please sign in.'}</p><button onClick={()=>navigate('/recruitment/admin/login')}>Back to log in</button></section></main>
 return <main className="recruit-admin">
   <header className="recruit-admin-header"><div><p className="recruit-admin-kicker">VISION CSE · RECRUITMENT</p><h1>Recruitment admin</h1></div><div className="recruit-admin-account"><span>{email}</span><button onClick={async()=>{await supabase?.auth.signOut();navigate('/recruitment/admin/login')}}>Log out</button></div></header>
   <section aria-labelledby="registered-heading" className="recruit-admin-content">
    <h2 id="registered-heading">Registered students</h2>
    <div className="recruit-admin-stats">{[['Total registrations',rows.length],...verticals.map(v=>[v,rows.filter(r=>r.vertical===v).length])].map(([label,count])=><article key={label}><strong>{count}</strong><span>{label}</span></article>)}</div>
    <div className="recruit-admin-filters">
     <label>Search<input type="search" placeholder="Name, email or scholar no." value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label>
     <label>Vertical<select value={domain} onChange={e=>{setDomain(e.target.value);setPage(1)}}><option value="">All verticals</option>{verticals.map(v=><option key={v}>{v}</option>)}</select></label>
     <label>Branch<select value={branch} onChange={e=>{setBranch(e.target.value);setPage(1)}}><option value="">All branches</option>{['CSE','MDS'].map(v=><option key={v}>{v}</option>)}</select></label>
     <label>Section<select value={section} onChange={e=>{setSection(e.target.value);setPage(1)}}><option value="">All sections</option>{'ABCDEFGHIJ'.split('').map(v=><option key={v}>{v}</option>)}</select></label>
    </div>
    {error&&<p role="alert" className="recruit-admin-error">{error}</p>}
    {!filtered.length?<p className="recruit-admin-message" role="status">No students match the current search and filters.</p>:<>
     <div className="recruit-admin-table" tabIndex={0} aria-label="Registered students table, scroll horizontally"><table><thead><tr>{['Name','Email','Phone','Scholar no.','Applied vertical','Branch','Section','Resume','Codeforces','LeetCode','CodeChef'].map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.id}><td>{r.full_name||'Not added'}</td><td>{r.email||'Not added'}</td><td>{r.contact||'Not added'}</td><td>{r.scholar_number||'Not added'}</td><td>{r.vertical||'Not added'}</td><td>{r.branch||'Not added'}</td><td>{r.section||'Not added'}</td>{[safeResume(r.resume),profileUrl('https://codeforces.com/profile/',r.codeforces),profileUrl('https://leetcode.com/u/',r.leetcode),profileUrl('https://www.codechef.com/users/',r.codechef)].map((url,i)=><td key={i}>{url?<a href={url} target="_blank" rel="noopener noreferrer">Open</a>:<span className="recruit-admin-muted">Not added</span>}</td>)}</tr>)}</tbody></table></div>
     <footer className="recruit-admin-pagination"><span>Showing {(page-1)*pageSize+1}–{Math.min(page*pageSize,filtered.length)} of {filtered.length}</span><button disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page} of {pageCount}</span><button disabled={page>=pageCount} onClick={()=>setPage(p=>p+1)}>Next</button></footer>
    </>}
   </section>
 </main>
}
function safeResume(value:string|null){if(!value)return null;try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}}
function profileUrl(base:string,value:string|null){if(!value?.trim())return null;const v=value.trim();if(/^https?:\/\//i.test(v))return safeResume(v);if(!/^[a-zA-Z0-9_.-]+$/.test(v))return null;return base+encodeURIComponent(v)}

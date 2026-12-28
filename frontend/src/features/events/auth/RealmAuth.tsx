import { createContext, useContext, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { apiRequest, type Realm } from '../lib/api'

export type Identity={id:string;full_name:string;email:string;role:string;is_active:boolean;must_change_password:boolean;created_at:string}
type AuthValue={user:Identity|null;loading:boolean;login:(email:string,password:string)=>Promise<void>;logout:()=>Promise<void>;error:string}
const AuthContext=createContext<AuthValue|null>(null)
const realmBase=(r:Realm)=>`/api/v1/${r}/auth`
export function RealmAuthProvider({realm,children}:{realm:Realm;children:ReactNode}){
 const [user,setUser]=useState<Identity|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('')
 useEffect(()=>{let alive=true;apiRequest<Identity>(`${realmBase(realm)}/me`,{},realm).then(u=>{if(alive)setUser(u)}).catch(()=>{if(alive)setUser(null)}).finally(()=>{if(alive)setLoading(false)});return()=>{alive=false}},[realm])
 const value=useMemo<AuthValue>(()=>({user,loading,error,login:async(email,password)=>{setError('');try{const data=await apiRequest<{user:Identity|null}>(`${realmBase(realm)}/login`,{method:'POST',body:JSON.stringify({email,password})});if(!data.user)throw Error('Login response did not include a user.');setUser(data.user)}catch(e){const message=e instanceof Error?e.message:'Sign in failed';setError(message);throw e}},logout:async()=>{try{await apiRequest(`${realmBase(realm)}/logout`,{method:'POST'},realm)}finally{setUser(null)}}}),[user,loading,error,realm])
 return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
// eslint-disable-next-line react-refresh/only-export-components
export function useRealmAuth(){const value=useContext(AuthContext);if(!value)throw Error('useRealmAuth must be used inside RealmAuthProvider');return value}
export function RealmGuard({children}:{children:ReactNode}){const {user,loading}=useRealmAuth();if(loading)return <main className="events-loading">Checking secure session…</main>;return user?<>{children}</>:<Navigate to="login" replace/>}
const demoCredentials:Record<Realm,{email:string;password:string}>={admin:{email:'admin1@visioncse.in',password:'AdminOne@2026'},moderator:{email:'mod1@visioncse.in',password:'ModOne@2026'},user:{email:'student@visioncse.in',password:'Student@2026'}}
export function RealmLogin({realm,label}:{realm:Realm;label:string}){
 const {user,loading,login,error}=useRealmAuth(),navigate=useNavigate();const [busy,setBusy]=useState(false)
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const d=new FormData(e.currentTarget);setBusy(true);try{await login(String(d.get('email')),String(d.get('password')));navigate(realm==='user'?'/dashboard':`/${realm}`,{replace:true})}catch(e){void e}finally{setBusy(false)}}
 if(realm==='admin'&&loading)return <main className="events-loading">Checking secure session…</main>
 if(realm==='admin'&&user)return <Navigate to="/admin" replace/>
 const showDemo=import.meta.env.DEV&&import.meta.env.VITE_USE_MOCKS!=='false',demo=demoCredentials[realm]
 return <main className="events-auth"><form onSubmit={submit}><p className="events-eyebrow">VISION CSE EVENTS · {realm.toUpperCase()}</p><h1>{label} sign in</h1><label>Email<input name="email" type="email" autoComplete="username" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label>{showDemo&&<aside className="events-demo-credentials"><strong>Local demo account</strong><span>Email: <code>{demo.email}</code></span><span>Password: <code>{demo.password}</code></span></aside>}{error&&<p role="alert">{error}</p>}<button disabled={busy}>{busy?'Signing in…':'Sign in'}</button></form></main>
}

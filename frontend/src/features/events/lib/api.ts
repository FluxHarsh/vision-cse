export type Realm = 'admin' | 'moderator' | 'user'
const base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
export const apiUrl = (path: string) => /^https?:\/\//i.test(path) ? path : `${base}${path.startsWith('/') ? path : `/${path}`}`
type ApiErrorBody = { detail?: string | Array<{ loc?: (string|number)[]; msg?: string }> }
const refreshes = new Map<Realm, Promise<void>>()
async function refresh(realm: Realm) {
  let pending = refreshes.get(realm)
  if (!pending) {
    pending = fetch(apiUrl(`/api/v1/${realm}/auth/refresh`), { method:'POST', credentials:'include' }).then(res => { if (!res.ok) throw new Error('Session expired') }).finally(() => refreshes.delete(realm))
    refreshes.set(realm, pending)
  }
  return pending
}
export class ApiError extends Error { readonly status:number; readonly fields?:Record<string,string>; constructor(message:string,status:number,fields?:Record<string,string>) { super(message);this.status=status;this.fields=fields } }
export async function apiRequest<T>(path:string, init:RequestInit={}, realm?:Realm):Promise<T> {
  const run=()=>{const headers=new Headers(init.headers);if(init.body&&! (init.body instanceof FormData)&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');return fetch(apiUrl(path),{...init,headers,credentials:'include'})}
  let response=await run()
  if(response.status===401&&realm){try{await refresh(realm);response=await run()}catch{throw new ApiError('Your session has expired. Please sign in again.',401)}}
  if(!response.ok){const body=await response.json().catch(()=>({})) as ApiErrorBody;const fields=Array.isArray(body.detail)?Object.fromEntries(body.detail.map(e=>[String(e.loc?.at(-1)??''),e.msg??'Invalid value'])):undefined;const message=typeof body.detail==='string'?body.detail:response.status===403?'You do not have access to this action.':response.status===404?'The requested item was not found.':response.status===409?'This action conflicts with existing data.':response.status===429?'Too many requests. Please try again shortly.':`Request failed (${response.status}).`;throw new ApiError(message,response.status,fields)}
  if(response.status===204)return undefined as T
  const contentType=response.headers.get('content-type')??''
  if(!contentType.toLowerCase().includes('json')){
    const body=await response.text()
    const isHtml=/<!doctype\s+html|<html[\s>]/i.test(body)
    throw new ApiError(isHtml?'The Events API returned the app HTML instead of JSON. In development, restart Vite with mock mode enabled; otherwise configure VITE_API_BASE_URL to your API server.':'The Events API returned an unsupported response format.',response.status)
  }
  return response.json() as Promise<T>
}
export async function apiDownload(path:string,realm:Realm){let r=await fetch(apiUrl(path),{credentials:'include'});if(r.status===401){await refresh(realm);r=await fetch(apiUrl(path),{credentials:'include'})}if(!r.ok)throw new ApiError('Download failed.',r.status);return r.blob()}

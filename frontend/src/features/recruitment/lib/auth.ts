import { supabase } from './supabase'

export type RecruitmentRole = 'admin' | 'superadmin' | 'moderator'

export async function getRecruitmentRole(userId: string): Promise<RecruitmentRole | null> {
  if (!supabase) throw new Error('Supabase is not configured.')

  const moderatorResult = await supabase.from('moderators').select('user_id').eq('user_id', userId).maybeSingle()
  if (moderatorResult.error) {
    throw new Error(`Could not verify recruitment role in public.moderators: ${moderatorResult.error.message}`, {
      cause: moderatorResult.error,
    })
  }
  if (moderatorResult.data) return 'moderator'

  const adminResult = await supabase.from('recruitment_admins').select('user_id').eq('user_id', userId).maybeSingle()
  if (adminResult.error) {
    throw new Error(`Could not verify recruitment role in public.recruitment_admins: ${adminResult.error.message}`, {
      cause: adminResult.error,
    })
  }
  if (adminResult.data) return 'admin'

  const superadminResult = await supabase.from('recruitment_superadmin').select('user_id').eq('user_id', userId).maybeSingle()
  if (superadminResult.error) {
    throw new Error(`Could not verify recruitment role in public.recruitment_superadmin: ${superadminResult.error.message}`, {
      cause: superadminResult.error,
    })
  }
  if (superadminResult.data) return 'superadmin'

  return null
}

export async function signInRecruitment(email: string, password: string): Promise<RecruitmentRole> {
  if (!supabase) throw new Error('Supabase is not configured.')

  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error

  try {
    const role = await getRecruitmentRole(data.user.id)
    if (!role) throw new Error('This account is not authorized for recruitment access.')
    return role
  } catch (error) {
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) {
      throw new Error('Recruitment access verification failed and the session could not be cleared.', { cause: error })
    }
    throw error
  }
}

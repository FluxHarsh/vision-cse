/**
 * Toggle recruitment status across the entire frontend.
 * Set `VITE_RECRUITMENT_OPEN=true` in `.env` (or flip the fallback below to `true`)
 * when recruitment opens — `/recruitment` immediately switches from the
 * "Not Started Yet" page to the live Supabase `RecruitmentPage`.
 * Admins can always preview the live form at `/recruitment/form`.
 */
export const RECRUITMENT_OPEN = import.meta.env.VITE_RECRUITMENT_OPEN === 'true'

export const SITE_EMAIL = 'event@visioncse.in'
export const SITE_ARENA_URL = 'https://arena.visioncse.in'
export const SITE_ORG = 'VISION CSE'
export const SITE_INSTITUTE = 'MANIT Bhopal'
export const SITE_LINKEDIN_URL = 'https://www.linkedin.com/company/vision-manit/home/'
export const SITE_INSTAGRAM_URL = 'https://www.instagram.com/vision.cse.nitb'
export const SITE_WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb9ilC50lwgnv9rYTz1c'

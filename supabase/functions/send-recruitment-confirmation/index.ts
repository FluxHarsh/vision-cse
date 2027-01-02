const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type ApplicationRecord = {
  full_name: string
  email: string
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!)
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  const applicationCodePattern = /^VCS-(?:[0-9A-F]{32}|[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})$/i
  let applicationCode: unknown
  try {
    const body = await request.json()
    applicationCode = typeof body === 'object' && body !== null && 'application_code' in body
      ? body.application_code
      : undefined
  } catch {
    return jsonResponse({ error: 'Invalid request body' }, 400)
  }

  if (typeof applicationCode !== 'string' || !applicationCodePattern.test(applicationCode)) {
    return jsonResponse({ error: 'Invalid application reference' }, 400)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL')
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !resendFromEmail) {
    console.error('Recruitment confirmation email is missing server configuration')
    return jsonResponse({ error: 'Confirmation email is not configured' }, 500)
  }

  const applicationUrl = new URL(`${supabaseUrl}/rest/v1/recruitment_applications`)
  applicationUrl.searchParams.set('select', 'full_name,email')
  applicationUrl.searchParams.set('application_code', `eq.${applicationCode}`)
  applicationUrl.searchParams.set('limit', '1')

  let application: ApplicationRecord
  try {
    const applicationResponse = await fetch(applicationUrl, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      signal: AbortSignal.timeout(10000),
    })
    if (!applicationResponse.ok) {
      console.error('Could not look up recruitment application for confirmation email', applicationResponse.status)
      return jsonResponse({ error: 'Could not verify application submission' }, 502)
    }

    const records = await applicationResponse.json() as ApplicationRecord[]
    if (!Array.isArray(records) || !records[0] ||
        typeof records[0].full_name !== 'string' || typeof records[0].email !== 'string') {
      return jsonResponse({ error: 'Application not found' }, 404)
    }
    application = records[0]
  } catch (error) {
    console.error('Recruitment application lookup failed', error)
    return jsonResponse({ error: 'Could not verify application submission' }, 502)
  }

  const safeName = escapeHtml(application.full_name)
  const emailResponse = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': applicationCode,
    },
    body: JSON.stringify({
      from: resendFromEmail,
      to: [application.email],
      subject: 'Application received - Vision CSE Recruitment',
      text: `Hi ${application.full_name},\n\nThank you for applying to Vision CSE. We have successfully received your recruitment application. Our team will contact you with any updates.\n\nRegards,\nVision CSE`,
      html: `<p>Hi ${safeName},</p><p>Thank you for applying to Vision CSE. We have successfully received your recruitment application. Our team will contact you with any updates.</p><p>Regards,<br>Vision CSE</p>`,
    }),
    signal: AbortSignal.timeout(15000),
  }).catch(error => {
    console.error('Resend request failed for recruitment confirmation email', error)
    return null
  })

  if (!emailResponse?.ok) {
    console.error('Resend rejected recruitment confirmation email', emailResponse?.status ?? 'network error')
    return jsonResponse({ error: 'Could not send confirmation email' }, 502)
  }

  return jsonResponse({ sent: true })
})

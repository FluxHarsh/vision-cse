import { useEffect, useRef, useState, type FormEvent } from 'react'
import RecruitmentShell from '../components/RecruitmentShell'
import { supabase } from '../lib/supabase'

const sections = 'ABCDEFGHIJ'.split('')
const verticals = [
  { name: 'Technical' },
  { name: 'Technical + Sponsorship' },
  { name: 'Technical + Graphic Designer' },
]
const headingPhrases = [
  'Initialize application',
  'Compile your future',
  'Join the network',
  'Deploy your skills',
  'Run recruitment.sh',
]
const matrixGlyphs = '01アイウエオカキクケコサシスセソ'

function makeDraftId() {
  const token = globalThis.crypto.randomUUID?.() ??
    Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
  return 'VCS-' + token.toUpperCase()
}

export default function RecruitmentPage() {
  const [scrollProgress, setScrollProgress] = useState(0)
  const [typedHeading, setTypedHeading] = useState(headingPhrases[0])
  const [reduceMotion, setReduceMotion] = useState(false)
  const [isCompiling, setIsCompiling] = useState(false)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState('')
  const [emailNotice, setEmailNotice] = useState('')
  const matrixRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setReduceMotion(preference.matches)
    updatePreference()
    preference.addEventListener('change', updatePreference)
    return () => preference.removeEventListener('change', updatePreference)
  }, [])

  useEffect(() => {
    if (reduceMotion) {
      setTypedHeading(headingPhrases[0])
      return
    }

    let phraseIndex = 0
    let deleting = false
    let text = ''
    let timeout = 0
    setTypedHeading('')

    const tick = () => {
      const phrase = headingPhrases[phraseIndex]
      if (!deleting) {
        const next = phrase.slice(0, text.length + 1)
        text = next
        setTypedHeading(next)
        if (next.length === phrase.length) {
          deleting = true
          timeout = window.setTimeout(tick, 1500)
        } else {
          timeout = window.setTimeout(tick, 70)
        }
      } else {
        const next = text.slice(0, -1)
        text = next
        setTypedHeading(next)
        if (next.length === 0) {
          deleting = false
          phraseIndex = (phraseIndex + 1) % headingPhrases.length
          timeout = window.setTimeout(tick, 120)
        } else {
          timeout = window.setTimeout(tick, 40)
        }
      }
    }

    timeout = window.setTimeout(tick, 70)
    return () => window.clearTimeout(timeout)
  }, [reduceMotion])

  useEffect(() => {
    const targets = document.querySelectorAll<HTMLElement>('[data-scroll-reveal]')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion || !('IntersectionObserver' in window)) {
      targets.forEach(target => target.classList.add('is-visible'))
      return
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' })
    targets.forEach(target => observer.observe(target))
    return () => observer.disconnect()
  }, [draftId])

  useEffect(() => {
    const canvas = matrixRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let frame = 0
    let lastFrame = 0
    let width = 0
    let height = 0
    let drops: number[] = []
    const fontSize = 16
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.floor(width * ratio)
      canvas.height = Math.floor(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.font = fontSize + 'px "JetBrains Mono", monospace'
      drops = Array.from({ length: Math.ceil(width / fontSize) }, () => Math.random() * -height / fontSize)
    }
    const draw = (time: number) => {
      frame = window.requestAnimationFrame(draw)
      if (time - lastFrame < 90) return
      lastFrame = time
      context.fillStyle = 'rgba(5, 8, 5, .18)'
      context.fillRect(0, 0, width, height)
      context.fillStyle = '#39ff14'
      context.globalAlpha = 0.2
      drops.forEach((drop, column) => {
        const glyph = matrixGlyphs[Math.floor(Math.random() * matrixGlyphs.length)]
        context.fillText(glyph, column * fontSize, drop * fontSize)
        if (drop * fontSize > height && Math.random() > 0.975) drops[column] = 0
        else drops[column] += 0.55
      })
      context.globalAlpha = 1
    }
    resize()
    window.addEventListener('resize', resize)
    frame = window.requestAnimationFrame(draw)
    return () => {
      window.removeEventListener('resize', resize)
      window.cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    let frame = 0
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updateScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const range = document.documentElement.scrollHeight - window.innerHeight
        const progress = range > 0 ? (window.scrollY / range) * 100 : 0
        setScrollProgress(Math.min(100, Math.max(0, progress)))
        document.documentElement.style.setProperty(
          '--parallax-y',
          motionPreference.matches ? '0px' : Math.min(window.scrollY * 0.06, 72) + 'px',
        )
      })
    }
    window.addEventListener('scroll', updateScroll, { passive: true })
    window.addEventListener('resize', updateScroll)
    updateScroll()
    return () => {
      window.removeEventListener('scroll', updateScroll)
      window.removeEventListener('resize', updateScroll)
      if (frame) window.cancelAnimationFrame(frame)
      document.documentElement.style.setProperty('--parallax-y', '0px')
    }
  }, [])

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const updatePointer = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      document.documentElement.style.setProperty('--pointer-x', event.clientX + 'px')
      document.documentElement.style.setProperty('--pointer-y', event.clientY + 'px')
    }
    window.addEventListener('pointermove', updatePointer, { passive: true })
    return () => window.removeEventListener('pointermove', updatePointer)
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCompiling) return
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
    const invalid = controls.find(control => !control.checkValidity())
    if (invalid) {
      invalid.focus()
      invalid.reportValidity()
      return
    }

    if (!supabase) { setSubmitError('error: application service is not configured'); return }
    const values = new FormData(event.currentTarget)
    const applicationCode = makeDraftId()
    setIsCompiling(true)
    setSubmitError('')
    setEmailNotice('')
    try {
    const { error } = await supabase.from('recruitment_applications').insert({
      application_code: applicationCode,
      full_name: values.get('fullName'), contact: values.get('contact'), email: values.get('email'),
      scholar_number: values.get('scholarNumber'), branch: values.get('branch'), section: values.get('section'),
      vertical: values.get('vertical'), resume: values.get('resume') || null,
      codeforces: values.get('codeforces') || null, codechef: values.get('codechef') || null,
      leetcode: values.get('leetcode') || null,
    })
    if (error) { console.error('Supabase application insert failed:', error); setSubmitError(`error: submission failed (${error.code ?? 'unknown'}): ${error.message}`); return }

    try {
      const { error: emailError } = await supabase.functions.invoke('send-recruitment-confirmation', {
        body: { application_code: applicationCode },
      })
      if (emailError) throw emailError
    } catch (error) {
      console.error('Recruitment confirmation email failed:', error)
      setEmailNotice('Your application was received, but we could not send a confirmation email. Please contact Vision CSE if you need help.')
    }

    setDraftId(applicationCode)
    } catch {
      setSubmitError('error: could not connect to the application service. Please try again.')
    } finally {
      setIsCompiling(false)
    }
  }

  return <>
    <canvas className="matrix-rain" ref={matrixRef} aria-hidden="true" />
    <div className="boot-sequence" aria-hidden="true">
      <div className="boot-console">
        <span><b>[ OK ]</b> vision_cse.core loaded</span>
        <span><b>[ OK ]</b> recruitment.sh mounted</span>
        <span><b>[ READY ]</b> awaiting input<span className="boot-caret">_</span></span>
      </div>
    </div>
    <div className="scroll-progress" role="progressbar" aria-label="Page scroll progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(scrollProgress)}>
      <span style={{ transform: 'scaleX(' + scrollProgress / 100 + ')' }} />
    </div>
    <RecruitmentShell>
      <header className="application-intro" data-scroll-reveal>
        <div className="intro-brand">VISION CSE</div>
        <p>The Technical Society of MANIT Bhopal.</p>
        <div className="deadline-line"><span>deadline</span><strong>To be announced</strong></div>
      </header>

      <h1 className="application-title" aria-label="Initialize application" data-scroll-reveal><span className="typing-title" aria-hidden="true">{typedHeading}<span className="typing-cursor">█</span></span></h1>
      {draftId ? (
        <section className="terminal-success" role="status">
          <p className="success-title">&gt; compile complete</p>
          <pre><span>✓ application received</span>{'\n'}status: submitted</pre>
          {emailNotice && <p className="success-note" role="status">{emailNotice}</p>}
        </section>
      ) : (
        <form className="application-form" noValidate onSubmit={handleSubmit}>
          <section className="field-group" data-scroll-reveal>
            <h2>// identity</h2>
            <div className="field-grid">
              <label className="field" data-error="error: name is required and must be under 100 characters" data-scroll-reveal><span>&gt; enter_name: <b>*</b></span><input name="fullName" autoComplete="name" maxLength={99} required /></label>
              <label className="field" data-error="error: contact must be exactly 10 digits" data-scroll-reveal><span>&gt; enter_contact: <b>*</b></span><input name="contact" type="tel" inputMode="numeric" autoComplete="tel" pattern="[0-9]{10}" maxLength={10} required /></label>
              <label className="field" data-error="error: invalid email address" data-scroll-reveal><span>&gt; enter_email: <b>*</b></span><input name="email" type="email" autoComplete="email" required /></label>
            </div>
          </section>

          <section className="field-group" data-scroll-reveal>
            <h2>// academic_info</h2>
            <div className="field-grid">
              <label className="field" data-error="error: scholar_id is required" data-scroll-reveal><span>&gt; enter_scholar_id: <b>*</b></span><input name="scholarNumber" required /></label>
              <label className="field" data-error="error: choose a branch" data-scroll-reveal><span>&gt; select_branch: <b>*</b></span><select name="branch" defaultValue="" required><option value="" disabled>-- select branch --</option><option>CSE</option><option>MDS</option></select></label>
              <fieldset className="field" data-error="error: choose a section" data-scroll-reveal><legend>&gt; select_section: <b>*</b></legend><div className="choice-row">{sections.map(section => <label className="choice" key={section}><input type="radio" name="section" value={section} required /><span>{section}</span></label>)}</div></fieldset>
            </div>
          </section>

          <section className="field-group" data-scroll-reveal>
            <h2>// vertical</h2>
            <fieldset className="field domain-field" data-error="error: choose a vertical" data-scroll-reveal>
              <legend>&gt; select_vertical: <b>*</b></legend>
              <div className="vertical-options">{verticals.map(vertical => <label className="vertical-option" key={vertical.name}>
                <input type="radio" name="vertical" value={vertical.name} required />
                <span><strong>{vertical.name}</strong></span>
              </label>)}</div>
            </fieldset>
          </section>

          <section className="field-group" data-scroll-reveal>
            <h2>// resume</h2>
            <div className="field-grid">
              <label className="field" data-error="error: invalid resume URL" data-scroll-reveal><span>&gt; resume_url: <small className="optional-tag">optional</small></span><input name="resume" type="url" placeholder="https://" /></label>
            </div>
          </section>

          <section className="field-group" data-scroll-reveal>
            <h2>// coding_profiles <small className="optional-tag">optional</small></h2>
            <div className="field-grid links-grid">
              <label className="field" data-error="error: enter a profile ID" data-scroll-reveal><span>&gt; codeforces_id: </span><div className="profile-id-input"><span>codeforces.com/profile/</span><input name="codeforces" type="text" aria-label="Codeforces profile ID" /></div></label>
              <label className="field" data-error="error: enter a profile ID" data-scroll-reveal><span>&gt; codechef_id: </span><div className="profile-id-input"><span>codechef.com/users/</span><input name="codechef" type="text" aria-label="CodeChef profile ID" /></div></label>
              <label className="field" data-error="error: enter a profile ID" data-scroll-reveal><span>&gt; leetcode_id: </span><div className="profile-id-input"><span>leetcode.com/u/</span><input name="leetcode" type="text" aria-label="LeetCode profile ID" /></div></label>
            </div>
          </section>

          {submitError && <p role="alert" className="success-note">{submitError}</p>}
          <button className="submit-button" type="submit" disabled={isCompiling}>{isCompiling ? '[ SUBMITTING... ]' : '[ COMPILE & SUBMIT ]'}</button>
        </form>
      )}
    </RecruitmentShell>
  </>
}

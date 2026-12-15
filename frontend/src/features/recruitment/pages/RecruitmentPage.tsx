import { useEffect, useState } from 'react'
import RecruitmentShell from '../components/RecruitmentShell'

const sections = 'ABCDEFGHIJ'.split('')
const verticals = ['Technical', 'Technical + Sponsorship', 'Technical + Graphic Designer']

export default function RecruitmentPage() {
  const [scrollProgress, setScrollProgress] = useState(0)

  useEffect(() => {
    const revealTargets = document.querySelectorAll<HTMLElement>('[data-scroll-reveal]')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reducedMotion || !('IntersectionObserver' in window)) {
      revealTargets.forEach(target => target.classList.add('is-visible'))
    } else {
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        })
      }, { threshold: 0.12, rootMargin: '0px 0px -28px 0px' })

      revealTargets.forEach(target => observer.observe(target))
      return () => observer.disconnect()
    }
  }, [])

  useEffect(() => {
    let frame = 0
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')

    const updateScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight
        const progress = scrollableHeight > 0 ? (window.scrollY / scrollableHeight) * 100 : 0
        setScrollProgress(Math.min(100, Math.max(0, progress)))

        if (!motionPreference.matches) {
          const offset = Math.min(window.scrollY * 0.08, 96)
          document.documentElement.style.setProperty('--parallax-y', offset + 'px')
        } else {
          document.documentElement.style.setProperty('--parallax-y', '0px')
        }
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

  return <>
    <div className="scroll-progress" role="progressbar" aria-label="Page scroll progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(scrollProgress)}>
      <span style={{ transform: 'scaleX(' + scrollProgress / 100 + ')' }} />
    </div>
    <RecruitmentShell>
      <h1 data-scroll-reveal>Initialize application</h1>
      <form className="application-form" onSubmit={event => event.preventDefault()}>
        <div className="field-grid">
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; enter_name: <b>*</b></span><input name="fullName" autoComplete="name" required /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; enter_contact: <b>*</b></span><input name="contact" type="tel" autoComplete="tel" required /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; enter_email: <b>*</b></span><input name="email" type="email" autoComplete="email" required /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; enter_scholar_id: <b>*</b></span><input name="scholarNumber" required /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; select_branch: <b>*</b></span><select name="branch" defaultValue="" required><option value="" disabled>-- select branch --</option><option>CSE</option><option>MDS</option></select></label>
          <fieldset className="field scroll-reveal" data-scroll-reveal><legend>&gt; select_section: <b>*</b></legend><div className="choice-row">{sections.map(section => <label className="choice" key={section}><input type="radio" name="section" value={section} required /><span>{section}</span></label>)}</div></fieldset>
        </div>
        <fieldset className="field vertical-field scroll-reveal" data-scroll-reveal><legend>&gt; select_domain: <b>*</b></legend><div className="vertical-options">{verticals.map(vertical => <label className="vertical-option" key={vertical}><input type="radio" name="vertical" value={vertical} required /><span>{vertical}</span></label>)}</div></fieldset>
        <div className="field-grid links-grid">
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; resume_url:</span><input name="resume" type="url" placeholder="https://" /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; codeforces_url: <b>*</b></span><input name="codeforces" type="url" placeholder="https://" required /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; codechef_url: <b>*</b></span><input name="codechef" type="url" placeholder="https://" required /></label>
          <label className="field scroll-reveal" data-scroll-reveal><span>&gt; leetcode_url: <b>*</b></span><input name="leetcode" type="url" placeholder="https://" required /></label>
        </div>
        <button className="submit-button scroll-reveal" data-scroll-reveal type="submit">[ COMPILE &amp; SUBMIT ]</button>
      </form>
    </RecruitmentShell>
  </>
}

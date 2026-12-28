import type { ReactNode } from 'react'
import { SITE_EMAIL } from '../../../config/siteConfig'

export default function RecruitmentShell({ children }: { children: ReactNode }) {
  return <div className="recruitment-app">
    <header className="site-header">
      <div className="terminal-titlebar">
        <span className="terminal-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="terminal-filename">recruitment.sh</span>
        <img className="society-logo" src="/graphics/vision-mark.svg" alt="Vision CSE logo" />
      </div>
    </header>
    <main className="page-content">{children}</main>
    <footer className="site-footer">
      <span>help: <a className="help-contact" href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a></span>
      <span className="footer-easter-egg" tabIndex={0} aria-label="Hidden terminal command">&gt; sudo make it happen</span>
    </footer>
  </div>
}

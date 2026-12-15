import type { ReactNode } from 'react'

export default function RecruitmentShell({ children }: { children: ReactNode }) {
  return <div className="recruitment-app">
    <header className="site-header">
      <div className="terminal-titlebar">
        <span className="terminal-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="terminal-filename">recruitment.sh</span>
        <span className="terminal-brand">VISION CSE · MANIT BHOPAL</span>
      </div>
    </header>
    <main className="page-content">{children}</main>
    <footer className="site-footer">VISION CSE · MANIT BHOPAL</footer>
  </div>
}

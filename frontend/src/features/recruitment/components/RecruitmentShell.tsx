import type { ReactNode } from 'react'

export default function RecruitmentShell({ children }: { children: ReactNode }) {
  return <div className="recruitment-app">
    <header className="site-header"><span className="brand">VISION CSE</span><span className="college">MANIT BHOPAL</span></header>
    <main className="page-content">{children}</main>
    <footer className="site-footer">VISION CSE · MANIT BHOPAL</footer>
  </div>
}

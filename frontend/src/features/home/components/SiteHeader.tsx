import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useEventsUserAuth } from '../../events/context/EventsUserAuthContext'

interface SiteHeaderProps {
  scrolled?: boolean
  activeSection?: string
}

export default function SiteHeader({
  scrolled = true,
  activeSection = '',
}: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const { user } = useEventsUserAuth()
  const isHome = pathname === '/'

  const navLink = (hash: string, label: string) => {
    const active = isHome && activeSection === `#${hash}`
    if (isHome) {
      return (
        <a
          href={`#${hash}`}
          className={active ? 'is-active' : undefined}
          onClick={() => setMenuOpen(false)}
        >
          {label}
        </a>
      )
    }
    return (
      <Link to={`/#${hash}`} onClick={() => setMenuOpen(false)}>
        {label}
      </Link>
    )
  }

  return (
    <>
      <header className={`vc-navbar ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="vc-nav-inner">
          <Link to="/" className="vc-brand" aria-label="Vision CSE Home">
            <img className="vc-brand-logo" src="/graphics/vision-mark.svg" alt="Vision CSE logo" />
            <span className="vc-brand-word">VISION</span>
          </Link>

          <nav aria-label="Primary">
            <ul className="vc-nav-links">
              <li>{navLink('home', 'Home')}</li>
              <li>{navLink('placements', 'Placements')}</li>
              <li>{navLink('events', 'Events')}</li>
              <li>{navLink('about', 'About')}</li>
              <li>{navLink('gallery', 'Gallery')}</li>
              <li>
                <Link to="/team" className={pathname === '/team' ? 'is-active' : undefined}>
                  Team
                </Link>
              </li>
              <li>{navLink('arena', 'Arena')}</li>
              <li>{navLink('contact', 'Contact')}</li>
            </ul>
          </nav>

          <div className="vc-nav-right">
            <Link
              to={user ? '/portal' : '/login'}
              className="vc-btn vc-btn-ghost vc-btn-sm vc-nav-cta"
            >
              {user ? 'My Events' : 'Login'}
            </Link>
            <Link to="/recruitment" className="vc-btn vc-btn-primary vc-btn-sm vc-nav-cta">
              Recruitment →
            </Link>
            <button
              className="vc-menu-toggle"
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className={`vc-mobile-drawer ${menuOpen ? 'is-open' : ''}`} aria-label="Mobile navigation">
        {navLink('home', 'Home')}
        {navLink('placements', 'Placements')}
        {navLink('events', 'Events')}
        {navLink('about', 'About')}
        {navLink('gallery', 'Gallery')}
        <Link to="/team" onClick={() => setMenuOpen(false)}>Team</Link>
        {navLink('arena', 'Arena')}
        {navLink('contact', 'Contact')}
        <Link
          to={user ? '/portal' : '/login'}
          className="vc-btn vc-btn-ghost"
          onClick={() => setMenuOpen(false)}
        >
          {user ? 'My Events →' : 'Event Login →'}
        </Link>
        <Link to="/recruitment" className="vc-btn vc-btn-primary" onClick={() => setMenuOpen(false)}>
          Recruitment →
        </Link>
      </div>
    </>
  )
}

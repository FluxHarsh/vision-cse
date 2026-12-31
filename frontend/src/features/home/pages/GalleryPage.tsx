import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SITE_EMAIL } from '../../../config/siteConfig'
import { usePageSeo } from '../../../utils/usePageSeo'
import { GALLERY_PHOTOS, type GalleryPhoto } from '../data/siteData'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'
import '../styles/placements.css'

type GalleryFilter = 'all' | 'vision-party' | 'recruitment-2026' | 'webwizards' | 'codecrux1' | 'codecrux2' | 'maffick'

const FILTER_OPTIONS: ReadonlyArray<readonly [GalleryFilter, string]> = [
  ['all', 'All Highlights'],
  ['vision-party', 'Vision Party'],
  ['recruitment-2026', 'Recruitment 2026'],
  ['codecrux2', 'CodeCrux 2.0'],
  ['webwizards', 'WebVision'],
  ['codecrux1', 'CodeCrux 1.0'],
]

export default function GalleryPage() {
  usePageSeo({
    title: 'Gallery — Vision CSE | MANIT Bhopal',
    description:
      'Photos and highlights from Vision CSE at MANIT Bhopal — CodeCrux, WebVision, Recruitment 2026, farewell party, and society moments.',
    path: '/gallery',
  })
  const [searchParams, setSearchParams] = useSearchParams()
  const initialParam = searchParams.get('event')
  const validInitial: GalleryFilter =
    initialParam === 'vision-party' ||
    initialParam === 'recruitment-2026' ||
    initialParam === 'webwizards' ||
    initialParam === 'codecrux1' ||
    initialParam === 'codecrux2' ||
    initialParam === 'maffick'
      ? initialParam
      : 'all'

  const [galFilter, setGalFilter] = useState<GalleryFilter>(validInitial)
  const [lightboxState, setLightboxState] = useState<{ list: GalleryPhoto[]; index: number } | null>(null)

  useEffect(() => {
    if (!lightboxState) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxState(null)
      if (e.key === 'ArrowLeft') {
        setLightboxState((s) => (s ? { ...s, index: (s.index - 1 + s.list.length) % s.list.length } : null))
      }
      if (e.key === 'ArrowRight') {
        setLightboxState((s) => (s ? { ...s, index: (s.index + 1) % s.list.length } : null))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxState])

  const filteredPhotos = useMemo(
    () =>
      GALLERY_PHOTOS.filter((p) => {
        if (galFilter === 'all') return p.showInGeneral !== false
        return p.event === galFilter && p.showInGeneral !== false
      }),
    [galFilter],
  )

  const handleFilterChange = (val: GalleryFilter) => {
    setGalFilter(val)
    if (val === 'all') {
      setSearchParams({}, { replace: true })
    } else {
      setSearchParams({ event: val }, { replace: true })
    }
  }

  const currentLbPhoto = lightboxState ? lightboxState.list[lightboxState.index] : null

  return (
    <div className="vc-site">
      <SiteHeader scrolled />

      <main className="vc-subpage-main">
        <div className="vc-container">
          <div className="vc-section-head">
            <div>
              <div className="vc-kicker">photo gallery</div>
              <h1 className="vc-title" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.8rem)' }}>
                Moments From <span className="accent">Vision CSE.</span>
              </h1>
              <p className="vc-sub">
                Selected snapshots from Vision Party, workshops, and club highlights. Looking for full event albums? Open Past Events.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Link to="/past-events" className="vc-btn vc-btn-primary">View Past Events →</Link>
              <Link to="/" className="vc-btn vc-btn-ghost">← Back to Home</Link>
            </div>
          </div>

          <section aria-label="Photo Gallery">
            <div className="vc-team-section-head" style={{ marginBottom: 20 }}>
              <h2>Photo Highlights</h2>
              <span>{filteredPhotos.length} Photo{filteredPhotos.length === 1 ? '' : 's'}</span>
            </div>

            <div className="vc-filter-bar" role="tablist">
              {FILTER_OPTIONS.map(([val, lbl]) => (
                <button
                  key={val}
                  className={`vc-filter-btn ${galFilter === val ? 'is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={galFilter === val}
                  onClick={() => handleFilterChange(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="vc-gallery-grid">
              {filteredPhotos.length === 0 ? (
                <div className="vc-card" style={{ padding: 28, gridColumn: '1 / -1', textAlign: 'center', color: 'var(--vc-muted)' }}>
                  No photos in this category yet.
                </div>
              ) : (
                filteredPhotos.map((p, idx) => (
                  <button
                    key={p.id}
                    className="vc-gallery-tile"
                    type="button"
                    onClick={() => setLightboxState({ list: filteredPhotos, index: idx })}
                    aria-label={`Open photo: ${p.title}`}
                  >
                    <div className="vc-gallery-art">
                      {p.src ? (
                        <img
                          src={p.src}
                          alt={`${p.title} — ${p.eventLabel}`}
                          loading="lazy"
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                      ) : (
                        <div className="vc-gallery-art-badge">
                          <span>{p.eventLabel}</span>
                          <strong>{p.title}</strong>
                          <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>
                        </div>
                      )}
                    </div>
                    <div className="vc-gallery-caption">
                      <strong>{p.title}</strong>
                      <small>{p.eventLabel}</small>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>
        </div>
      </main>

      <footer className="vc-footer">
        <div className="vc-container vc-footer-bottom" style={{ paddingTop: 0 }}>
          <span>© {new Date().getFullYear()} Vision CSE — MANIT Bhopal.</span>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <Link to="/">Home</Link>
            <Link to="/past-events">Past Events</Link>
            <Link to="/team">Team</Link>
            <Link to="/recruitment">Recruitment</Link>
            <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
          </div>
        </div>
      </footer>

      {currentLbPhoto && lightboxState && (
        <div
          className="vc-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          onClick={(e) => { if (e.target === e.currentTarget) setLightboxState(null) }}
        >
          <div className="vc-lb-inner">
            <div className="vc-lb-stage">
              <div className="vc-gallery-art">
                {currentLbPhoto.src ? (
                  <img
                    src={currentLbPhoto.src}
                    alt={currentLbPhoto.title}
                    style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#050805' }}
                  />
                ) : (
                  <div className="vc-gallery-art-badge">
                    <span>{currentLbPhoto.eventLabel} · {currentLbPhoto.date}</span>
                    <strong style={{ fontSize: 'var(--fs-heading)' }}>{currentLbPhoto.title}</strong>
                    <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>
                  </div>
                )}
              </div>
            </div>
            <div className="vc-lb-bar">
              <div>
                <strong>{currentLbPhoto.title}</strong>
                <br />
                <span>
                  {currentLbPhoto.eventLabel} · {currentLbPhoto.date} ({lightboxState.index + 1} / {lightboxState.list.length})
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="vc-btn vc-btn-ghost vc-btn-sm"
                  type="button"
                  onClick={() => setLightboxState((s) => (s ? { ...s, index: (s.index - 1 + s.list.length) % s.list.length } : null))}
                >
                  ← Prev
                </button>
                <button
                  className="vc-btn vc-btn-ghost vc-btn-sm"
                  type="button"
                  onClick={() => setLightboxState((s) => (s ? { ...s, index: (s.index + 1) % s.list.length } : null))}
                >
                  Next →
                </button>
                <button className="vc-btn vc-btn-primary vc-btn-sm" type="button" onClick={() => setLightboxState(null)}>
                  Close ✕
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

import { useEffect, type ReactNode } from 'react'

export default function AdminModal({
  title,
  onClose,
  footer,
  children,
}: {
  title: string
  onClose: () => void
  footer?: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="vc-ea-modal-back"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="vc-ea-modal">
        <div className="vc-ea-modal-head">
          <h3>{title}</h3>
          <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="vc-ea-modal-body">{children}</div>
        {footer && <div className="vc-ea-modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

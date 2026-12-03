import { Camera, Download, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Photo } from './model'

function PreviewDialog({ photo, close }: { photo: Photo; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const download = useRef<HTMLAnchorElement>(null)
  const title = useId()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const modal = dialog.current!
    const url = URL.createObjectURL(photo.blob)
    image.current!.src = url
    download.current!.href = url
    modal.showModal()
    return () => { modal.close(); URL.revokeObjectURL(url) }
  }, [photo.blob])
  return <dialog ref={dialog} className="photo-preview" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close() }}>
    <header><h2 id={title}>Photo preview</h2><button type="button" autoFocus className="icon-button" aria-label="Close photo preview" onClick={close}><X size={20} aria-hidden /></button></header>
    <p className="photo-preview-name">{photo.name}</p>
    <div className="photo-preview-media">
      <img ref={image} alt={photo.name} hidden={failed} onError={() => setFailed(true)} />
      {failed && <p role="status">This browser cannot display this photo. You can still download the original.</p>}
    </div>
    <footer><a ref={download} className="secondary" download={photo.name}><Download size={16} aria-hidden /> Download original</a></footer>
  </dialog>
}

export default function PhotoPreview({ photo }: { photo: Photo }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const url = URL.createObjectURL(photo.blob)
    image.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [photo.blob])
  function close() {
    setOpen(false)
    window.requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  return <>
    <button type="button" ref={trigger} className="photo-preview-trigger" aria-haspopup="dialog"
      aria-label={`Preview photo: ${photo.name}`} onClick={() => setOpen(true)}>
      <img ref={image} alt="" loading="lazy" hidden={failed} onError={() => setFailed(true)} />
      {failed && <Camera size={20} aria-hidden />}
    </button>
    {open && <PreviewDialog photo={photo} close={close} />}
  </>
}

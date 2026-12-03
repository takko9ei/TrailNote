import { ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const storageLabels = {
  checking: 'Checking storage protection…',
  persistent: 'Persistent storage',
  standard: 'Default storage',
  unknown: 'Storage protection unknown',
  unavailable: 'Storage protection unavailable',
} as const

function browserStorage() {
  try { return navigator.storage }
  catch { return undefined }
}

export default function StorageStatus() {
  const [state, setState] = useState<keyof typeof storageLabels>('checking')
  const [requesting, setRequesting] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef(false)
  const canRequest = typeof browserStorage()?.persist === 'function'
  const cannotRequest = requesting || state === 'checking' || state === 'persistent'

  useEffect(() => {
    let active = true
    async function inspect() {
      const storage = browserStorage()
      if (typeof storage?.persisted !== 'function') {
        setState('unavailable')
        return
      }
      try {
        const persistent = await storage.persisted()
        if (active) setState(persistent ? 'persistent' : 'standard')
      } catch {
        if (active) setState('unknown')
      }
    }
    void inspect()
    return () => { active = false }
  }, [])

  async function requestProtection() {
    if (cannotRequest || pending.current) return
    const storage = browserStorage()
    if (typeof storage?.persist !== 'function') return
    pending.current = true
    setRequesting(true)
    setMessage('')
    try {
      // Run in the button's click task, before any asynchronous work.
      const granted = await storage.persist()
      setState(granted ? 'persistent' : 'standard')
      if (!granted) setMessage('Your browser did not grant persistent storage.')
    } catch {
      setMessage('TrailNote could not request persistent storage. You can still download a backup.')
    } finally {
      pending.current = false
      setRequesting(false)
    }
  }

  return <section className="tn-data-card tn-storage" aria-labelledby="tn-storage-heading">
    <span className="tn-data-icon"><ShieldCheck size={21} aria-hidden /></span>
    <div className="tn-storage-copy">
      <h2 id="tn-storage-heading">Device storage</h2>
      <p>TrailNote keeps records in this browser profile. Persistent storage protects this site against automatic browser cleanup. It cannot prevent manually clearing site data or losing this device. Keep a separate backup.</p>
      <div className="tn-storage-status" role="status" aria-atomic="true">
        <strong>{requesting ? 'Requesting storage protection…' : storageLabels[state]}</strong>
        {message && <p>{message}</p>}
      </div>
      {!canRequest && state !== 'checking' && state !== 'persistent' && <p>This browser does not let TrailNote request storage protection.</p>}
    </div>
    {canRequest && <button type="button" className="secondary" aria-disabled={cannotRequest} onClick={() => void requestProtection()}>Request storage protection</button>}
  </section>
}

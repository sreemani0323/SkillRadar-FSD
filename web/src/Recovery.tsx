import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

/** Shown once, right after the code is made. Only a hash of it is stored, so it can't be shown again. */
export function RecoveryNotice() {
  const qc = useQueryClient()
  const { data: code } = useQuery<string | null>({ queryKey: ['recovery'], queryFn: () => null, enabled: false, initialData: null, gcTime: Infinity })
  const [copied, setCopied] = useState(false)
  if (!code) return null
  return (
    <aside className="recovery" aria-label="Recovery code">
      <h2>Save your recovery code</h2>
      <p>If you forget your password, this is the only way back in. It’s shown just this once.</p>
      <p><code>{code}</code></p>
      <div className="actions">
        <button className="button plain" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy code'}</button>
        <button className="button" onClick={() => qc.setQueryData(['recovery'], null)}>I’ve saved it</button>
      </div>
    </aside>
  )
}

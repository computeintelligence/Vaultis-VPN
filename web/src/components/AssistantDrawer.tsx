import { useState } from 'react';
import { api, describeError, type AssistantConfigResult } from '../api/vaultis';
import { useApi } from '../hooks/useApi';
import { ErrorNote } from './ui';

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Natural-language configuration: the user describes what they want, the
 * assistant turns it into a node, a shield setting and split-tunnel rules, and
 * the new configuration is issued by the same code path as the device page.
 */
export default function AssistantDrawer() {
  const devices = useApi(() => api.listDevices());
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AssistantConfigResult | null>(null);

  const chosen = deviceId || devices.data?.devices[0]?.id || '';

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const text = prompt.trim();
    if (!chosen || text.length < 3 || busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await api.configureInPlainEnglish(text, chosen));
      setPrompt('');
      devices.reload();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="fab" onClick={() => setOpen(true)} aria-haspopup="dialog">
        ✦ Ask Vaultis
      </button>

      {open && (
        <div className="drawer" role="dialog" aria-modal="true" aria-label="AI network assistant">
          <div className="panel">
            <div className="inline">
              <div className="h3 growx">AI network assistant</div>
              <button type="button" className="linkbtn" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>

            <div className="sub">
              Say what you want in plain English — the node, the DNS shield and split-tunnel exclusions are
              applied to the device you pick.
            </div>

            {(devices.data?.devices.length ?? 0) === 0 ? (
              <div className="state">
                <span className="sp">✦</span>
                <span>Add a device first — the assistant configures a device, not an account.</span>
              </div>
            ) : (
              <form className="stack" onSubmit={send}>
                <div className="fld">
                  <label htmlFor="assistant-device">Device</label>
                  <select
                    id="assistant-device"
                    value={chosen}
                    onChange={(event) => setDeviceId(event.target.value)}
                  >
                    {(devices.data?.devices ?? []).map((device) => (
                      <option key={device.id} value={device.id}>
                        {device.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="assistant-prompt">What should change?</label>
                  <input
                    id="assistant-prompt"
                    placeholder="Fastest European node for streaming, block phishing, exclude 192.168.0.0/16"
                    value={prompt}
                    maxLength={300}
                    onChange={(event) => setPrompt(event.target.value)}
                  />
                </div>
                <button className="btn" type="submit" disabled={busy || !chosen}>
                  {busy ? 'Applying…' : 'Preview and apply'}
                </button>
              </form>
            )}

            {error && <ErrorNote message={error} />}

            {result && (
              <div className="stack">
                <div className="state ok" role="status">
                  <span className="sp">✓</span>
                  <span>{result.reply}</span>
                </div>
                <div className="log">
                  {result.actions.map((action) => (
                    <div key={action}>
                      {action}
                      <em className="g">{result.intentSource === 'ai' ? 'AI' : 'rules'}</em>
                    </div>
                  ))}
                </div>
                {result.config && result.fileName && (
                  <>
                    <div className="cfg" aria-label="New WireGuard configuration">
                      {result.config}
                    </div>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => download(result.fileName!, result.config!)}
                    >
                      Download new .conf
                    </button>
                    {result.qrDataUrl && (
                      <img
                        src={result.qrDataUrl}
                        alt="WireGuard configuration QR code"
                        width={240}
                        height={240}
                      />
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

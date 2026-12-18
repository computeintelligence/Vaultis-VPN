import { useEffect, useRef, useState } from 'react';
import { api, describeError } from '../api/vaultis';
import { addChatMessage, useChatMessages } from '../session/store';

const SUGGESTIONS = [
  'Route my browser through London, keep my banking app outside the VPN and block trackers',
  'Turn on multi-hop',
  'Use OpenVPN and turn on the kill switch',
];

export default function Assistant() {
  const messages = useChatMessages();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.title = 'Assistant · Vaultis';
  }, []);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages, busy]);

  async function send(value?: string) {
    const request = (value ?? text).trim();
    if (!request || busy) return;

    setText('');
    setBusy(true);
    addChatMessage({ role: 'user', text: request });

    try {
      const plan = await api.assistantInterpret(request);
      let reply = plan.reply;
      let applied: string[] = [];

      if (Object.keys(plan.changes ?? {}).length > 0) {
        try {
          const result = await api.assistantApply(plan.changes);
          applied = result.applied.map((item) => item.label);
        } catch (cause) {
          reply = `${plan.reply} — but it could not be saved: ${describeError(cause)}`;
        }
      }

      addChatMessage({ role: 'assistant', text: reply, applied });
    } catch (cause) {
      addChatMessage({ role: 'assistant', text: describeError(cause) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="chat" ref={scroller} aria-live="polite">
        {messages.length === 0 && (
          <div className="m a">Tell me what you want and I will set it up. Try one of the examples below.</div>
        )}
        {messages.map((message) => (
          <div className={`m ${message.role === 'user' ? 'u' : 'a'}`} key={message.id}>
            {message.text}
            {message.applied && message.applied.length > 0 && (
              <>
                <br />
                <b>
                  {message.applied.map((label, index) => (
                    <span key={label}>
                      {index > 0 && <br />}
                      {label}
                    </span>
                  ))}
                </b>
              </>
            )}
          </div>
        ))}
        {busy && <div className="m a">Working on it…</div>}
      </div>

      <div className="sug">
        {SUGGESTIONS.map((suggestion) => (
          <button key={suggestion} type="button" onClick={() => void send(suggestion)} disabled={busy}>
            {suggestion}
          </button>
        ))}
      </div>

      <form
        className="send"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label="Request"
          placeholder="e.g. Route my browser through London and block trackers"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={400}
        />
        <button type="submit" disabled={busy}>
          Send
        </button>
      </form>
      <div className="sub">This conversation stays in your browser session. Only the settings you confirm are saved.</div>
    </>
  );
}

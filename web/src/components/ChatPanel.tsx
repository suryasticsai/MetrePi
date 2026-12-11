import { useState, type FormEvent } from 'react';
import { formatTime, initials, type ChatMessage } from '../lib/chat';
import { BusyButton } from './ui';
import { SendIcon } from './Icons';
import type { Role } from '../lib/types';

interface Props {
  myRole: Role;
  messages: ChatMessage[];
  onSend: (text: string) => void;
  disabled?: boolean;
}

/** Left/right chat bubbles with sender names, shared by passenger and driver. */
export function ChatPanel({ myRole, messages, onSend, disabled }: Props) {
  const [text, setText] = useState('');

  const [sending, setSending] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText('');
    setSending(true);
    setTimeout(() => setSending(false), 450);
  }

  return (
    <div className="card chat-panel">
      <h3>Chat</h3>
      <div className="chat-log" aria-live="polite">
        {messages.length === 0 ? (
          <p className="hint">No messages yet. Say hello.</p>
        ) : (
          messages.map((m) => {
            const mine = m.role === myRole;
            return (
              <div key={m.id} className={`msg ${mine ? 'me' : 'them'}`}>
                <div className="msg-av">{initials(m.name)}</div>
                <div className="msg-body">
                  <div className="msg-who">
                    {mine ? 'You' : m.name} · {m.role}
                  </div>
                  <div className={`bubble ${mine ? 'me' : 'them'}`}>{m.text}</div>
                  <div className="msg-time">{formatTime(m.ts)}</div>
                </div>
              </div>
            );
          })
        )}
      </div>
      {disabled && <p className="hint">Waiting for the realtime connection. Messages send as soon as it opens.</p>}
      <form className="chat-input" onSubmit={submit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message the other side…"
          maxLength={500}
          disabled={disabled}
          aria-label="Message"
        />
        <BusyButton type="submit" className="primary" busy={sending} busyLabel="Sending…" disabled={disabled || !text.trim()}>
          <SendIcon size={15} /> Send
        </BusyButton>
      </form>
    </div>
  );
}

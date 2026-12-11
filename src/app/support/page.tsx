'use client';

import { useMemo, useState } from 'react';
import Icon from '@/components/ui/Icon';
import { Badge, Button, Empty, PageHead, ui, type Tone } from '@/components/ui/kit';
import { useHospital } from '@/lib/HospitalContext';
import { formatDay, formatTime, isoDay, parseDate } from '@/lib/dates';
import type { SupportMessage } from '@/types';
import styles from './support.module.css';

type Thread = {
  id: string;
  phone: string;
  name: string;
  channel: string;
  status: SupportMessage['status'];
  messages: SupportMessage[];
  last: SupportMessage;
};

const STATUS_TONE: Record<SupportMessage['status'], Tone> = { Open: 'warn', Replied: 'info', Resolved: 'ok' };

/** One conversation per patient phone number. */
function toThreads(all: SupportMessage[]): Thread[] {
  const map = new Map<string, SupportMessage[]>();
  for (const m of all) map.set(m.phone, [...(map.get(m.phone) ?? []), m]);
  return [...map.values()]
    .map((msgs) => {
      const messages = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
      const first = messages.find((m) => m.is_incoming) ?? messages[0];
      const last = messages[messages.length - 1];
      const status: SupportMessage['status'] = messages.some((m) => m.status === 'Open')
        ? 'Open'
        : messages.every((m) => m.status === 'Resolved')
          ? 'Resolved'
          : 'Replied';
      return { id: first.id, phone: first.phone, name: first.patient_name, channel: first.channel, status, messages, last };
    })
    .sort((a, b) => (a.status === 'Open') === (b.status === 'Open') ? b.last.created_at.localeCompare(a.last.created_at) : a.status === 'Open' ? -1 : 1);
}

export default function SupportPage() {
  const { supportMessages, replyToSupport, resolveSupport, report } = useHospital();
  const threads = useMemo(() => toThreads(supportMessages), [supportMessages]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const active = threads.find((t) => t.id === activeId) ?? threads[0];
  const openCount = threads.filter((t) => t.status === 'Open').length;

  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!active || !reply.trim() || sending) return;
    setSending(true);
    try {
      await replyToSupport(active.id, reply);
      setReply('');
    } catch (e) {
      report(e);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <PageHead title="Patient support" />

      {threads.length === 0 ? (
        <div className={ui.panel}>
          <Empty>No patient messages yet.</Empty>
        </div>
      ) : (
        <div className={styles.panel}>
          <aside className={styles.inbox} aria-label="Conversations">
            <h2 className={styles.inboxTitle}>Inbox · {openCount}</h2>
            <ul className={styles.threads}>
              {threads.map((t) => {
                const firstIn = t.messages.find((m) => m.is_incoming) ?? t.last;
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      className={styles.thread}
                      aria-current={t.id === active?.id || undefined}
                      onClick={() => {
                        setActiveId(t.id);
                        setReply('');
                      }}
                    >
                      <span className={styles.threadTop}>
                        <span className={styles.threadName}>{t.name}</span>
                        {t.status === 'Open' && <span className={styles.dot} aria-label="Needs a reply" />}
                      </span>
                      <span className={styles.threadText}>{firstIn.message}</span>
                      <span className={styles.threadDate}>{formatDay(t.last.created_at)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {active && (
            <section className={styles.conversation} aria-label={`Conversation with ${active.name}`}>
              <header className={styles.convHead}>
                <div>
                  <h2 className={styles.convName}>{active.name}</h2>
                  <a href={`tel:${active.phone.replace(/\s/g, '')}`} className={styles.convPhone}>
                    <Icon name="phone" />
                    {active.phone}
                    <span aria-hidden="true">·</span>
                    {active.channel}
                  </a>
                </div>
                <Badge tone={STATUS_TONE[active.status]}>{active.status}</Badge>
              </header>

              <ol className={styles.messages}>
                {active.messages.map((m, i) => {
                  const prev = active.messages[i - 1];
                  const newDay = !prev || isoDay(parseDate(prev.created_at)) !== isoDay(parseDate(m.created_at));
                  return (
                    <li key={m.id} className={styles.messageRow} data-out={!m.is_incoming || undefined}>
                      {newDay && <p className={styles.day}>{formatDay(m.created_at)}</p>}
                      <div className={styles.bubble}>
                        <p>{m.message}</p>
                        <time className={styles.time} dateTime={m.created_at}>
                          {m.is_incoming ? '' : 'Reception · '}
                          {formatTime(m.created_at)}
                        </time>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <form
                className={styles.compose}
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
              >
                <label className={styles.srOnly} htmlFor="support-reply">
                  Reply to {active.name}
                </label>
                <textarea
                  id="support-reply"
                  className={`${ui.textarea} ${styles.replyField}`}
                  placeholder="Write a reply…"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <div className={styles.composeActions}>
                  {active.status !== 'Resolved' && (
                    <Button variant="ghost" onClick={() => resolveSupport(active.id).catch(report)}>
                      Mark resolved
                    </Button>
                  )}
                  <Button variant="primary" type="submit" icon="send-white" disabled={!reply.trim() || sending}>
                    Send reply
                  </Button>
                </div>
              </form>
            </section>
          )}
        </div>
      )}
    </>
  );
}

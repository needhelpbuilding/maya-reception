'use client';

import { useMemo, useState } from 'react';
import BookingEnquiries from '@/components/enquiries/BookingEnquiries';
import Dialog from '@/components/ui/Dialog';
import Icon from '@/components/ui/Icon';
import { Badge, Button, Empty, PageHead, SearchField, ui, type Tone } from '@/components/ui/kit';
import { useHospital } from '@/lib/HospitalContext';
import { formatDay, formatTime } from '@/lib/dates';
import type { Inquiry } from '@/types';
import styles from './inquiries.module.css';

const STATUS_TONE: Record<Inquiry['status'], Tone> = {
  New: 'bad',
  Open: 'warn',
  'In Progress': 'warn',
  Resolved: 'ok',
  Closed: 'muted',
};

export default function InquiriesPage() {
  const { inquiries } = useHospital();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const selected = inquiries.find((i) => i.id === openId) ?? null;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rank = (s: Inquiry['status']) => ['New', 'Open', 'In Progress', 'Resolved', 'Closed'].indexOf(s);
    return inquiries
      .filter((i) => !q || `${i.sender_name} ${i.sender_phone} ${i.sender_email ?? ''} ${i.category} ${i.message}`.toLowerCase().includes(q))
      .sort((a, b) => rank(a.status) - rank(b.status) || b.created_at.localeCompare(a.created_at));
  }, [inquiries, query]);

  return (
    <>
      <PageHead title="Website enquiries" />

      <BookingEnquiries />

      <h2 className={`${ui.sectionTitle} ${styles.section}`}>General inquiries</h2>
      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search by sender, phone or topic" />
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '17%' }}>Sender</th>
              <th style={{ width: '18%' }}>Category</th>
              <th style={{ width: '27%' }}>Message</th>
              <th style={{ width: '14%' }}>Contact</th>
              <th style={{ width: '11%' }}>Status</th>
              <th style={{ width: '13%' }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td data-main>
                  <span className={ui.primaryText}>{i.sender_name}</span>
                  <span className={ui.altMuted}>{i.sender_email ?? `${formatDay(i.created_at)}, ${formatTime(i.created_at)}`}</span>
                </td>
                <td data-label="Category">
                  <Badge tone="info">{i.category}</Badge>
                </td>
                <td data-label="Message">
                  <span className={styles.excerpt}>{i.message}</span>
                </td>
                <td data-label="Contact">
                  <a href={`tel:${i.sender_phone.replace(/\s/g, '')}`} className={styles.phone}>
                    <Icon name="phone" />
                    {i.sender_phone}
                  </a>
                </td>
                <td data-label="Status">
                  <Badge tone={STATUS_TONE[i.status]}>{i.status}</Badge>
                </td>
                <td data-actions>
                  <div className={ui.cellActions}>
                    <Button variant="ghost" small onClick={() => setOpenId(i.id)}>
                      Open details
                      <Icon name="chevron-small" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>{query.trim() ? `No inquiry matches “${query.trim()}”.` : 'No inquiries from the website yet.'}</Empty>}
      </div>

      <InquiryDialog inquiry={selected} onClose={() => setOpenId(null)} />
    </>
  );
}

function InquiryDialog({ inquiry, onClose }: { inquiry: Inquiry | null; onClose: () => void }) {
  const { updateInquiryStatus, report } = useHospital();
  if (!inquiry) return null;
  const done = inquiry.status === 'Resolved' || inquiry.status === 'Closed';
  const wa = `https://wa.me/${inquiry.sender_phone.replace(/\D/g, '')}`;
  return (
    <Dialog
      open
      title={inquiry.sender_name}
      description={`${inquiry.category} · ${formatDay(inquiry.created_at)}, ${formatTime(inquiry.created_at)}`}
      onClose={onClose}
      footer={
        done ? (
          <>
            <Button variant="ghost" onClick={() => updateInquiryStatus(inquiry.id, 'Open').catch(report)}>
              Reopen
            </Button>
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          </>
        ) : (
          <>
            {inquiry.status === 'New' && (
              <Button variant="ghost" onClick={() => updateInquiryStatus(inquiry.id, 'In Progress').catch(report)}>
                Mark in progress
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() =>
                updateInquiryStatus(inquiry.id, 'Resolved')
                  .then(onClose)
                  .catch(report)
              }
            >
              Mark resolved
            </Button>
          </>
        )
      }
    >
      <p className={styles.message}>{inquiry.message}</p>
      <dl className={ui.facts}>
        <div>
          <dt>Phone</dt>
          <dd>
            <a href={`tel:${inquiry.sender_phone.replace(/\s/g, '')}`} className={styles.phone}>
              {inquiry.sender_phone}
            </a>
            {' · '}
            <a href={wa} target="_blank" rel="noopener noreferrer" className={styles.phone}>
              WhatsApp
            </a>
          </dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{inquiry.sender_email ? <a href={`mailto:${inquiry.sender_email}`} className={styles.phone}>{inquiry.sender_email}</a> : 'Not given'}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={STATUS_TONE[inquiry.status]} small>
              {inquiry.status}
            </Badge>
          </dd>
        </div>
        <div>
          <dt>Handled by</dt>
          <dd>{inquiry.assigned_to ?? 'Not assigned'}</dd>
        </div>
      </dl>
    </Dialog>
  );
}

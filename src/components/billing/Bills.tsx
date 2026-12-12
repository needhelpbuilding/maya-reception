'use client';

import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, Field, IconButton, SearchField, ui, type Tone } from '@/components/ui/kit';
import { useHospital, useToday } from '@/lib/HospitalContext';
import { dayFromToday, formatDay, rupees, todayIso } from '@/lib/dates';
import type { Invoice, PaymentRecord } from '@/types';
import styles from './Bills.module.css';

const TONE: Record<Invoice['status'], Tone> = { Unpaid: 'warn', 'Partly paid': 'info', Paid: 'ok', Cancelled: 'muted' };
const due = (i: Invoice) => i.total - i.amount_paid;

export default function Bills({ onReceipt }: { onReceipt: (p: PaymentRecord) => void }) {
  const { invoices } = useHospital();
  const today = useToday();
  const [query, setQuery] = useState('');
  const [collecting, setCollecting] = useState<Invoice | null>(null);
  const [cancelling, setCancelling] = useState<Invoice | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((i) => !q || `${i.invoice_number} ${i.patient_name} ${i.patient_phone}`.toLowerCase().includes(q));
  }, [invoices, query]);

  return (
    <>
      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search bills or patients" />
      </div>
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '24%' }}>Bill</th>
              <th style={{ width: '22%' }}>Patient</th>
              <th style={{ width: '15%' }}>Amount</th>
              <th style={{ width: '16%' }}>Status</th>
              <th style={{ width: '23%' }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => {
              const open = i.status === 'Unpaid' || i.status === 'Partly paid';
              const late = open && !!today && i.due_date < today;
              return (
                <tr key={i.id}>
                  <td data-main>
                    <span className={ui.primaryText} style={{ color: 'var(--navy-800)' }}>
                      {i.invoice_number}
                    </span>
                    <span className={ui.altMuted}>{i.items.map((x) => x.label).join(', ')}</span>
                  </td>
                  <td data-label="Patient">
                    <span>
                      <span className={ui.primaryText}>{i.patient_name}</span>
                      <span className={ui.altMuted}>{formatDay(i.created_at)}</span>
                    </span>
                  </td>
                  <td data-label="Amount">
                    <span>
                      <span className={ui.amount}>{rupees(i.total)}</span>
                      {i.amount_paid > 0 && open && <span className={ui.altMuted}>{rupees(due(i))} left</span>}
                    </span>
                  </td>
                  <td data-label="Status">
                    <span>
                      <Badge tone={late ? 'bad' : TONE[i.status]}>{late ? 'Overdue' : i.status}</Badge>
                      {open && <span className={ui.altMuted}>Due {formatDay(i.due_date)}</span>}
                    </span>
                  </td>
                  <td data-actions>
                    {open && (
                      <div className={ui.cellActions}>
                        <Button variant="soft" icon="nav-receipt-active" onClick={() => setCollecting(i)}>
                          Collect
                        </Button>
                        {i.amount_paid === 0 && <IconButton icon="action-cancel" tone="danger" label={`Cancel ${i.invoice_number}`} onClick={() => setCancelling(i)} />}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>{query.trim() ? `No bill matches “${query.trim()}”.` : 'No bills yet. Create one for tests, procedures or a hospital stay.'}</Empty>}
      </div>

      {collecting && <CollectDialog invoice={collecting} onClose={() => setCollecting(null)} onReceipt={onReceipt} />}
      {cancelling && <CancelBillDialog invoice={cancelling} onClose={() => setCancelling(null)} />}
    </>
  );
}

type Line = { key: number; label: string; amount: string };

export function CreateBillDialog({ onClose }: { onClose: () => void }) {
  const { patients, createInvoice } = useHospital();
  const [patient, setPatient] = useState(patients[0]?.id ?? '');
  const [lines, setLines] = useState<Line[]>([{ key: 0, label: '', amount: '' }]);
  const [dueDate, setDueDate] = useState(dayFromToday(7));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const set = (key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <Dialog
      open
      wide
      title="Create bill"
      description="The patient gets the bill number, amount and due date on WhatsApp and email. The list of items is only in their dashboard."
      onClose={onClose}
      onSubmit={async () => {
        const items = lines.filter((l) => l.label.trim() || l.amount).map((l) => ({ label: l.label.trim(), amount: Number(l.amount) }));
        if (items.length === 0 || items.some((i) => !i.label || !(i.amount > 0))) return setError('Give every line a name and an amount.');
        await createInvoice({ patientId: patient, items, dueDate, note: note.trim() || undefined });
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!patient}>
            Save and send bill
          </Button>
        </>
      }
    >
      <div className={ui.form}>
        <Field label="Patient">
          <Select variant="form" label="Patient" value={patient} options={patients.map((p) => ({ value: p.id, label: `${p.full_name} · ${p.patient_id_display}` }))} onChange={setPatient} />
        </Field>
        <Field label="Pay by">
          <input className={ui.input} type="date" required min={todayIso()} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <fieldset className={`${ui.full} ${styles.lines}`}>
          <legend className={ui.fieldLabel}>Items</legend>
          {lines.map((l, i) => (
            <div key={l.key} className={styles.line}>
              <input className={ui.input} aria-label={`Item ${i + 1}`} placeholder="Ultrasound, room charge…" maxLength={120} value={l.label} onChange={(e) => set(l.key, { label: e.target.value })} />
              <input
                className={ui.input}
                aria-label={`Amount for item ${i + 1} in rupees`}
                placeholder="₹"
                inputMode="decimal"
                value={l.amount}
                onChange={(e) => set(l.key, { amount: e.target.value.replace(/[^\d.]/g, '').slice(0, 9) })}
              />
              <IconButton icon="action-cancel" tone="danger" label={`Remove item ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))} />
            </div>
          ))}
          <div className={styles.linesFoot}>
            <Button variant="ghost" small icon="plus" disabled={lines.length >= 40} onClick={() => setLines((all) => [...all, { key: all[all.length - 1].key + 1, label: '', amount: '' }])}>
              Add item
            </Button>
            <p className={styles.total}>
              Total <strong>{rupees(total)}</strong>
            </p>
          </div>
        </fieldset>
        <Field label="Note" full>
          <input className={ui.input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional, for the hospital’s records" />
        </Field>
        {error && (
          <p className={`${ui.error} ${ui.full}`} role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function CollectDialog({ invoice, onClose, onReceipt }: { invoice: Invoice; onClose: () => void; onReceipt: (p: PaymentRecord) => void }) {
  const { collectInvoice } = useHospital();
  const [amount, setAmount] = useState(String(due(invoice)));
  const [method, setMethod] = useState<'Cash' | 'UPI' | 'Card'>('Cash');
  const [ref, setRef] = useState('');
  const [error, setError] = useState('');
  return (
    <Dialog
      open
      title={`Collect on ${invoice.invoice_number}`}
      description={`${invoice.patient_name} · ${rupees(due(invoice))} due. The receipt is sent to the patient.`}
      onClose={onClose}
      onSubmit={async () => {
        const value = Number(amount);
        if (!(value > 0) || value > due(invoice)) return setError(`Enter an amount up to ${rupees(due(invoice))}.`);
        if (method !== 'Cash' && !ref.trim()) return setError(`Enter the ${method} transaction reference.`);
        const receipt = await collectInvoice(invoice.id, value, method, ref.trim() || undefined);
        onClose();
        onReceipt(receipt);
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Save and print
          </Button>
        </>
      }
    >
      <div className={ui.form}>
        <Field label="Amount (₹)">
          <input className={ui.input} required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))} />
        </Field>
        <Field label="Method">
          <Select variant="form" label="Method" value={method} options={(['Cash', 'UPI', 'Card'] as const).map((m) => ({ value: m, label: m }))} onChange={setMethod} />
        </Field>
        {method !== 'Cash' && (
          <Field label="Transaction reference" full>
            <input className={ui.input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR or card slip number" />
          </Field>
        )}
        {error && (
          <p className={`${ui.error} ${ui.full}`} role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function CancelBillDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const { cancelInvoice } = useHospital();
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      title={`Cancel ${invoice.invoice_number}?`}
      description={`${invoice.patient_name} · ${rupees(invoice.total)}. Their dashboard will show it as cancelled.`}
      onClose={onClose}
      onSubmit={async () => {
        if (!reason.trim()) return;
        await cancelInvoice(invoice.id, reason.trim());
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep bill
          </Button>
          <Button variant="danger" type="submit">
            Cancel bill
          </Button>
        </>
      }
    >
      <Field label="Reason">
        <input className={ui.input} required maxLength={150} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}

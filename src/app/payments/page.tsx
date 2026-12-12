'use client';

import Image from 'next/image';
import { useMemo, useState } from 'react';
import Bills, { CreateBillDialog } from '@/components/billing/Bills';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, Field, Metrics, PageHead, SearchField, Tabs, ui, type Tone } from '@/components/ui/kit';
import { useHospital, useToday } from '@/lib/HospitalContext';
import { formatDay, formatTime, rupees, sameDay } from '@/lib/dates';
import type { PaymentRecord } from '@/types';
import styles from './payments.module.css';
import emblem from '../../../public/Purple Caduceus Laurel Monogram.png';

const STATUS_TONE: Record<PaymentRecord['payment_status'], Tone> = {
  Completed: 'ok',
  Pending: 'warn',
  Failed: 'bad',
  Refunded: 'muted',
};

const methodLabel = (m: PaymentRecord['payment_method']) => (m === 'Online - Razorpay' ? 'Online' : m);

export default function BillingPage() {
  const { payments, invoices } = useHospital();
  const [view, setView] = useState<'bills' | 'receipts'>('receipts');
  const [billing, setBilling] = useState(false);
  const today = useToday();
  const [query, setQuery] = useState('');
  const [recording, setRecording] = useState(false);
  const [printing, setPrinting] = useState<PaymentRecord | null>(null);

  const todays = payments.filter((p) => p.payment_status === 'Completed' && sameDay(p.payment_date, today));
  const sum = (list: PaymentRecord[]) => list.reduce((s, p) => s + p.amount, 0);
  const digital = todays.filter((p) => p.payment_method !== 'Cash');
  const unpaid = invoices.filter((i) => i.status === 'Unpaid' || i.status === 'Partly paid').reduce((s, i) => s + i.total - i.amount_paid, 0);
  const cash = todays.filter((p) => p.payment_method === 'Cash');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return payments
      .filter(
        (p) =>
          !q ||
          p.receipt_number.toLowerCase().includes(q) ||
          p.patient_name.toLowerCase().includes(q) ||
          (p.transaction_ref ?? '').toLowerCase().includes(q) ||
          (digits.length >= 3 && p.patient_phone.replace(/\D/g, '').includes(digits)),
      )
      .sort((a, b) => b.payment_date.localeCompare(a.payment_date));
  }, [payments, query]);

  return (
    <>
      <PageHead title="Billing">
        <Button variant="primary" icon="plus" onClick={() => setBilling(true)}>
          Create bill
        </Button>
        <Button variant="ghost" onClick={() => setRecording(true)}>
          Record collection
        </Button>
      </PageHead>

      <Metrics
        items={[
          { label: 'Collected today', value: rupees(sum(todays)), tone: '1' },
          { label: 'Unpaid bills', value: rupees(unpaid), tone: 'soft' },
          { label: 'UPI and card', value: rupees(sum(digital)), tone: '2' },
          { label: 'Cash in drawer', value: rupees(sum(cash)), tone: 'soft' },
        ]}
      />

      <Tabs
        label="Show"
        value={view}
        onChange={setView}
        options={[
          { value: 'receipts', label: 'Receipts' },
          { value: 'bills', label: `Bills (${invoices.filter((i) => i.status !== 'Paid' && i.status !== 'Cancelled').length} open)` },
        ]}
      />

      {view === 'bills' ? (
        <Bills onReceipt={setPrinting} />
      ) : (
        <>
      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search receipts or patients" />
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '16%' }}>Receipt</th>
              <th style={{ width: '26%' }}>Patient</th>
              <th style={{ width: '12%' }}>Amount</th>
              <th style={{ width: '12%' }}>Method</th>
              <th style={{ width: '14%' }}>Status</th>
              <th style={{ width: '20%' }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td data-main>
                  <span className={ui.primaryText} style={{ color: 'var(--navy-800)' }}>
                    {p.receipt_number}
                  </span>
                  <span className={ui.altMuted}>{p.transaction_ref}</span>
                </td>
                <td data-label="Patient">
                  <span>
                    <span className={ui.primaryText}>{p.patient_name}</span>
                    <span className={ui.altMuted}>
                      {formatDay(p.payment_date)} · {formatTime(p.payment_date)}
                    </span>
                  </span>
                </td>
                <td data-label="Amount" className={ui.amount}>
                  {rupees(p.amount)}
                </td>
                <td data-label="Method">
                  <span className={ui.primaryText}>{methodLabel(p.payment_method)}</span>
                </td>
                <td data-label="Status">
                  <Badge tone={STATUS_TONE[p.payment_status]}>{p.payment_status}</Badge>
                </td>
                <td data-actions>
                  <div className={ui.cellActions}>
                    <Button variant="soft" icon="print" onClick={() => setPrinting(p)}>
                      Print receipt
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>{query.trim() ? `No receipt matches “${query.trim()}”.` : 'No payments recorded yet.'}</Empty>}
      </div>
        </>
      )}

      {billing && (
        <CreateBillDialog
          onClose={() => {
            setBilling(false);
            setView('bills');
          }}
        />
      )}
      {recording && <RecordDialog onClose={() => setRecording(false)} onRecorded={setPrinting} />}
      <ReceiptDialog payment={printing} onClose={() => setPrinting(null)} />
    </>
  );
}

function RecordDialog({ onClose, onRecorded }: { onClose: () => void; onRecorded: (p: PaymentRecord) => void }) {
  const { patients, recordPayment } = useHospital();
  const [patient, setPatient] = useState(patients[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'Cash' | 'UPI' | 'Card'>('Cash');
  const [ref, setRef] = useState('');
  const [error, setError] = useState('');
  const p = patients.find((x) => x.id === patient);

  return (
    <Dialog
      open
      title="Record collection"
      description="For fees paid at the counter outside a booking, such as tests or IPD deposits."
      onClose={onClose}
      onSubmit={async () => {
        const value = Number(amount);
        if (!p) return;
        if (!Number.isFinite(value) || value <= 0) return setError('Enter the amount received.');
        if (method !== 'Cash' && !ref.trim()) return setError(`Enter the ${method} transaction reference.`);
        const saved = await recordPayment({
          patient_name: p.full_name,
          patient_phone: p.phone,
          amount: Math.round(value),
          payment_method: method,
          transaction_ref: ref.trim() || `CASH-${Date.now().toString().slice(-6)}`,
        });
        onClose();
        onRecorded(saved);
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
        <Field label="Patient" full>
          <Select variant="form" label="Patient" value={patient} options={patients.map((x) => ({ value: x.id, label: `${x.full_name} · ${x.patient_id_display}` }))} onChange={setPatient} />
        </Field>
        <Field label="Amount (₹)">
          <input className={ui.input} required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 7))} />
        </Field>
        <Field label="Method">
          <Select
            variant="form"
            label="Method"
            value={method}
            options={[
              { value: 'Cash', label: 'Cash' },
              { value: 'UPI', label: 'UPI' },
              { value: 'Card', label: 'Card' },
            ]}
            onChange={setMethod}
          />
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

function ReceiptDialog({ payment, onClose }: { payment: PaymentRecord | null; onClose: () => void }) {
  return (
    <Dialog
      open={!!payment}
      title="Receipt"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" icon="print" onClick={() => window.print()} className={styles.printButton}>
            Print
          </Button>
        </>
      }
    >
      {payment && (
        <div className={styles.receipt} data-print-area>
          <div className={styles.receiptHead}>
            <Image src={emblem} alt="" width={40} height={46} />
            <div>
              <p className={styles.hospital}>Maya Hospital</p>
              <p className={styles.sub}>& Multi Speciality Centre · Lakhimpur Kheri</p>
            </div>
          </div>
          <dl className={ui.facts}>
            <div>
              <dt>Receipt</dt>
              <dd>{payment.receipt_number}</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>
                {formatDay(payment.payment_date)}, {formatTime(payment.payment_date)}
              </dd>
            </div>
            <div>
              <dt>Patient</dt>
              <dd>{payment.patient_name}</dd>
            </div>
            <div>
              <dt>Mobile</dt>
              <dd>{payment.patient_phone}</dd>
            </div>
            <div>
              <dt>Paid by</dt>
              <dd>
                {methodLabel(payment.payment_method)}
                {payment.transaction_ref ? ` · ${payment.transaction_ref}` : ''}
              </dd>
            </div>
            <div>
              <dt>Received by</dt>
              <dd>{payment.collected_by}</dd>
            </div>
          </dl>
          <p className={styles.total}>
            <span>Amount received</span>
            <strong>{rupees(payment.amount)}</strong>
          </p>
        </div>
      )}
    </Dialog>
  );
}

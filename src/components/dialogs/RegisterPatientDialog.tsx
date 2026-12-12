'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Button, Field, ui } from '@/components/ui/kit';
import { useHospital } from '@/lib/HospitalContext';
import type { Patient } from '@/types';

const BLOOD = ['Unknown', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const GENDERS = ['Male', 'Female', 'Other'] as const;

/** Indian mobile: 10 digits starting 6-9, with or without +91. */
function normalisePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? `+91 ${digits}` : null;
}

export default function RegisterPatientDialog({
  open,
  onClose,
  onRegistered,
}: {
  open: boolean;
  onClose: () => void;
  onRegistered?: (p: Patient) => void;
}) {
  return open ? <RegisterForm onClose={onClose} onRegistered={onRegistered} /> : null;
}

function RegisterForm({ onClose, onRegistered }: { onClose: () => void; onRegistered?: (p: Patient) => void }) {
  const { patients, registerPatient } = useHospital();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [language, setLanguage] = useState<Patient['language']>('hi');
  const [gender, setGender] = useState<(typeof GENDERS)[number]>('Female');
  const [age, setAge] = useState('');
  const [blood, setBlood] = useState<(typeof BLOOD)[number]>('Unknown');
  const [address, setAddress] = useState('');
  const [contact, setContact] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    const p = normalisePhone(phone);
    const years = Number(age);
    if (!name.trim()) return setError('Enter the patient’s name.');
    if (!p) return setError('Enter a 10-digit mobile number.');
    if (!Number.isInteger(years) || years < 0 || years > 120) return setError('Enter an age between 0 and 120.');
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Check the email address.');
    const ep = contactPhone.trim() ? normalisePhone(contactPhone) : '';
    if (ep === null) return setError('The emergency contact number is not a 10-digit mobile number.');
    const dupe = patients.find((x) => x.phone.replace(/\D/g, '').endsWith(p.slice(-10)) && x.full_name.toLowerCase() === name.trim().toLowerCase());
    if (dupe) return setError(`${dupe.full_name} is already registered as ${dupe.patient_id_display}.`);
    const created = await registerPatient({
      full_name: name.trim(),
      phone: p,
      email: email.trim().toLowerCase() || undefined,
      language,
      gender,
      age: years,
      blood_group: blood === 'Unknown' ? undefined : blood,
      address: address.trim() || undefined,
      emergency_contact: contact.trim() || undefined,
      emergency_phone: ep || undefined,
    });
    onRegistered?.(created);
    onClose();
  };

  return (
    <Dialog
      open
      title="Register patient"
      description="The patient gets an ID, and a message with the link to their own dashboard."
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" icon="userplus">
            Register patient
          </Button>
        </>
      }
    >
      <div className={ui.form}>
        <Field label="Full name" full>
          <input className={ui.input} required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Mobile number">
          <input className={ui.input} required inputMode="tel" placeholder="98xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Age">
          <input className={ui.input} required inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </Field>
        <Field label="Gender">
          <Select variant="form" label="Gender" value={gender} options={GENDERS.map((g) => ({ value: g, label: g }))} onChange={setGender} />
        </Field>
        <Field label="Blood group">
          <Select variant="form" label="Blood group" value={blood} options={BLOOD.map((b) => ({ value: b, label: b }))} onChange={setBlood} />
        </Field>
        <Field label="Email">
          <input className={ui.input} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Messages in">
          <Select
            variant="form"
            label="Messages in"
            value={language}
            options={[
              { value: 'hi', label: 'हिन्दी' },
              { value: 'en', label: 'English' },
            ]}
            onChange={setLanguage}
          />
        </Field>
        <Field label="Address" full>
          <input className={ui.input} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Emergency contact">
          <input className={ui.input} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Name and relation" />
        </Field>
        <Field label="Emergency number">
          <input className={ui.input} inputMode="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Optional" />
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

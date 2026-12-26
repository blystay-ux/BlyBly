// src/pages/trips/TripsAdmin.jsx
//
// Admin tab: manage guest itineraries (/trips).
//  - create a trip, publish / unpublish it
//  - invite guests by email (they sign in at /auth with that email)
//  - edit each day (timeline, tips, family corner as simple text)
//  - add tickets per day and upload the ticket file (PDF / image) to the private bucket
//
// Only admins can write (RLS: is_admin()).

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const SITE = 'https://blytravel.co.za'
const KINDS = ['Flight', 'Transfer', 'Tour', 'Attraction', 'Accommodation', 'Document', 'Other']

const a = {
  card: { background: '#fff', borderRadius: 16, padding: 20, border: '1px solid #eee', marginBottom: 16 },
  h: { fontWeight: 800, fontSize: 15, margin: '0 0 10px' },
  label: { display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#777', margin: '10px 0 4px' },
  input: { width: '100%', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #ddd', fontSize: 14, boxSizing: 'border-box', fontFamily: 'inherit' },
  area: { width: '100%', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #ddd', fontSize: 13, boxSizing: 'border-box', fontFamily: 'inherit', minHeight: 90 },
  btn: { padding: '9px 18px', borderRadius: 99, border: 'none', background: '#111', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' },
  btnLight: { padding: '8px 14px', borderRadius: 99, border: '1.5px solid #ddd', background: '#fff', color: '#111', fontWeight: 700, fontSize: 12, cursor: 'pointer' },
  danger: { padding: '8px 14px', borderRadius: 99, border: '1.5px solid #f3b0b0', background: '#fff', color: '#c00', fontWeight: 700, fontSize: 12, cursor: 'pointer' },
  row: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  pill: (on) => ({ padding: '4px 10px', borderRadius: 99, fontSize: 11, fontWeight: 800, background: on ? '#dcfce7' : '#f1f5f9', color: on ? '#16a34a' : '#64748b' }),
}

// ── text <-> structured helpers ────────────────────────────────────────────
const timelineToText = (arr = []) => arr.map(i => [i.time, i.title, i.detail || ''].join(' | ')).join('\n')
const textToTimeline = (t) => t.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const [time = '', title = '', ...rest] = l.split('|').map(x => x.trim())
  return { time, title, detail: rest.join(' | ') }
})
const linesToText = (arr = []) => arr.join('\n')
const textToLines = (t) => t.split('\n').map(l => l.trim()).filter(Boolean)
const familyToText = (arr = []) => arr.map(i => `${i.label} | ${i.text}`).join('\n')
const textToFamily = (t) => t.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const [label = '', ...rest] = l.split('|').map(x => x.trim())
  return { label, text: rest.join(' | ') }
})

const safeName = n => n.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80)

// ── Ticket row ─────────────────────────────────────────────────────────────
function TicketRow({ ticket, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function upload(file) {
    if (!file) return
    setBusy(true); setMsg('')
    const path = `${ticket.trip_id}/${ticket.id}/${Date.now()}-${safeName(file.name)}`
    const { error } = await supabase.storage.from('trip-tickets').upload(path, file, { contentType: file.type || undefined })
    if (error) { setMsg(error.message); setBusy(false); return }
    if (ticket.file_path) await supabase.storage.from('trip-tickets').remove([ticket.file_path])
    const { error: e2 } = await supabase.from('trip_tickets').update({ file_path: path, file_name: file.name }).eq('id', ticket.id)
    setBusy(false)
    if (e2) setMsg(e2.message); else onChanged()
  }

  async function removeFile() {
    if (!ticket.file_path || !window.confirm('Remove the uploaded ticket file?')) return
    setBusy(true)
    await supabase.storage.from('trip-tickets').remove([ticket.file_path])
    await supabase.from('trip_tickets').update({ file_path: null, file_name: null }).eq('id', ticket.id)
    setBusy(false); onChanged()
  }

  async function removeTicket() {
    if (!window.confirm(`Delete ticket "${ticket.title}"?`)) return
    setBusy(true)
    if (ticket.file_path) await supabase.storage.from('trip-tickets').remove([ticket.file_path])
    await supabase.from('trip_tickets').delete().eq('id', ticket.id)
    setBusy(false); onChanged()
  }

  async function preview() {
    const { data } = await supabase.storage.from('trip-tickets').createSignedUrl(ticket.file_path, 300)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener')
  }

  return (
    <div style={{ border: '1px solid #eee', borderRadius: 12, padding: '10px 12px', marginBottom: 8 }}>
      <div style={a.row}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{ticket.title}</div>
          <div style={{ fontSize: 12, color: '#777' }}>{[ticket.kind, ticket.when_text, ticket.reference && `Ref ${ticket.reference}`].filter(Boolean).join(' · ')}</div>
          {ticket.file_name && <div style={{ fontSize: 12, color: '#16a34a', marginTop: 2 }}>📎 {ticket.file_name}</div>}
          {msg && <div style={{ fontSize: 12, color: '#c00' }}>{msg}</div>}
        </div>
        {ticket.file_path && <button style={a.btnLight} onClick={preview}>Preview</button>}
        <label style={{ ...a.btnLight, display: 'inline-block' }}>
          {busy ? 'Working…' : ticket.file_path ? 'Replace file' : 'Upload ticket'}
          <input type="file" accept="application/pdf,image/*" style={{ display: 'none' }} disabled={busy}
            onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {ticket.file_path && <button style={a.btnLight} onClick={removeFile} disabled={busy}>Remove file</button>}
        <button style={a.danger} onClick={removeTicket} disabled={busy}>Delete</button>
      </div>
    </div>
  )
}

function AddTicket({ trip, days, defaultDayId, onAdded }) {
  const empty = { title: '', kind: 'Attraction', reference: '', when_text: '', notes: '', day_id: defaultDayId || '' }
  const [f, setF] = useState(empty)
  const [busy, setBusy] = useState(false)
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))

  async function add() {
    if (!f.title.trim()) return
    setBusy(true)
    await supabase.from('trip_tickets').insert({
      trip_id: trip.id, day_id: f.day_id || null, title: f.title.trim(), kind: f.kind,
      reference: f.reference.trim() || null, when_text: f.when_text.trim() || null, notes: f.notes.trim() || null,
    })
    setBusy(false); setF({ ...empty, day_id: f.day_id }); onAdded()
  }

  return (
    <div style={{ background: '#fafafa', borderRadius: 12, padding: 12, marginTop: 8 }}>
      <div style={a.row}>
        <input style={{ ...a.input, flex: 2, minWidth: 200 }} placeholder="Ticket title, e.g. Two Oceans Aquarium" value={f.title} onChange={set('title')} />
        <select style={{ ...a.input, flex: 1, minWidth: 120 }} value={f.kind} onChange={set('kind')}>{KINDS.map(k => <option key={k}>{k}</option>)}</select>
        <select style={{ ...a.input, flex: 1, minWidth: 150 }} value={f.day_id} onChange={set('day_id')}>
          <option value="">No specific day</option>
          {days.map(d => <option key={d.id} value={d.id}>Day {d.day_number}</option>)}
        </select>
      </div>
      <div style={{ ...a.row, marginTop: 8 }}>
        <input style={{ ...a.input, flex: 1, minWidth: 120 }} placeholder="Reference" value={f.reference} onChange={set('reference')} />
        <input style={{ ...a.input, flex: 2, minWidth: 200 }} placeholder="When, e.g. Thu 31 Dec · 09:30" value={f.when_text} onChange={set('when_text')} />
        <input style={{ ...a.input, flex: 2, minWidth: 200 }} placeholder="Note for the guest (optional)" value={f.notes} onChange={set('notes')} />
        <button style={a.btn} onClick={add} disabled={busy || !f.title.trim()}>+ Add ticket</button>
      </div>
    </div>
  )
}

// ── Day editor ─────────────────────────────────────────────────────────────
function DayEditor({ day, tickets, days, trip, onChanged }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setF({
      title: day.title || '', intro: day.intro || '', banner: day.banner || '', day_date: day.day_date || '',
      timeline: timelineToText(day.timeline), tips: linesToText(day.good_to_know), family: familyToText(day.family_corner),
    })
  }, [day])

  if (!f) return null
  const set = k => e => { setSaved(false); setF(p => ({ ...p, [k]: e.target.value })) }

  async function save() {
    setBusy(true)
    const { error } = await supabase.from('trip_days').update({
      title: f.title, intro: f.intro || null, banner: f.banner || null, day_date: f.day_date || null,
      timeline: textToTimeline(f.timeline), good_to_know: textToLines(f.tips), family_corner: textToFamily(f.family),
    }).eq('id', day.id)
    setBusy(false)
    if (error) alert(error.message); else { setSaved(true); onChanged() }
  }

  return (
    <div style={a.card}>
      <div style={{ ...a.row, cursor: 'pointer' }} onClick={() => setOpen(o => !o)}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800 }}>Day {day.day_number} · {day.title}</div>
          <div style={{ fontSize: 12, color: '#777' }}>{day.day_date} · {tickets.length} ticket{tickets.length === 1 ? '' : 's'} ({tickets.filter(t => t.file_path).length} uploaded)</div>
        </div>
        <span style={a.btnLight}>{open ? 'Close' : 'Edit'}</span>
      </div>

      {open && (
        <div style={{ marginTop: 12 }}>
          <div style={a.row}>
            <div style={{ flex: 3, minWidth: 220 }}><label style={a.label}>Title</label><input style={a.input} value={f.title} onChange={set('title')} /></div>
            <div style={{ flex: 1, minWidth: 150 }}><label style={a.label}>Date</label><input type="date" style={a.input} value={f.day_date} onChange={set('day_date')} /></div>
          </div>
          <label style={a.label}>Intro</label><textarea style={a.area} value={f.intro} onChange={set('intro')} />
          <label style={a.label}>Banner (optional, e.g. a birthday)</label><input style={a.input} value={f.banner} onChange={set('banner')} />
          <label style={a.label}>Timeline: one line each: time | title | detail</label>
          <textarea style={{ ...a.area, minHeight: 130 }} value={f.timeline} onChange={set('timeline')} />
          <label style={a.label}>Good to know: one tip per line</label>
          <textarea style={a.area} value={f.tips} onChange={set('tips')} />
          <label style={a.label}>Family corner: one line each: Label | text</label>
          <textarea style={a.area} value={f.family} onChange={set('family')} />
          <div style={{ ...a.row, marginTop: 12 }}>
            <button style={a.btn} onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save day'}</button>
            {saved && <span style={{ color: '#16a34a', fontSize: 13, fontWeight: 700 }}>Saved ✓</span>}
          </div>
        </div>
      )}

      <div style={{ marginTop: 14 }}>
        <div style={a.label}>Tickets for this day</div>
        {tickets.map(t => <TicketRow key={t.id} ticket={t} onChanged={onChanged} />)}
        <AddTicket trip={trip} days={days} defaultDayId={day.id} onAdded={onChanged} />
      </div>
    </div>
  )
}

// ── One trip ───────────────────────────────────────────────────────────────
function TripEditor({ tripId, onBack, onListChanged }) {
  const [trip, setTrip] = useState(null)
  const [guests, setGuests] = useState([])
  const [days, setDays] = useState([])
  const [tickets, setTickets] = useState([])
  const [email, setEmail] = useState('')
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    const [t, g, d, k] = await Promise.all([
      supabase.from('trips').select('*').eq('id', tripId).single(),
      supabase.from('trip_guests').select('*').eq('trip_id', tripId).order('created_at'),
      supabase.from('trip_days').select('*').eq('trip_id', tripId).order('day_number'),
      supabase.from('trip_tickets').select('*').eq('trip_id', tripId).order('sort_order').order('created_at'),
    ])
    setTrip(t.data); setGuests(g.data || []); setDays(d.data || []); setTickets(k.data || [])
  }, [tripId])
  useEffect(() => { load() }, [load])

  if (!trip) return <div style={{ padding: 20, color: '#777' }}>Loading…</div>
  const link = `${SITE}/trip/${trip.access_token}`
  async function regenerate() {
    if (!window.confirm('Make a new link? The current link stops working straight away, so send the new one to the guest.')) return
    const bytes = new Uint8Array(24); crypto.getRandomValues(bytes)
    const token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    const { error } = await supabase.from('trips').update({ access_token: token }).eq('id', trip.id)
    if (error) alert(error.message); else load()
  }

  async function addGuest() {
    const e = email.trim().toLowerCase()
    if (!e || !e.includes('@')) return
    const { error } = await supabase.from('trip_guests').insert({ trip_id: trip.id, email: e })
    if (error) alert(error.message); else { setEmail(''); load() }
  }
  async function removeGuest(g) {
    if (!window.confirm(`Remove ${g.email}? They will lose access.`)) return
    await supabase.from('trip_guests').delete().eq('id', g.id); load()
  }
  async function togglePublish() {
    await supabase.from('trips').update({ is_published: !trip.is_published }).eq('id', trip.id); load(); onListChanged()
  }
  async function addDay() {
    const n = (days[days.length - 1]?.day_number || 0) + 1
    let dt = null
    if (days.length && days[days.length - 1].day_date) {
      const d = new Date(days[days.length - 1].day_date + 'T00:00:00'); d.setDate(d.getDate() + 1)
      dt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    await supabase.from('trip_days').insert({ trip_id: trip.id, day_number: n, day_date: dt, title: `Day ${n}` }); load()
  }
  async function deleteTrip() {
    if (!window.confirm(`Delete the whole trip "${trip.title}" with all days, tickets and guest access? Uploaded files are removed too. This cannot be undone.`)) return
    const paths = tickets.filter(t => t.file_path).map(t => t.file_path)
    if (paths.length) await supabase.storage.from('trip-tickets').remove(paths)
    await supabase.from('trips').delete().eq('id', trip.id)
    onListChanged(); onBack()
  }
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* ignore */ } }

  const generalTickets = tickets.filter(t => !t.day_id)

  return (
    <div>
      <button style={{ ...a.btnLight, marginBottom: 14 }} onClick={onBack}>← All trips</button>
      <div style={a.card}>
        <div style={a.row}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: 20 }}>{trip.title} · {trip.subtitle}</div>
            <div style={{ fontSize: 12, color: '#777' }}>{trip.start_date} → {trip.end_date} · {trip.reference}</div>
          </div>
          <span style={a.pill(trip.is_published)}>{trip.is_published ? 'Published' : 'Draft (guests cannot see it)'}</span>
          <button style={a.btn} onClick={togglePublish}>{trip.is_published ? 'Unpublish' : 'Publish'}</button>
        </div>
        <div style={{ ...a.row, marginTop: 12 }}>
          <input readOnly style={{ ...a.input, flex: 1, minWidth: 260 }} value={link} onFocus={e => e.target.select()} />
          <button style={a.btnLight} onClick={copy}>{copied ? 'Copied ✓' : 'Copy link'}</button>
          <button style={a.btnLight} onClick={regenerate}>New link</button>
        </div>
        <div style={{ fontSize: 12, color: '#777', marginTop: 6 }}>Send this private link to the guest. No email or password needed: anyone with the link can open the trip and its tickets, so share it only with the guest. Use "New link" to cancel an old one. The trip must be Published.</div>
      </div>

      <div style={a.card}>
        <div style={a.h}>Optional: guests who can also sign in at /trips ({guests.length})</div>
        {guests.map(g => (
          <div key={g.id} style={{ ...a.row, marginBottom: 6 }}>
            <div style={{ flex: 1, fontSize: 14 }}>{g.email}</div>
            <button style={a.danger} onClick={() => removeGuest(g)}>Remove</button>
          </div>
        ))}
        <div style={{ ...a.row, marginTop: 8 }}>
          <input style={{ ...a.input, flex: 1, minWidth: 240 }} type="email" placeholder="guest@email.com" value={email}
            onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && addGuest()} />
          <button style={a.btn} onClick={addGuest}>+ Invite</button>
        </div>
      </div>

      {days.map(d => (
        <DayEditor key={d.id} day={d} days={days} trip={trip} tickets={tickets.filter(t => t.day_id === d.id)} onChanged={load} />
      ))}
      <button style={{ ...a.btnLight, marginBottom: 16 }} onClick={addDay}>+ Add a day</button>

      <div style={a.card}>
        <div style={a.h}>Other tickets &amp; documents (not tied to a day)</div>
        {generalTickets.map(t => <TicketRow key={t.id} ticket={t} onChanged={load} />)}
        <AddTicket trip={trip} days={days} defaultDayId="" onAdded={load} />
      </div>

      <div style={{ textAlign: 'right' }}><button style={a.danger} onClick={deleteTrip}>Delete this trip</button></div>
    </div>
  )
}

// ── List ───────────────────────────────────────────────────────────────────
export default function TripsAdmin() {
  const [trips, setTrips] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [f, setF] = useState({ title: '', subtitle: '', reference: '', start_date: '', end_date: '' })
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('trips').select('*').order('start_date', { ascending: false })
    setTrips(data || [])
  }, [])
  useEffect(() => { load() }, [load])

  async function create() {
    if (!f.title.trim()) return
    setBusy(true)
    const { data: t, error } = await supabase.from('trips').insert({
      title: f.title.trim(), subtitle: f.subtitle.trim() || null, reference: f.reference.trim() || null,
      start_date: f.start_date || null, end_date: f.end_date || null,
    }).select('id').single()
    if (error) { alert(error.message); setBusy(false); return }
    if (f.start_date && f.end_date) {
      const out = []
      const d = new Date(f.start_date + 'T00:00:00'); const end = new Date(f.end_date + 'T00:00:00'); let n = 1
      while (d <= end && n <= 30) {
        out.push({ trip_id: t.id, day_number: n, day_date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, title: `Day ${n}` })
        d.setDate(d.getDate() + 1); n++
      }
      if (out.length) await supabase.from('trip_days').insert(out)
    }
    setBusy(false); setF({ title: '', subtitle: '', reference: '', start_date: '', end_date: '' }); await load(); setOpenId(t.id)
  }

  if (openId) return <TripEditor tripId={openId} onBack={() => setOpenId(null)} onListChanged={load} />
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))

  return (
    <div>
      <div style={a.card}>
        <div style={a.h}>New trip</div>
        <div style={a.row}>
          <input style={{ ...a.input, flex: 1, minWidth: 160 }} placeholder="Title, e.g. Cape Town" value={f.title} onChange={set('title')} />
          <input style={{ ...a.input, flex: 1, minWidth: 160 }} placeholder="Guest / family, e.g. Betty & family" value={f.subtitle} onChange={set('subtitle')} />
          <input style={{ ...a.input, flex: 1, minWidth: 130 }} placeholder="Reference" value={f.reference} onChange={set('reference')} />
        </div>
        <div style={{ ...a.row, marginTop: 8 }}>
          <input type="date" style={{ ...a.input, flex: 1, minWidth: 150 }} value={f.start_date} onChange={set('start_date')} />
          <input type="date" style={{ ...a.input, flex: 1, minWidth: 150 }} value={f.end_date} onChange={set('end_date')} />
          <button style={a.btn} onClick={create} disabled={busy || !f.title.trim()}>{busy ? 'Creating…' : 'Create trip'}</button>
        </div>
        <div style={{ fontSize: 12, color: '#777', marginTop: 6 }}>One empty day is created for each date in the range.</div>
      </div>

      {trips === null ? <div style={{ color: '#777' }}>Loading…</div> : trips.length === 0 ? <div style={{ color: '#777' }}>No trips yet.</div> : trips.map(t => (
        <div key={t.id} style={{ ...a.card, cursor: 'pointer' }} onClick={() => setOpenId(t.id)}>
          <div style={a.row}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 16 }}>{t.title} · {t.subtitle}</div>
              <div style={{ fontSize: 12, color: '#777' }}>{t.start_date} → {t.end_date} · {t.reference}</div>
            </div>
            <span style={a.pill(t.is_published)}>{t.is_published ? 'Published' : 'Draft'}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

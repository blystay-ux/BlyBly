// src/pages/Trips.jsx
//
// Gated guest itineraries.
//   /trips        -> the trips linked to the signed-in guest's email (auto-opens if there is just one)
//   /trips/:id    -> one trip: day-by-day details, tickets per day, contacts
//
// Access is enforced in the database (RLS + trip_can_view): a guest only ever receives the trips
// whose guest list contains their CONFIRMED sign-in email. Ticket files live in the private
// 'trip-tickets' bucket and are opened through short-lived signed links.

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'

const WHATSAPP = 'https://wa.me/27793825684'

const fmtLong = s => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' }) : '')
const fmtShort = s => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }) : '')
const fmtDow = s => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-ZA', { weekday: 'short' }) : '')
const fmtRange = (a, b) => (a && b ? `${fmtShort(a)} – ${new Date(b + 'T00:00:00').toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}` : '')
const todayYmd = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const st = {
  page: { maxWidth: 980, margin: '0 auto', padding: '32px 20px 80px' },
  card: { background: '#fff', borderRadius: 20, padding: '24px 24px', boxShadow: '0 2px 24px rgba(0,0,0,0.06)', border: '1px solid var(--border)' },
  h1: { fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 34, letterSpacing: '-1px', margin: 0 },
  h2: { fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 24, letterSpacing: '-0.5px', margin: '0 0 6px' },
  h3: { fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 13, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent)', margin: '0 0 12px' },
  muted: { color: 'var(--text-muted)', fontSize: 14 },
  btn: { display: 'inline-block', padding: '12px 26px', borderRadius: 99, background: 'var(--text)', color: '#fff', fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 15, border: 'none', cursor: 'pointer', textDecoration: 'none' },
  btnLight: { display: 'inline-block', padding: '9px 18px', borderRadius: 99, background: '#fff', color: 'var(--text)', fontWeight: 700, fontSize: 13, border: '1.5px solid var(--border)', cursor: 'pointer', textDecoration: 'none', fontFamily: 'var(--font-body)' },
}

function Centered({ children }) {
  return <div style={{ minHeight: 'calc(100vh - var(--nav-height))', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>{children}</div>
}

function SignInGate() {
  const { pathname, search } = useLocation()
  const redirect = encodeURIComponent(pathname + search)
  return (
    <Centered>
      <div style={{ ...st.card, maxWidth: 440, textAlign: 'center', padding: '40px 32px' }}>
        <div style={{ fontSize: 38, marginBottom: 8 }}>🧭</div>
        <h1 style={{ ...st.h2, fontSize: 28 }}>Your trip, in one place.</h1>
        <p style={{ ...st.muted, margin: '8px 0 24px' }}>
          Sign in with the email address your BLY. travel team has on file to see your day-by-day itinerary and tickets.
        </p>
        <Link to={`/auth?redirect=${redirect}`} style={st.btn}>Sign in or create account →</Link>
        <p style={{ ...st.muted, fontSize: 12, marginTop: 18 }}>
          New here? Choose "Sign up" using the same email we have for you.
        </p>
      </div>
    </Centered>
  )
}

function NoAccess({ email }) {
  return (
    <Centered>
      <div style={{ ...st.card, maxWidth: 460, textAlign: 'center', padding: '36px 30px' }}>
        <h1 style={{ ...st.h2, fontSize: 26 }}>We can't find a trip for this email</h1>
        <p style={{ ...st.muted, margin: '8px 0 20px' }}>
          You're signed in as <strong>{email}</strong>. Your itinerary is linked to the email address you gave your travel team.
          If you used a different address, sign in with that one, or message us and we'll fix it.
        </p>
        <a href={WHATSAPP} target="_blank" rel="noreferrer" style={st.btn}>WhatsApp Frans</a>
      </div>
    </Centered>
  )
}

// ── Ticket card ──────────────────────────────────────────────────────────────
function TicketCard({ ticket }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const hasFile = !!(ticket.file_path || ticket.has_file)

  async function open(download) {
    // Private-link mode: the server already issued short-lived links.
    if (ticket.view_url) {
      const url = download ? ticket.download_url : ticket.view_url
      if (!url) { setErr('Could not open this ticket. Please refresh the page or WhatsApp us.'); return }
      if (download) {
        const a = document.createElement('a')
        a.href = url; a.rel = 'noreferrer'
        document.body.appendChild(a); a.click(); a.remove()
      } else {
        window.open(url, '_blank', 'noopener')
      }
      return
    }
    setBusy(true); setErr('')
    const { data, error } = await supabase.storage
      .from('trip-tickets')
      .createSignedUrl(ticket.file_path, 600, download ? { download: ticket.file_name || true } : undefined)
    setBusy(false)
    if (error || !data?.signedUrl) { setErr('Could not open this ticket. Please try again or WhatsApp us.'); return }
    if (download) {
      const a = document.createElement('a')
      a.href = data.signedUrl; a.rel = 'noreferrer'
      document.body.appendChild(a); a.click(); a.remove()
    } else {
      window.open(data.signedUrl, '_blank', 'noopener')
    }
  }

  return (
    <div style={{ border: '1.5px dashed var(--border)', borderRadius: 16, padding: '16px 18px', background: hasFile ? '#fff' : 'var(--bg)', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ fontSize: 26 }}>{ticket.kind === 'Flight' ? '✈️' : ticket.kind === 'Transfer' ? '🚐' : ticket.kind === 'Tour' ? '🧭' : '🎟️'}</div>
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>{ticket.title}</div>
        <div style={{ ...st.muted, fontSize: 13 }}>
          {[ticket.kind, ticket.when_text, ticket.reference && `Ref ${ticket.reference}`].filter(Boolean).join(' · ')}
        </div>
        {ticket.notes && <div style={{ ...st.muted, fontSize: 13, marginTop: 4 }}>{ticket.notes}</div>}
        {err && <div style={{ color: '#cc0000', fontSize: 12, marginTop: 4 }}>{err}</div>}
      </div>
      {hasFile ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={st.btn} onClick={() => open(false)} disabled={busy}>{busy ? 'Opening…' : 'View ticket'}</button>
          <button style={st.btnLight} onClick={() => open(true)} disabled={busy}>Download</button>
        </div>
      ) : (
        <span style={{ background: '#fef9c3', color: '#a16207', borderRadius: 99, padding: '6px 12px', fontSize: 12, fontWeight: 700 }}>
          Ticket to follow
        </span>
      )}
    </div>
  )
}

// ── One trip ─────────────────────────────────────────────────────────────────
function TripView({ id, token }) {
  const [params, setParams] = useSearchParams()
  const [trip, setTrip] = useState(null)
  const [days, setDays] = useState([])
  const [tickets, setTickets] = useState([])
  const [state, setState] = useState('loading') // loading | ok | missing

  useEffect(() => {
    let alive = true
    ;(async () => {
      if (token) {
        // Private link: no sign-in. The server checks the secret token and returns the trip.
        const { data, error } = await supabase.functions.invoke('trip-access', { body: { token } })
        if (!alive) return
        if (error || !data?.trip) { setState('missing'); return }
        setTrip(data.trip); setDays(data.days || []); setTickets(data.tickets || []); setState('ok')
        return
      }
      const [t, d, k] = await Promise.all([
        supabase.from('trips').select('*').eq('id', id).maybeSingle(),
        supabase.from('trip_days').select('*').eq('trip_id', id).order('day_number'),
        supabase.from('trip_tickets').select('*').eq('trip_id', id).order('sort_order').order('created_at'),
      ])
      if (!alive) return
      if (!t.data) { setState('missing'); return }
      setTrip(t.data); setDays(d.data || []); setTickets(k.data || []); setState('ok')
    })()
    return () => { alive = false }
  }, [id, token])

  const activeNumber = useMemo(() => {
    const q = Number(params.get('day'))
    if (q && days.some(d => d.day_number === q)) return q
    const today = days.find(d => d.day_date === todayYmd())
    return (today || days[0])?.day_number
  }, [params, days])

  if (state === 'loading') return <Centered><div style={st.muted}>Loading your itinerary…</div></Centered>
  if (state === 'missing') return (
    <Centered>
      <div style={{ ...st.card, maxWidth: 440, textAlign: 'center' }}>
        <h1 style={st.h2}>Trip not found</h1>
        {token ? (
          <>
            <p style={st.muted}>This link isn't valid any more. Please message us and we'll send you a new one.</p>
            <a href={WHATSAPP} target="_blank" rel="noreferrer" style={st.btn}>WhatsApp Frans</a>
          </>
        ) : (
          <>
            <p style={st.muted}>This trip isn't available for your account.</p>
            <Link to="/trips" style={st.btn}>Back to my trips</Link>
          </>
        )}
      </div>
    </Centered>
  )

  const day = days.find(d => d.day_number === activeNumber)
  const dayTickets = day ? tickets.filter(t => t.day_id === day.id) : []
  const otherTickets = tickets.filter(t => !t.day_id)
  const contacts = Array.isArray(trip.contacts) ? trip.contacts : []
  const idx = days.findIndex(d => d.day_number === activeNumber)
  const go = n => setParams({ day: String(n) }, { replace: true })

  return (
    <div style={st.page}>
      <div style={{ marginBottom: 22 }}>
        <div style={{ ...st.h3, marginBottom: 6 }}>Your itinerary</div>
        <h1 style={st.h1}>{trip.title}</h1>
        <div style={{ ...st.muted, marginTop: 6 }}>
          {[trip.subtitle, fmtRange(trip.start_date, trip.end_date)].filter(Boolean).join(' · ')}
          {trip.reference ? ` · Ref ${trip.reference}` : ''}
        </div>
      </div>

      {/* Day selector */}
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 8, marginBottom: 18 }}>
        {days.map(d => {
          const on = d.day_number === activeNumber
          const n = tickets.filter(t => t.day_id === d.id).length
          return (
            <button key={d.id} onClick={() => go(d.day_number)}
              style={{ flex: '0 0 auto', minWidth: 118, textAlign: 'left', padding: '12px 14px', borderRadius: 16, cursor: 'pointer', fontFamily: 'var(--font-body)',
                border: on ? '2px solid var(--text)' : '1.5px solid var(--border)', background: on ? 'var(--text)' : '#fff', color: on ? '#fff' : 'var(--text)' }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', opacity: 0.7 }}>Day {d.day_number} · {fmtDow(d.day_date)}</div>
              <div style={{ fontWeight: 800, fontSize: 15, fontFamily: 'var(--font-display)', margin: '2px 0' }}>{fmtShort(d.day_date)}</div>
              {n > 0 && <div style={{ fontSize: 11, opacity: 0.75 }}>🎟️ {n} ticket{n > 1 ? 's' : ''}</div>}
            </button>
          )
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 20 }}>
        {day && (
          <div style={st.card}>
            {day.banner && (
              <div style={{ background: 'var(--accent-light)', color: 'var(--accent)', borderRadius: 12, padding: '10px 14px', fontWeight: 800, fontFamily: 'var(--font-display)', marginBottom: 14 }}>
                🎂 {day.banner}
              </div>
            )}
            <div style={{ ...st.h3, marginBottom: 4 }}>Day {day.day_number} · {fmtLong(day.day_date)}</div>
            <h2 style={st.h2}>{day.title}</h2>
            {day.intro && <p style={{ ...st.muted, fontSize: 15, lineHeight: 1.6, margin: '6px 0 22px' }}>{day.intro}</p>}

            <div style={st.h3}>Today</div>
            <div style={{ borderLeft: '2px solid var(--border)', marginLeft: 6, paddingLeft: 18 }}>
              {(day.timeline || []).map((it, i) => (
                <div key={i} style={{ position: 'relative', marginBottom: 18 }}>
                  <span style={{ position: 'absolute', left: -25, top: 5, width: 12, height: 12, borderRadius: 99, background: 'var(--accent)', border: '2px solid #fff' }} />
                  <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--accent)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>{it.time}</div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{it.title}</div>
                  {it.detail && <div style={{ ...st.muted, marginTop: 2, lineHeight: 1.5 }}>{it.detail}</div>}
                </div>
              ))}
            </div>

            {/* Tickets for the day */}
            <div style={{ ...st.h3, marginTop: 26 }}>Tickets for this day</div>
            {dayTickets.length === 0 ? (
              <div style={{ ...st.muted, background: 'var(--bg)', borderRadius: 14, padding: '14px 16px' }}>
                No tickets are needed for this day, or none have been added yet.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>{dayTickets.map(t => <TicketCard key={t.id} ticket={t} />)}</div>
            )}

            {(day.good_to_know || []).length > 0 && (
              <>
                <div style={{ ...st.h3, marginTop: 28 }}>Good to know</div>
                <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7, fontSize: 15 }}>
                  {day.good_to_know.map((g, i) => <li key={i}>{g}</li>)}
                </ul>
              </>
            )}

            {(day.family_corner || []).length > 0 && (
              <>
                <div style={{ ...st.h3, marginTop: 28 }}>Family corner</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                  {day.family_corner.map((f, i) => (
                    <div key={i} style={{ background: 'var(--bg)', borderRadius: 14, padding: '14px 16px' }}>
                      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--accent)', marginBottom: 4 }}>{f.label}</div>
                      <div style={{ fontSize: 14, lineHeight: 1.5 }}>{f.text}</div>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 28 }}>
              <button style={{ ...st.btnLight, visibility: idx > 0 ? 'visible' : 'hidden' }} onClick={() => go(days[idx - 1].day_number)}>← Previous day</button>
              <button style={{ ...st.btnLight, visibility: idx < days.length - 1 ? 'visible' : 'hidden' }} onClick={() => go(days[idx + 1].day_number)}>Next day →</button>
            </div>
          </div>
        )}

        {otherTickets.length > 0 && (
          <div style={st.card}>
            <div style={st.h3}>Other tickets &amp; documents</div>
            <div style={{ display: 'grid', gap: 10 }}>{otherTickets.map(t => <TicketCard key={t.id} ticket={t} />)}</div>
          </div>
        )}

        {contacts.length > 0 && (
          <div style={st.card}>
            <div style={st.h3}>Your contacts</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
              {contacts.map((c, i) => (
                <div key={i}>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{c.label}</div>
                  <div style={{ fontWeight: 700, margin: '2px 0' }}>{c.name}</div>
                  <div style={{ ...st.muted, fontSize: 13 }}>{c.detail}</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 18 }}>
              <a href={WHATSAPP} target="_blank" rel="noreferrer" style={st.btn}>WhatsApp Frans</a>
            </div>
          </div>
        )}

        <div style={{ textAlign: 'center', ...st.muted, fontSize: 12 }}>BLY. Travel · Find. Book. Bly.</div>
      </div>
    </div>
  )
}

// ── List / router ────────────────────────────────────────────────────────────
function TripList() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [trips, setTrips] = useState(null)

  useEffect(() => {
    let alive = true
    supabase.from('trips').select('id, title, subtitle, start_date, end_date, reference').order('start_date', { ascending: false })
      .then(({ data }) => {
        if (!alive) return
        const list = data || []
        if (list.length === 1) navigate(`/trips/${list[0].id}`, { replace: true })
        else setTrips(list)
      })
    return () => { alive = false }
  }, [navigate])

  if (!trips) return <Centered><div style={st.muted}>Loading your trips…</div></Centered>
  if (trips.length === 0) return <NoAccess email={user.email} />
  return (
    <div style={st.page}>
      <h1 style={{ ...st.h1, marginBottom: 20 }}>My trips</h1>
      <div style={{ display: 'grid', gap: 14 }}>
        {trips.map(t => (
          <Link key={t.id} to={`/trips/${t.id}`} style={{ ...st.card, textDecoration: 'none', color: 'inherit', display: 'block' }}>
            <div style={st.h2}>{t.title}</div>
            <div style={st.muted}>{[t.subtitle, fmtRange(t.start_date, t.end_date)].filter(Boolean).join(' · ')}</div>
          </Link>
        ))}
      </div>
    </div>
  )
}

export default function Trips() {
  const { user } = useAuth()
  const { id, token } = useParams()
  if (token) return <TripView token={token} />   // private link: no sign-in needed
  if (!user) return <SignInGate />
  return id ? <TripView id={id} /> : <TripList />
}

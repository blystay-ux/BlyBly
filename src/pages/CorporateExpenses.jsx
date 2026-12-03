// src/pages/CorporateExpenses.jsx
//
// Corporate expense tracking.
//  - Portal mode  (route /corporate/expenses): a signed-in corporate user sees their company's spend.
//      * Company admin  -> all stays + all other costs + cost centres + team.
//      * Traveller      -> only their own stays and their own other costs (enforced by RLS).
//  - Admin mode   (<CorporateExpenses adminAccount={account} />): BLY admin views any company.
//
// Data: hg_bookings (corporate_account_id, cost_centre, booked_by), corporate_expenses,
//       corporate_cost_centres, corporate_members.
// Spend counts only stays with status 'Confirmed'. Stays are dated by check-in.
// Accommodation VAT is an ESTIMATE (15% included in the price); this is a spend statement, not a tax invoice.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'

const ZAR = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', minimumFractionDigits: 2 })
const money = n => ZAR.format(Number(n) || 0)
const r2 = n => Math.round((Number(n) || 0) * 100) / 100

const CATEGORIES = ['Flights', 'Car hire', 'Transfers', 'Meals', 'Parking & tolls', 'Fuel', 'Other']
const VAT_RATE = 0.15
const accommodationVat = total => r2((Number(total) || 0) * VAT_RATE / (1 + VAT_RATE))

const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const nightsBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 86400000))
const fmtDate = s => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const monthKey = s => (s || '').slice(0, 7)
const monthLabel = k => {
  if (!k) return '—'
  const [y, m] = k.split('-')
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' })
}

const PERIODS = [
  { key: 'month', label: 'This month' },
  { key: 'lastmonth', label: 'Last month' },
  { key: 'last3', label: 'Last 3 months' },
  { key: 'fy', label: 'This financial year (Mar–Feb)' },
  { key: 'all', label: 'All time' },
]

function periodRange(key) {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  if (key === 'month') return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))]
  if (key === 'lastmonth') return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))]
  if (key === 'last3') return [ymd(new Date(y, m - 2, 1)), ymd(new Date(y, m + 1, 0))]
  if (key === 'fy') {
    const start = m >= 2 ? new Date(y, 2, 1) : new Date(y - 1, 2, 1)
    return [ymd(start), ymd(new Date(start.getFullYear() + 1, 2, 0))]
  }
  return [null, null]
}

const inRange = (d, from, to) => !!d && (!from || d >= from) && (!to || d <= to)

function csvCell(v) {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
function downloadCsv(filename, rows) {
  const body = '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([body], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const sum = (arr, f) => arr.reduce((t, x) => t + (Number(f(x)) || 0), 0)
function groupSum(arr, keyFn, valFn) {
  const map = new Map()
  for (const x of arr) {
    const k = keyFn(x)
    map.set(k, (map.get(k) || 0) + (Number(valFn(x)) || 0))
  }
  return [...map.entries()].map(([label, value]) => ({ label, value: r2(value) }))
}

const st = {
  wrap: { maxWidth: 1080, margin: '0 auto', padding: '32px 24px 100px' },
  h1: { fontSize: 26, fontWeight: 800, letterSpacing: '-0.5px', margin: 0 },
  sub: { fontSize: 13, color: '#666', marginTop: 4 },
  tabs: { display: 'flex', gap: 6, flexWrap: 'wrap', margin: '22px 0 18px', borderBottom: '1.5px solid #eee' },
  tab: a => ({
    padding: '9px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', border: 'none', background: 'none',
    color: a ? '#1a1a2e' : '#888', borderBottom: a ? '2.5px solid #ef4056' : '2.5px solid transparent', marginBottom: -1.5,
  }),
  filters: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 18 },
  select: { padding: '9px 12px', borderRadius: 10, border: '1.5px solid #ddd', fontSize: 13, background: '#fff' },
  input: { padding: '9px 12px', borderRadius: 10, border: '1.5px solid #ddd', fontSize: 13, width: '100%', boxSizing: 'border-box', background: '#fff' },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 22 },
  kpi: { background: '#fff', border: '1.5px solid #eee', borderRadius: 14, padding: '14px 16px' },
  kpiLabel: { fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#888' },
  kpiVal: { fontSize: 22, fontWeight: 800, marginTop: 4, letterSpacing: '-0.5px' },
  card: { background: '#fff', border: '1.5px solid #eee', borderRadius: 14, padding: 18, marginBottom: 18 },
  cardTitle: { fontWeight: 800, fontSize: 14, marginBottom: 12 },
  grid2: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { textAlign: 'left', padding: '8px 10px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#888', borderBottom: '1.5px solid #eee', whiteSpace: 'nowrap' },
  td: { padding: '9px 10px', borderBottom: '1px solid #f3f3f3', verticalAlign: 'top' },
  btn: (v = 'dark') => ({
    padding: '9px 16px', borderRadius: 99, border: v === 'ghost' ? '1.5px solid #ddd' : 'none', cursor: 'pointer',
    fontSize: 13, fontWeight: 700, background: v === 'accent' ? '#ef4056' : v === 'ghost' ? '#fff' : '#1a1a2e',
    color: v === 'ghost' ? '#333' : '#fff',
  }),
  err: { background: '#FDEBEC', color: '#c62839', fontSize: 13, fontWeight: 600, padding: '10px 14px', borderRadius: 10, marginBottom: 14 },
  ok: { background: '#e8f7ee', color: '#16794a', fontSize: 13, fontWeight: 600, padding: '10px 14px', borderRadius: 10, marginBottom: 14 },
  empty: { color: '#aaa', textAlign: 'center', padding: 28, fontSize: 13 },
  label: { fontSize: 12, fontWeight: 700, color: '#555', marginBottom: 4, display: 'block' },
  note: { fontSize: 12, color: '#888', lineHeight: 1.5 },
  pill: c => ({ display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 99, background: c === 'green' ? '#dcfce7' : c === 'red' ? '#fee2e2' : '#f1f5f9', color: c === 'green' ? '#16a34a' : c === 'red' ? '#dc2626' : '#475569' }),
}

function Bars({ rows, empty = 'No data for this period' }) {
  if (!rows.length) return <div style={st.empty}>{empty}</div>
  const max = Math.max(...rows.map(r => r.value), 1)
  return (
    <div>
      {rows.map(r => (
        <div key={r.label} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 3, gap: 10 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            <strong style={{ whiteSpace: 'nowrap' }}>{money(r.value)}</strong>
          </div>
          <div style={{ height: 7, background: '#f1f1f4', borderRadius: 99 }}>
            <div style={{ height: 7, width: `${Math.max(2, (r.value / max) * 100)}%`, background: '#ef4056', borderRadius: 99 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function CorporateExpenses({ adminAccount = null, onClose = null }) {
  const { corporateAccount, corporateRole, user, loading: authLoading } = useAuth()
  const account = adminAccount || corporateAccount
  const isCompanyAdmin = adminAccount ? true : corporateRole === 'admin'

  const [tab, setTab] = useState('overview')
  const [period, setPeriod] = useState('last3')
  const [ccFilter, setCcFilter] = useState('__all')
  const [stays, setStays] = useState([])
  const [expenses, setExpenses] = useState([])
  const [centres, setCentres] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)

  const load = useCallback(async () => {
    if (!account?.id) return
    setLoading(true)
    setError(null)
    const [b, e, c, m] = await Promise.all([
      supabase.from('hg_bookings')
        .select('id, agency_reference, hyperguest_booking_id, check_in, check_out, status, total_price_zar, cost_centre, lead_guest, meta, created_at')
        .eq('corporate_account_id', account.id)
        .order('check_in', { ascending: false })
        .limit(2000),
      supabase.from('corporate_expenses').select('*').eq('corporate_account_id', account.id).order('expense_date', { ascending: false }).limit(2000),
      supabase.from('corporate_cost_centres').select('*').eq('corporate_account_id', account.id).order('code'),
      isCompanyAdmin
        ? supabase.from('corporate_members').select('*').eq('corporate_account_id', account.id).order('created_at')
        : Promise.resolve({ data: [] }),
    ])
    const firstErr = b.error || e.error || c.error || m.error
    if (firstErr) setError(firstErr.message)
    setStays(b.data ?? [])
    setExpenses(e.data ?? [])
    setCentres(c.data ?? [])
    setMembers(m.data ?? [])
    setLoading(false)
  }, [account?.id, isCompanyAdmin])

  useEffect(() => { load() }, [load])

  const [from, to] = periodRange(period)

  const ccOptions = useMemo(() => {
    const set = new Set(centres.map(c => c.code))
    stays.forEach(s => s.cost_centre && set.add(s.cost_centre))
    expenses.forEach(x => x.cost_centre && set.add(x.cost_centre))
    return [...set].sort()
  }, [centres, stays, expenses])

  const ccMatch = cc => ccFilter === '__all' || (ccFilter === '__none' ? !cc : cc === ccFilter)

  const periodStays = useMemo(
    () => stays.filter(s => inRange(s.check_in, from, to) && ccMatch(s.cost_centre)),
    [stays, from, to, ccFilter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const periodExpenses = useMemo(
    () => expenses.filter(x => inRange(x.expense_date, from, to) && ccMatch(x.cost_centre)),
    [expenses, from, to, ccFilter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const confirmed = useMemo(() => periodStays.filter(s => s.status === 'Confirmed'), [periodStays])

  const totals = useMemo(() => {
    const acc = r2(sum(confirmed, s => s.total_price_zar))
    const accVat = r2(sum(confirmed, s => accommodationVat(s.total_price_zar)))
    const oth = r2(sum(periodExpenses, x => x.amount_zar))
    const othVat = r2(sum(periodExpenses, x => x.vat_zar))
    const nights = sum(confirmed, s => nightsBetween(s.check_in, s.check_out))
    return { acc, accVat, oth, othVat, total: r2(acc + oth), vat: r2(accVat + othVat), nights, avg: nights ? r2(acc / nights) : 0 }
  }, [confirmed, periodExpenses])

  const byCostCentre = useMemo(() => {
    const a = confirmed.map(s => ({ k: s.cost_centre || 'No cost centre', v: s.total_price_zar }))
    const b = periodExpenses.map(x => ({ k: x.cost_centre || 'No cost centre', v: x.amount_zar }))
    return groupSum([...a, ...b], x => x.k, x => x.v).sort((x, y) => y.value - x.value)
  }, [confirmed, periodExpenses])

  const byMonth = useMemo(() => {
    const a = confirmed.map(s => ({ k: monthKey(s.check_in), v: s.total_price_zar }))
    const b = periodExpenses.map(x => ({ k: monthKey(x.expense_date), v: x.amount_zar }))
    return groupSum([...a, ...b], x => x.k, x => x.v).sort((x, y) => (x.label < y.label ? -1 : 1)).map(r => ({ ...r, label: monthLabel(r.label) }))
  }, [confirmed, periodExpenses])

  const byCategory = useMemo(() => {
    const rows = [{ label: 'Accommodation', value: totals.acc }, ...groupSum(periodExpenses, x => x.category, x => x.amount_zar)]
    return rows.filter(r => r.value > 0).sort((x, y) => y.value - x.value)
  }, [periodExpenses, totals.acc])

  const byHotel = useMemo(
    () => groupSum(confirmed, s => s.meta?.hotelName || 'Unknown property', s => s.total_price_zar).sort((x, y) => y.value - x.value).slice(0, 8),
    [confirmed],
  )

  const guestName = s => [s.lead_guest?.firstName, s.lead_guest?.lastName].filter(Boolean).join(' ') || '—'
  const periodLabel = PERIODS.find(p => p.key === period)?.label || ''
  const safeName = (account?.company_name || 'Company').replace(/[^a-z0-9]+/gi, '_')

  function exportStatement() {
    const rows = []
    rows.push(['BLY. Travel — Corporate travel spend statement'])
    rows.push(['Company', account.company_name])
    rows.push(['Period', from ? `${from} to ${to}` : 'All time'])
    rows.push(['Cost centre filter', ccFilter === '__all' ? 'All' : ccFilter === '__none' ? 'No cost centre' : ccFilter])
    rows.push(['Generated', new Date().toLocaleString('en-ZA')])
    rows.push([])
    rows.push(['ACCOMMODATION (confirmed stays, dated by check-in)'])
    rows.push(['Check-in', 'Check-out', 'Nights', 'Property', 'Room', 'Guest', 'Cost centre', 'BLY reference', 'Total incl. VAT (ZAR)', 'VAT included (est. 15%)'])
    ;[...confirmed].sort((a, b) => (a.check_in < b.check_in ? -1 : 1)).forEach(s => rows.push([
      s.check_in, s.check_out, nightsBetween(s.check_in, s.check_out), s.meta?.hotelName || '', s.meta?.roomName || '',
      guestName(s), s.cost_centre || '', s.agency_reference || '', r2(s.total_price_zar).toFixed(2), accommodationVat(s.total_price_zar).toFixed(2),
    ]))
    rows.push(['', '', '', '', '', '', '', 'Accommodation subtotal', totals.acc.toFixed(2), totals.accVat.toFixed(2)])
    rows.push([])
    rows.push(['OTHER TRAVEL COSTS'])
    rows.push(['Date', 'Category', 'Supplier', 'Description', 'Traveller', 'Cost centre', 'Reference', 'Total incl. VAT (ZAR)', 'VAT (ZAR)'])
    ;[...periodExpenses].sort((a, b) => (a.expense_date < b.expense_date ? -1 : 1)).forEach(x => rows.push([
      x.expense_date, x.category, x.supplier || '', x.description || '', x.traveller_name || '', x.cost_centre || '', x.reference || '',
      r2(x.amount_zar).toFixed(2), r2(x.vat_zar).toFixed(2),
    ]))
    rows.push(['', '', '', '', '', '', 'Other costs subtotal', totals.oth.toFixed(2), totals.othVat.toFixed(2)])
    rows.push([])
    rows.push(['TOTAL SPEND (ZAR)', totals.total.toFixed(2)])
    rows.push(['TOTAL VAT INCLUDED (ZAR)', totals.vat.toFixed(2)])
    rows.push([])
    rows.push(['By cost centre'])
    byCostCentre.forEach(r => rows.push([r.label, r.value.toFixed(2)]))
    rows.push([])
    rows.push(['Note: accommodation VAT is an estimate (15% included in the price). This is a spend statement, not a tax invoice.'])
    downloadCsv(`BLY_Statement_${safeName}_${from || 'all'}_${to || 'time'}.csv`, rows)
  }

  // ── Guards ──────────────────────────────────────────────
  if (!adminAccount && authLoading) return null
  if (!account) {
    return (
      <div style={{ ...st.wrap, textAlign: 'center' }}>
        <h1 style={st.h1}>Corporate expenses</h1>
        <p style={{ ...st.sub, marginBottom: 20 }}>Sign in to the Corporate Portal to see your company's travel spend.</p>
        <Link to="/corporate/login" style={{ ...st.btn('accent'), textDecoration: 'none', display: 'inline-block' }}>Corporate sign in</Link>
      </div>
    )
  }

  const tabs = [
    ['overview', 'Overview'],
    ['stays', `Stays (${periodStays.length})`],
    ['other', `Other costs (${periodExpenses.length})`],
    ...(isCompanyAdmin ? [['centres', 'Cost centres'], ['team', 'Team']] : []),
  ]

  return (
    <div style={adminAccount ? { padding: '8px 0' } : st.wrap}>
      <style>{`@media print { nav, .no-print { display: none !important } body { background: #fff !important } }`}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h1 style={st.h1}>{adminAccount ? `${account.company_name} — spend` : 'Travel expenses'}</h1>
          <div style={st.sub}>
            {adminAccount ? 'Admin view of this company\'s expense tracking.' : `${account.company_name} · ${isCompanyAdmin ? 'Company admin: you see all travel for your company' : 'Traveller: you see your own bookings and costs'}`}
          </div>
        </div>
        {onClose && <button className="no-print" style={st.btn('ghost')} onClick={onClose}>Close</button>}
      </div>

      <div style={st.tabs} className="no-print">
        {tabs.map(([k, label]) => <button key={k} style={st.tab(tab === k)} onClick={() => { setTab(k); setNotice(null) }}>{label}</button>)}
      </div>

      {error && <div style={st.err}>{error}</div>}
      {notice && <div style={st.ok}>{notice}</div>}

      {(tab === 'overview' || tab === 'stays' || tab === 'other') && (
        <div style={st.filters} className="no-print">
          <select style={st.select} value={period} onChange={e => setPeriod(e.target.value)}>
            {PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <select style={st.select} value={ccFilter} onChange={e => setCcFilter(e.target.value)}>
            <option value="__all">All cost centres</option>
            <option value="__none">No cost centre</option>
            {ccOptions.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <button style={st.btn('ghost')} onClick={load}>Refresh</button>
        </div>
      )}

      {loading ? <div style={st.empty}>Loading…</div> : (
        <>
          {tab === 'overview' && (
            <>
              <div style={st.kpis}>
                {[
                  ['Total spend', money(totals.total)],
                  ['Accommodation', money(totals.acc)],
                  ['Other travel', money(totals.oth)],
                  ['Room nights', totals.nights],
                  ['Avg nightly rate', money(totals.avg)],
                  ['VAT included (est.)', money(totals.vat)],
                ].map(([l, v]) => (
                  <div key={l} style={st.kpi}><div style={st.kpiLabel}>{l}</div><div style={st.kpiVal}>{v}</div></div>
                ))}
              </div>

              <div style={st.grid2}>
                <div style={st.card}><div style={st.cardTitle}>Spend by cost centre</div><Bars rows={byCostCentre} /></div>
                <div style={st.card}><div style={st.cardTitle}>Spend by month</div><Bars rows={byMonth} /></div>
                <div style={st.card}><div style={st.cardTitle}>Spend by category</div><Bars rows={byCategory} /></div>
                <div style={st.card}><div style={st.cardTitle}>Top properties</div><Bars rows={byHotel} empty="No confirmed stays in this period" /></div>
              </div>

              <div style={st.card} className="no-print">
                <div style={st.cardTitle}>Monthly statement</div>
                <p style={{ ...st.note, marginBottom: 12 }}>
                  {periodLabel}{ccFilter !== '__all' ? ' · filtered by cost centre' : ''}. Includes every confirmed stay and other cost with VAT breakdown and totals per cost centre.
                  Accommodation VAT is an estimate (15% included in the price) and this is a spend statement, not a tax invoice.
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button style={st.btn('accent')} onClick={exportStatement}>Download statement (Excel / CSV)</button>
                  <button style={st.btn('ghost')} onClick={() => window.print()}>Print / save as PDF</button>
                </div>
              </div>
            </>
          )}

          {tab === 'stays' && <StaysTable rows={periodStays} guestName={guestName} />}

          {tab === 'other' && (
            <OtherCosts
              account={account} rows={periodExpenses} centres={centres} ccOptions={ccOptions}
              defaultTraveller={user?.email || ''} onChanged={load} setError={setError} setNotice={setNotice}
            />
          )}

          {tab === 'centres' && isCompanyAdmin && (
            <CostCentres account={account} centres={centres} onChanged={load} setError={setError} setNotice={setNotice} />
          )}

          {tab === 'team' && isCompanyAdmin && (
            <Team account={account} members={members} selfId={user?.id} onChanged={load} setError={setError} setNotice={setNotice} />
          )}
        </>
      )}
    </div>
  )
}

function StaysTable({ rows, guestName }) {
  return (
    <div style={{ ...st.card, overflowX: 'auto' }}>
      <table style={st.table}>
        <thead>
          <tr>{['Check-in', 'Nights', 'Property / room', 'Guest', 'Cost centre', 'Reference', 'Status', 'Total'].map(h => <th key={h} style={st.th}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={8} style={st.empty}>No stays in this period. Stays booked while signed in to the Corporate Portal appear here automatically.</td></tr>}
          {rows.map(s => {
            const live = s.status === 'Confirmed'
            return (
              <tr key={s.id} style={{ opacity: live ? 1 : 0.5 }}>
                <td style={st.td}>{fmtDate(s.check_in)}</td>
                <td style={st.td}>{nightsBetween(s.check_in, s.check_out)}</td>
                <td style={st.td}><strong>{s.meta?.hotelName || '—'}</strong><div style={st.note}>{s.meta?.roomName}</div></td>
                <td style={st.td}>{guestName(s)}</td>
                <td style={st.td}>{s.cost_centre || '—'}</td>
                <td style={{ ...st.td, fontSize: 12 }}>{s.agency_reference || '—'}</td>
                <td style={st.td}><span style={st.pill(live ? 'green' : s.status === 'Cancelled' || s.status === 'Failed' ? 'red' : 'grey')}>{s.status}</span></td>
                <td style={{ ...st.td, fontWeight: 700, whiteSpace: 'nowrap' }}>{live ? money(s.total_price_zar) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function OtherCosts({ account, rows, centres, ccOptions, defaultTraveller, onChanged, setError, setNotice }) {
  const blank = { expense_date: ymd(new Date()), category: 'Flights', cost_centre: '', supplier: '', traveller_name: '', description: '', amount_zar: '', vat_zar: '', reference: '' }
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(blank)
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }))

  async function save() {
    setError(null)
    const amount = Number(f.amount_zar)
    const vat = Number(f.vat_zar || 0)
    if (!f.expense_date || !(amount > 0)) { setError('Enter a date and an amount greater than zero.'); return }
    if (vat < 0 || vat > amount) { setError('VAT cannot be negative or more than the total amount.'); return }
    setSaving(true)
    const { error } = await supabase.from('corporate_expenses').insert({
      corporate_account_id: account.id,
      expense_date: f.expense_date,
      category: f.category,
      cost_centre: f.cost_centre.trim() || null,
      supplier: f.supplier.trim() || null,
      traveller_name: (f.traveller_name || defaultTraveller || '').trim() || null,
      description: f.description.trim() || null,
      amount_zar: amount,
      vat_zar: vat,
      reference: f.reference.trim() || null,
    })
    setSaving(false)
    if (error) { setError(error.message); return }
    setF(blank); setOpen(false); setNotice('Cost added.'); onChanged()
  }

  async function remove(x) {
    if (!window.confirm(`Delete this ${x.category} cost of ${money(x.amount_zar)}?`)) return
    const { error } = await supabase.from('corporate_expenses').delete().eq('id', x.id)
    if (error) { setError(error.message); return }
    setNotice('Cost deleted.'); onChanged()
  }

  const centreCodes = centres.filter(c => c.is_active).map(c => c.code)

  return (
    <>
      <div style={{ marginBottom: 14 }} className="no-print">
        <button style={st.btn('accent')} onClick={() => setOpen(o => !o)}>{open ? 'Cancel' : '+ Add travel cost'}</button>
      </div>

      {open && (
        <div style={st.card} className="no-print">
          <div style={st.cardTitle}>New travel cost</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            <div><label style={st.label}>Date</label><input style={st.input} type="date" value={f.expense_date} onChange={e => set('expense_date', e.target.value)} /></div>
            <div><label style={st.label}>Category</label>
              <select style={st.input} value={f.category} onChange={e => set('category', e.target.value)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
            </div>
            <div><label style={st.label}>Cost centre / project</label>
              {centreCodes.length ? (
                <select style={st.input} value={f.cost_centre} onChange={e => set('cost_centre', e.target.value)}>
                  <option value="">None</option>{centreCodes.map(c => <option key={c}>{c}</option>)}
                </select>
              ) : <input style={st.input} value={f.cost_centre} onChange={e => set('cost_centre', e.target.value)} placeholder="e.g. PROJ-1042" list="cc-list" />}
              <datalist id="cc-list">{ccOptions.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <div><label style={st.label}>Supplier</label><input style={st.input} value={f.supplier} onChange={e => set('supplier', e.target.value)} placeholder="e.g. Avis, FlySafair" /></div>
            <div><label style={st.label}>Traveller</label><input style={st.input} value={f.traveller_name} onChange={e => set('traveller_name', e.target.value)} placeholder={defaultTraveller || 'Name'} /></div>
            <div><label style={st.label}>Reference / invoice no.</label><input style={st.input} value={f.reference} onChange={e => set('reference', e.target.value)} /></div>
            <div><label style={st.label}>Total amount incl. VAT (R)</label><input style={st.input} type="number" min="0" step="0.01" value={f.amount_zar} onChange={e => set('amount_zar', e.target.value)} /></div>
            <div><label style={st.label}>of which VAT (R)</label><input style={st.input} type="number" min="0" step="0.01" value={f.vat_zar} onChange={e => set('vat_zar', e.target.value)} /></div>
          </div>
          <div style={{ marginTop: 12 }}><label style={st.label}>Description</label><input style={st.input} value={f.description} onChange={e => set('description', e.target.value)} placeholder="e.g. JNB–CPT return, site visit" /></div>
          <div style={{ marginTop: 14 }}><button style={st.btn('accent')} disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save cost'}</button></div>
        </div>
      )}

      <div style={{ ...st.card, overflowX: 'auto' }}>
        <table style={st.table}>
          <thead><tr>{['Date', 'Category', 'Supplier / description', 'Traveller', 'Cost centre', 'Reference', 'Total', 'VAT', ''].map(h => <th key={h} style={st.th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} style={st.empty}>No other travel costs in this period.</td></tr>}
            {rows.map(x => (
              <tr key={x.id}>
                <td style={st.td}>{fmtDate(x.expense_date)}</td>
                <td style={st.td}>{x.category}</td>
                <td style={st.td}><strong>{x.supplier || '—'}</strong><div style={st.note}>{x.description}</div></td>
                <td style={st.td}>{x.traveller_name || '—'}</td>
                <td style={st.td}>{x.cost_centre || '—'}</td>
                <td style={{ ...st.td, fontSize: 12 }}>{x.reference || '—'}</td>
                <td style={{ ...st.td, fontWeight: 700, whiteSpace: 'nowrap' }}>{money(x.amount_zar)}</td>
                <td style={{ ...st.td, whiteSpace: 'nowrap' }}>{money(x.vat_zar)}</td>
                <td style={st.td} className="no-print"><button style={{ ...st.btn('ghost'), padding: '4px 10px', color: '#dc2626' }} onClick={() => remove(x)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function CostCentres({ account, centres, onChanged, setError, setNotice }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')

  async function add() {
    setError(null)
    const c = code.trim()
    if (!c) { setError('Enter a code.'); return }
    const { error } = await supabase.from('corporate_cost_centres').insert({ corporate_account_id: account.id, code: c, name: name.trim() || null })
    if (error) { setError(error.code === '23505' ? `Cost centre "${c}" already exists.` : error.message); return }
    setCode(''); setName(''); setNotice('Cost centre added.'); onChanged()
  }
  async function toggle(c) {
    const { error } = await supabase.from('corporate_cost_centres').update({ is_active: !c.is_active }).eq('id', c.id)
    if (error) { setError(error.message); return }
    onChanged()
  }

  return (
    <div style={st.card}>
      <div style={st.cardTitle}>Cost centres / project codes</div>
      <p style={{ ...st.note, marginBottom: 12 }}>Staff pick one of these when booking or logging a cost. Deactivate a code instead of deleting it so past spend keeps its label.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input style={{ ...st.input, width: 170 }} placeholder="Code, e.g. PROJ-1042" value={code} onChange={e => setCode(e.target.value)} />
        <input style={{ ...st.input, width: 240 }} placeholder="Name (optional)" value={name} onChange={e => setName(e.target.value)} />
        <button style={st.btn('accent')} onClick={add}>Add</button>
      </div>
      <table style={st.table}>
        <thead><tr>{['Code', 'Name', 'Status', ''].map(h => <th key={h} style={st.th}>{h}</th>)}</tr></thead>
        <tbody>
          {centres.length === 0 && <tr><td colSpan={4} style={st.empty}>No cost centres yet. Staff can still type a free-text code when booking.</td></tr>}
          {centres.map(c => (
            <tr key={c.id}>
              <td style={{ ...st.td, fontWeight: 700 }}>{c.code}</td>
              <td style={st.td}>{c.name || '—'}</td>
              <td style={st.td}><span style={st.pill(c.is_active ? 'green' : 'grey')}>{c.is_active ? 'Active' : 'Inactive'}</span></td>
              <td style={st.td}><button style={{ ...st.btn('ghost'), padding: '4px 12px' }} onClick={() => toggle(c)}>{c.is_active ? 'Deactivate' : 'Activate'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Team({ account, members, selfId, onChanged, setError, setNotice }) {
  const blank = { full_name: '', email: '', password: '', member_role: 'traveller' }
  const [f, setF] = useState(blank)
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }))

  async function add() {
    setError(null)
    if (!f.email.trim() || f.password.length < 8) { setError('Enter an email and a temporary password of at least 8 characters.'); return }
    setSaving(true)
    const { data, error } = await supabase.functions.invoke('corporate-member-create', {
      body: { corporate_account_id: account.id, ...f, email: f.email.trim() },
    })
    setSaving(false)
    if (error || data?.error) {
      let msg = data?.error || error?.message || 'Could not add this person.'
      try { const j = await error?.context?.json?.(); if (j?.error) msg = j.error } catch { /* ignore */ }
      setError(msg); return
    }
    setF(blank); setNotice(`${f.email.trim()} added. Send them the temporary password and the sign-in link (blytravel.co.za/corporate/login).`); onChanged()
  }

  async function update(m, patch) {
    const { error } = await supabase.from('corporate_members').update(patch).eq('id', m.id)
    if (error) { setError(error.message); return }
    onChanged()
  }

  return (
    <div style={st.card}>
      <div style={st.cardTitle}>Team</div>
      <p style={{ ...st.note, marginBottom: 12 }}>
        <strong>Admins</strong> (approvers) see all of the company's travel spend and manage cost centres and the team. Bookings are never held for approval: staff book straight away and your admins review spend afterwards.
        <strong> Travellers</strong> book at your company rate and see only their own stays and costs.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 16 }}>
        <input style={st.input} placeholder="Full name" value={f.full_name} onChange={e => set('full_name', e.target.value)} />
        <input style={st.input} placeholder="Email" type="email" value={f.email} onChange={e => set('email', e.target.value)} />
        <input style={st.input} placeholder="Temporary password (8+)" type="text" value={f.password} onChange={e => set('password', e.target.value)} />
        <select style={st.input} value={f.member_role} onChange={e => set('member_role', e.target.value)}>
          <option value="traveller">Traveller</option>
          <option value="admin">Admin / approver</option>
        </select>
        <button style={st.btn('accent')} disabled={saving} onClick={add}>{saving ? 'Adding…' : 'Add person'}</button>
      </div>
      <table style={st.table}>
        <thead><tr>{['Name', 'Email', 'Role', 'Status', ''].map(h => <th key={h} style={st.th}>{h}</th>)}</tr></thead>
        <tbody>
          {members.map(m => {
            const self = m.user_id === selfId
            return (
              <tr key={m.id}>
                <td style={{ ...st.td, fontWeight: 700 }}>{m.full_name || '—'}{self ? ' (you)' : ''}</td>
                <td style={st.td}>{m.email || '—'}</td>
                <td style={st.td}>{m.member_role === 'admin' ? 'Admin / approver' : 'Traveller'}</td>
                <td style={st.td}><span style={st.pill(m.is_active ? 'green' : 'grey')}>{m.is_active ? 'Active' : 'Inactive'}</span></td>
                <td style={st.td}>
                  {!self && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button style={{ ...st.btn('ghost'), padding: '4px 10px' }} onClick={() => update(m, { member_role: m.member_role === 'admin' ? 'traveller' : 'admin' })}>
                        Make {m.member_role === 'admin' ? 'traveller' : 'admin'}
                      </button>
                      <button style={{ ...st.btn('ghost'), padding: '4px 10px' }} onClick={() => update(m, { is_active: !m.is_active })}>
                        {m.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

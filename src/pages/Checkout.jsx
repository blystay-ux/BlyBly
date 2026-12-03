import { useState, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { calculateGuestPriceZAR, prefetchZARRates, formatDisplayPrice } from '../lib/pricing'
import { useAuth } from '../contexts/AuthContext'

function addNights(dateStr, nights) {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + nights)
  return d.toISOString().split('T')[0]
}

function emptyGuest() {
  return { firstName: '', lastName: '' }
}

function emptyLeadGuest() {
  return {
    firstName: '', lastName: '', title: 'MR', birthDate: '',
    email: '', phone: '', address: '', city: '', state: '', zip: '', country: 'ZA',
  }
}

const s = {
  page: { maxWidth: 640, margin: '0 auto', padding: '0 0 100px' },
  topBar: {
    position: 'sticky', top: 'var(--nav-height)', zIndex: 10,
    background: 'var(--bg)', borderBottom: '1px solid var(--border)',
    padding: '16px 24px',
  },
  back: {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    fontSize: 14, fontWeight: 500, color: 'var(--text-muted)',
    cursor: 'pointer', background: 'none', border: 'none', marginBottom: 4,
  },
  hotelName: {
    fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 20,
    letterSpacing: '-0.02em', color: 'var(--text)',
  },
  hotelMeta: { fontSize: 13, color: 'var(--text-muted)', marginTop: 2 },
  content: { padding: '20px 24px 0' },
  summaryCard: {
    background: 'var(--bg-card)', border: '1px solid var(--border)',
    borderRadius: 16, padding: '16px 18px', marginBottom: 24,
  },
  summaryRow: { display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '4px 0' },
  summaryTotal: {
    display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 800,
    paddingTop: 10, marginTop: 6, borderTop: '1px dashed var(--border)', color: 'var(--text)',
  },
  sectionTitle: {
    fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 18,
    marginTop: 8, marginBottom: 12, letterSpacing: '-0.3px', color: 'var(--text)',
  },
  formLabel: {
    fontSize: 12, fontWeight: 700, color: 'var(--text-muted)',
    marginBottom: 4, marginTop: 12, display: 'block',
  },
  formInput: {
    width: '100%', padding: '10px 12px', borderRadius: 10,
    border: '1.5px solid var(--border)', fontSize: 14,
    fontFamily: 'var(--font-body)', boxSizing: 'border-box',
  },
  formTextarea: {
    width: '100%', padding: '10px 12px', borderRadius: 10,
    border: '1.5px solid var(--border)', fontSize: 14,
    fontFamily: 'var(--font-body)', boxSizing: 'border-box', minHeight: 70,
  },
  formRow: { display: 'flex', gap: 8 },
  guestBlock: { marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border)' },
  paymentNote: {
    background: 'var(--bg-card)', border: '1px solid var(--border)',
    borderRadius: 12, padding: '12px 16px', marginTop: 20,
    fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5,
  },
  ctaBar: {
    position: 'sticky', bottom: 0, zIndex: 10,
    background: 'var(--bg-card)', borderTop: '1px solid var(--border)',
    boxShadow: '0 -4px 20px rgba(0,0,0,0.06)',
    padding: '14px 24px', display: 'flex', alignItems: 'center',
    justifyContent: 'space-between', gap: 16, marginTop: 32,
  },
  ctaBtn: {
    flexShrink: 0, padding: '13px 28px', borderRadius: 99,
    background: '#ef4056', color: '#fff', fontFamily: 'var(--font-display)',
    fontWeight: 700, fontSize: 14, border: 'none', cursor: 'pointer',
  },
  ctaBtnDisabled: { opacity: 0.4, cursor: 'not-allowed' },
  errorBox: {
    background: '#FDEBEC', color: '#ef4056', fontSize: 13,
    fontWeight: 600, padding: '10px 14px', borderRadius: 10, marginTop: 12,
  },
}

export default function Checkout() {
  const navigate   = useNavigate()
  const location   = useLocation()
  const { isInsider, role, corporateAccount } = useAuth()
  const isAdmin = role === 'admin'

  const { property, selectedOffer, prebookResult, checkIn, nights, adults, rooms = 1 } = location.state || {}

  // Derive prices early (before hooks) so useEffect dependency is in scope
  const confirmedRoom = prebookResult?.content?.rooms?.[0]
  const net           = confirmedRoom?.prices?.net  ?? selectedOffer?.plan?.prices?.net
  const sell          = confirmedRoom?.prices?.sell ?? selectedOffer?.plan?.prices?.sell


  // Read promo code stored by /promo page
  const [promo] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('bly_promo')) } catch { return null }
  })

  const [leadGuest, setLeadGuest]             = useState(emptyLeadGuest())
  const [roomGuests, setRoomGuests]           = useState(
    property && adults ? Array.from({ length: adults }, emptyGuest) : []
  )
  const [specialRequests, setSpecialRequests] = useState('')
  const [redirecting, setRedirecting]         = useState(false)
  const [bookingError, setBookingError]       = useState(null)
  const [zarRates, setZarRates]               = useState({})
  const [adminSendEmail, setAdminSendEmail]   = useState(true)
  const [adminBooking, setAdminBooking]       = useState(false)
  // Corporate expense tracking: which cost centre / project code this stay is charged to
  const [costCentre, setCostCentre]           = useState('')
  const [costCentres, setCostCentres]         = useState([])

  useEffect(() => {
    if (!corporateAccount?.id) { setCostCentres([]); return }
    supabase
      .from('corporate_cost_centres')
      .select('code, name')
      .eq('corporate_account_id', corporateAccount.id)
      .eq('is_active', true)
      .order('code')
      .then(({ data }) => setCostCentres(data ?? []))
  }, [corporateAccount?.id])

  // Prefetch ZAR rates for the booking currency + the 3 estimate currencies
  useEffect(() => {
    const currency = sell?.currency
    if (!currency) return
    prefetchZARRates([currency, 'USD', 'EUR', 'GBP']).then(setZarRates)
  }, [sell?.currency])


  if (!property || !selectedOffer || !prebookResult) {
    return (
      <div style={{ padding: 80, textAlign: 'center' }}>
        <p style={{ fontSize: 16, color: 'var(--text-muted)', marginBottom: 20 }}>
          This checkout session isn't available directly — please start from the hotel page.
        </p>
        <button
          onClick={() => navigate('/')}
          style={{
            background: '#ef4056', color: '#fff', borderRadius: 99,
            padding: '12px 28px', fontSize: 14, fontWeight: 700, border: 'none', cursor: 'pointer',
          }}
        >
          ← Back to home
        </button>
      </div>
    )
  }

  const info          = property.propertyInfo
  const zarRate       = sell?.currency ? (zarRates[sell.currency?.toUpperCase()] ?? null) : null
  const guestPrice    = sell
    ? calculateGuestPriceZAR(net?.price ?? sell.price, sell.price, sell.currency, isInsider && !isAdmin, zarRate) // admins always see the PUBLIC rate
    : null
  // For multi-room bookings multiply every price figure by room count
  const multiRoomPrice = guestPrice && rooms > 1
    ? {
        ...guestPrice,
        totalAmount:    Math.round((guestPrice.totalAmount * rooms + Number.EPSILON) * 100) / 100,
        totalAmountZAR: guestPrice.totalAmountZAR != null
          ? Math.round((guestPrice.totalAmountZAR * rooms + Number.EPSILON) * 100) / 100
          : null,
      }
    : guestPrice

  // Apply promo discount to the ZAR amount shown to/charged from the guest
  // (HyperGuest rate is unchanged — BLY absorbs the discount from margin)
  const discountedPrice = promo && multiRoomPrice?.totalAmountZAR != null
    ? {
        ...multiRoomPrice,
        totalAmountZAR:       Math.round(multiRoomPrice.totalAmountZAR * (1 - promo.discount_pct / 100)),
        originalAmountZAR:    multiRoomPrice.totalAmountZAR,
        discountPct:          promo.discount_pct,
      }
    : multiRoomPrice

  function updateLeadGuest(field, value) {
    setLeadGuest(prev => ({ ...prev, [field]: value }))
  }

  function updateRoomGuest(idx, field, value) {
    setRoomGuests(prev => prev.map((g, i) => (i === idx ? { ...g, [field]: value } : g)))
  }

  function leadGuestValid() {
    return (
      leadGuest.firstName && leadGuest.lastName && leadGuest.birthDate &&
      leadGuest.email && leadGuest.phone && leadGuest.address &&
      leadGuest.city && leadGuest.state && leadGuest.zip && leadGuest.country
    )
  }

  // Guest 1 is the lead guest ("Your details"). Only additional guests (2+) get their own name fields.
  function roomGuestsValid() {
    return roomGuests.slice(1).every(g => g.firstName && g.lastName)
  }

  // Guest list sent to HyperGuest: lead guest first, then any additional guests
  function allRoomGuests() {
    return [
      { firstName: leadGuest.firstName, lastName: leadGuest.lastName },
      ...roomGuests.slice(1),
    ]
  }

  // ── PAYMENT FLOW ──────────────────────────────────────────────────────────
  // 1. Save a pending hg_bookings record (no HyperGuest call yet)
  // 2. Get an iKhokha payment link from /api/payment/ikhokha
  // 3. Redirect guest to iKhokha's hosted payment page
  // 4. iKhokha webhook fires on payment → webhook calls hyperguest-book
  // ─────────────────────────────────────────────────────────────────────────
  // Builds + saves the pending hg_bookings row (shared by web checkout and admin booking)
  async function createPendingBooking(extraMeta = {}) {
    const priceForHyperGuest = net || sell
    const agencyReference    = `BLY-${Date.now()}`
    const checkOut           = addNights(checkIn, nights)
    {
      // Id is generated here so we don't need to read the row back (guests can't read hg_bookings)
      const newId = crypto.randomUUID()
      const { error: dbErr } = await supabase
        .from('hg_bookings')
        .insert({
          id:                     newId,
          hyperguest_property_id: property.propertyId,
          agency_reference:       agencyReference,
          status:                 'Pending',
          payment_status:         'unpaid',
          check_in:               checkIn,
          check_out:              checkOut,
          lead_guest:             leadGuest,
          guest_email:            leadGuest.email,
          guest_phone:            leadGuest.phone,
          total_price_zar:        discountedPrice.totalAmountZAR, // always ZAR — button is disabled until this is non-null
          // Corporate expense tracking (a DB trigger nulls these unless the user really belongs to this company)
          ...(corporateAccount?.id ? { corporate_account_id: corporateAccount.id, cost_centre: costCentre.trim() || null } : {}),
          meta: {
            hotelName:    info.name,
            roomName:     selectedOffer.room.roomName,
            ratePlanName: selectedOffer.plan.ratePlanName,
            ...(promo ? { promo_code: promo.code, promo_discount_pct: promo.discount_pct } : {}),
            ...extraMeta,
          },
          checkout_payload: {
            propertyId:       property.propertyId,
            checkIn,
            checkOut,
            agencyReference,
            leadGuest,
            rooms: [{
              roomId:        selectedOffer.room.roomId,
              ratePlanId:    selectedOffer.plan.ratePlanId,
              roomName:      selectedOffer.room.roomName,
              ratePlanName:  selectedOffer.plan.ratePlanName,
              expectedPrice: {
                amount:   priceForHyperGuest.price,
                currency: priceForHyperGuest.currency,
              },
              guests: allRoomGuests(),
              ...(specialRequests ? { specialRequests: [specialRequests] } : {}),
            }],
          },
        })

      if (dbErr) throw new Error(dbErr.message)
      return { id: newId }
    }
  }

  // ADMIN ONLY: book on the card on file, no iKhokha payment link.
  async function handleAdminBook() {
    if (!window.confirm('Book this on the card on file? This books with the hotel immediately and does NOT go through iKhokha.')) return
    setAdminBooking(true)
    setBookingError(null)
    try {
      const hgBooking = await createPendingBooking({ booked_by_admin: true })
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/admin-book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ bookingId: hgBooking.id, sendEmail: adminSendEmail }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Admin booking failed')
      navigate('/admin', { state: { adminBooked: data.bookingId, emailed: data.emailed } })
    } catch (err) {
      console.error('[Checkout] Admin booking failed:', err)
      setBookingError(err.message || 'Admin booking failed')
      setAdminBooking(false)
    }
  }

  async function handleProceedToPayment() {
    setRedirecting(true)
    setBookingError(null)
    try {
      const hgBooking = await createPendingBooking()

      // ── Increment promo code usage count ────────────────────────────────────
      if (promo?.code) {
        await supabase.rpc('use_promo_code', { p_code: promo.code })
        sessionStorage.removeItem('bly_promo')
      }

      // ── Step 2: Get iKhokha payment link (Supabase Edge Function) ──────────
      const { data: { session } } = await supabase.auth.getSession()
      const payHeaders = {
        'Content-Type': 'application/json',
        'apikey':       import.meta.env.VITE_SUPABASE_ANON_KEY,
      }
      if (session?.access_token) {
        payHeaders['Authorization'] = `Bearer ${session.access_token}`
      }
      const payRes = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ikhokha-payment`,
        {
          method:  'POST',
          headers: payHeaders,
          body: JSON.stringify({ bookingId: hgBooking.id }),
        },
      )
      const payData = await payRes.json()

      if (!payRes.ok || !payData.redirectUrl) {
        throw new Error(payData.error || 'Could not create payment link. Please try again.')
      }

      // ── Step 3: Redirect to iKhokha payment page ────────────────────────
      window.location.href = payData.redirectUrl

    } catch (err) {
      console.error('[Checkout] Payment setup failed:', err)
      setBookingError(err.message || 'Something went wrong. Please try again or contact support.')
      setRedirecting(false)
    }
  }

  return (
    <main>
      <div style={s.page}>

        {/* Top bar */}
        <div style={s.topBar}>
          <button style={s.back} onClick={() => navigate(-1)}>← Back to room selection</button>
          <div style={s.hotelName}>{info.name}</div>
          <div style={s.hotelMeta}>{selectedOffer.room.roomName} — {selectedOffer.plan.ratePlanName}</div>
        </div>

        <div style={s.content}>

          {/* Booking summary */}
          <div style={s.summaryCard}>
            <div style={s.summaryRow}>
              <span>Dates</span>
              <span>{checkIn} → {addNights(checkIn, nights)}</span>
            </div>
            <div style={s.summaryRow}>
              <span>Guests</span>
              <span>{adults} {adults === 1 ? 'adult' : 'adults'}</span>
            </div>
            {rooms > 1 && (
              <div style={s.summaryRow}>
                <span>Rooms</span>
                <span>{rooms} rooms</span>
              </div>
            )}
            <div style={s.summaryRow}>
              <span>Board</span>
              <span>{selectedOffer.plan.board}</span>
            </div>
            {promo && discountedPrice?.originalAmountZAR != null && (
              <>
                <div style={{ ...s.summaryRow, color: 'var(--text-muted)', textDecoration: 'line-through' }}>
                  <span>Subtotal</span>
                  <span>R {Number(discountedPrice.originalAmountZAR).toLocaleString('en-ZA')}</span>
                </div>
                <div style={{ ...s.summaryRow, color: '#16a34a', fontWeight: 700 }}>
                  <span>Promo: {promo.code}</span>
                  <span>Applied</span>
                </div>
              </>
            )}
            <div style={s.summaryTotal}>
              <span>Total</span>
              <span>{discountedPrice ? formatDisplayPrice(discountedPrice) : null}</span>
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'right', marginTop: 4 }}>
              Taxes and fees included
            </div>
            {discountedPrice?.totalAmountZAR != null && (() => {
              const estimates = ['USD', 'EUR', 'GBP'].map(cur => {
                const rate = zarRates[cur]
                if (!rate) return null
                const est = Math.round(discountedPrice.totalAmountZAR / rate)
                return `${cur} ${est.toLocaleString()}`
              }).filter(Boolean)
              return estimates.length > 0
                ? <div style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'right', marginTop: 2 }}>{'Est. ' + estimates.join(' · ')}</div>
                : null
            })()}
          </div>

          {/* Lead guest details */}
          <div style={s.sectionTitle}>Your details</div>

          <div style={s.formRow}>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>First name</label>
              <input
                style={s.formInput}
                value={leadGuest.firstName}
                onChange={e => updateLeadGuest('firstName', e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Last name</label>
              <input
                style={s.formInput}
                value={leadGuest.lastName}
                onChange={e => updateLeadGuest('lastName', e.target.value)}
              />
            </div>
          </div>

          <div style={s.formRow}>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Date of birth</label>
              <input
                type="date"
                style={s.formInput}
                value={leadGuest.birthDate}
                onChange={e => updateLeadGuest('birthDate', e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Title</label>
              <select
                style={s.formInput}
                value={leadGuest.title}
                onChange={e => updateLeadGuest('title', e.target.value)}
              >
                <option value="MR">Mr</option>
                <option value="MRS">Mrs</option>
                <option value="MS">Ms</option>
              </select>
            </div>
          </div>

          <div style={s.formRow}>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Email</label>
              <input
                type="email"
                style={s.formInput}
                value={leadGuest.email}
                onChange={e => updateLeadGuest('email', e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Phone</label>
              <input
                style={s.formInput}
                value={leadGuest.phone}
                onChange={e => updateLeadGuest('phone', e.target.value)}
              />
            </div>
          </div>

          <label style={s.formLabel}>Address</label>
          <input
            style={s.formInput}
            value={leadGuest.address}
            onChange={e => updateLeadGuest('address', e.target.value)}
          />

          <div style={s.formRow}>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>City</label>
              <input
                style={s.formInput}
                value={leadGuest.city}
                onChange={e => updateLeadGuest('city', e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>State / Province</label>
              <input
                style={s.formInput}
                value={leadGuest.state}
                onChange={e => updateLeadGuest('state', e.target.value)}
              />
            </div>
          </div>

          <div style={s.formRow}>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Zip / Postal code</label>
              <input
                style={s.formInput}
                value={leadGuest.zip}
                onChange={e => updateLeadGuest('zip', e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={s.formLabel}>Country code</label>
              <input
                style={s.formInput}
                value={leadGuest.country}
                onChange={e => updateLeadGuest('country', e.target.value.toUpperCase())}
                maxLength={2}
                placeholder="ZA"
              />
            </div>
          </div>

          {/* Additional guests (guest 1 = the lead guest above) */}
          {roomGuests.length > 1 && <div style={s.guestBlock}>
            <div style={{ ...s.sectionTitle, marginTop: 0, fontSize: 16 }}>
              Additional guests
            </div>
            {roomGuests.map((g, i) => i === 0 ? null : (
              <div key={i} style={s.formRow}>
                <div style={{ flex: 1 }}>
                  <label style={s.formLabel}>Guest {i + 1} first name</label>
                  <input
                    style={s.formInput}
                    value={g.firstName}
                    onChange={e => updateRoomGuest(i, 'firstName', e.target.value)}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={s.formLabel}>Guest {i + 1} last name</label>
                  <input
                    style={s.formInput}
                    value={g.lastName}
                    onChange={e => updateRoomGuest(i, 'lastName', e.target.value)}
                  />
                </div>
              </div>
            ))}
          </div>}

          {/* Corporate: cost centre / project code for expense tracking */}
          {corporateAccount?.id && (
            <div style={s.guestBlock}>
              <label style={s.formLabel}>Cost centre / project code (optional)</label>
              {costCentres.length > 0 ? (
                <select
                  style={s.formInput}
                  value={costCentre}
                  onChange={e => setCostCentre(e.target.value)}
                >
                  <option value="">No cost centre</option>
                  {costCentres.map(c => (
                    <option key={c.code} value={c.code}>{c.code}{c.name ? ` — ${c.name}` : ''}</option>
                  ))}
                </select>
              ) : (
                <input
                  style={s.formInput}
                  value={costCentre}
                  onChange={e => setCostCentre(e.target.value)}
                  placeholder="e.g. PROJ-1042"
                />
              )}
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                Shows on {corporateAccount.company_name}'s expense report and monthly statement.
              </div>
            </div>
          )}

          {/* Special requests */}
          <div style={s.guestBlock}>
            <label style={s.formLabel}>Special requests (optional)</label>
            <textarea
              style={s.formTextarea}
              value={specialRequests}
              onChange={e => setSpecialRequests(e.target.value)}
              placeholder="e.g. Non-smoking room, high floor, late check-in"
            />
          </div>

          {/* ADMIN ONLY — book on card on file, bypasses iKhokha */}
          {isAdmin && (
            <div style={{ border: '2px dashed #ef4056', borderRadius: 12, padding: 16, margin: '24px 0', background: '#fff7f8' }}>
              <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 6 }}>Admin: book on card on file</div>
              <div style={{ fontSize: 12, color: '#666', marginBottom: 10 }}>
                Books straight with the hotel using the card in Supabase. No iKhokha link is created. Collect payment from the guest yourself. The price shown is the public rate.
              </div>
              <label style={{ fontSize: 12, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
                <input type="checkbox" checked={adminSendEmail} onChange={e => setAdminSendEmail(e.target.checked)} />
                Email the booking confirmation to the guest
              </label>
              <button
                style={{ ...s.ctaBtn, width: '100%', ...(!leadGuestValid() || !roomGuestsValid() || adminBooking ? s.ctaBtnDisabled : {}) }}
                disabled={!leadGuestValid() || !roomGuestsValid() || adminBooking}
                onClick={handleAdminBook}
              >
                {adminBooking ? 'Booking…' : 'Book on card on file →'}
              </button>
            </div>
          )}

          {/* Payment note */}
          <div style={s.paymentNote}>
            🔒 You'll be taken to a secure payment page to complete your booking.
            Your reservation is only confirmed once payment is received.
          </div>

          {bookingError && <div style={s.errorBox}>{bookingError}</div>}
        </div>

        {/* Sticky CTA */}
        <div style={s.ctaBar}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {discountedPrice ? formatDisplayPrice(discountedPrice) : null}
            </div>
            {promo && discountedPrice?.originalAmountZAR && (
              <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 600, marginTop: 1 }}>
                Promo code applied
              </div>
            )}
            {discountedPrice?.totalAmountZAR != null && (() => {
              const estimates = ['USD', 'EUR', 'GBP'].map(cur => {
                const rate = zarRates[cur]
                if (!rate) return null
                const est = Math.round(discountedPrice.totalAmountZAR / rate)
                return `${cur} ${est.toLocaleString()}`
              }).filter(Boolean)
              return estimates.length > 0
                ? <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>{'Est. ' + estimates.join(' · ')}</div>
                : null
            })()}
          </div>
          <button
            style={{
              ...s.ctaBtn,
              ...(!leadGuestValid() || !roomGuestsValid() || redirecting || !discountedPrice?.totalAmountZAR ? s.ctaBtnDisabled : {}),
            }}
            disabled={!leadGuestValid() || !roomGuestsValid() || redirecting || !discountedPrice?.totalAmountZAR}
            onClick={handleProceedToPayment}
          >
            {redirecting ? 'Setting up payment…' : !discountedPrice?.totalAmountZAR ? 'Loading price…' : 'Proceed to payment →'}
          </button>
        </div>

      </div>
    </main>
  )
}

import { Routes, Route } from 'react-router-dom'
import Contact from './pages/Contact'
import { AuthProvider } from './contexts/AuthContext'
import Navbar from './components/Navbar'
import Home from './pages/Home'
import Search from './pages/Search'
import HotelDetail from './pages/HotelDetail'
import Checkout from './pages/Checkout'
import ManageBooking from './pages/ManageBooking'
import Auth from './pages/Auth'
import ListHotel from './pages/ListHotel'
import Admin from './pages/Admin'
import ManageHotel from './pages/ManageHotel'
import MyBookings from './pages/MyBookings'
import Extranet from './pages/Extranet'
import BlyInsiders from './pages/BlyInsiders'
import Terms from './pages/Terms'
import ComingSoon from './pages/ComingSoon'
import DestinationsPage from './pages/DestinationsPage'
import DestinationPage from './pages/DestinationPage'
import BookingSuccess from './pages/BookingSuccess'
import BookingPaymentFailed from './pages/BookingPaymentFailed'
import Win from './pages/Win'
import CorporateLogin from './pages/CorporateLogin'
import CorporateRequest from './pages/CorporateRequest'
import CorporateExpenses from './pages/CorporateExpenses'
import WriteReview from './pages/WriteReview'
import PromoCode from './pages/PromoCode'
import GroupRequest from './pages/GroupRequest'
import FlightRequest from './pages/FlightRequest'
import EventsCalendar from './pages/EventsCalendar'
import EventPage from './pages/EventPage'
import Trips from './pages/Trips'
import SeoManager from './seo/SeoManager'

export default function App() {
  return (
    <AuthProvider>
      <SeoManager />
      <Navbar />
      <Routes>
        <Route path="/"                    element={<Home />} />
        <Route path="/search"              element={<Search />} />
        <Route path="/hotel/:slug"         element={<HotelDetail />} />
        <Route path="/checkout"            element={<Checkout />} />
        <Route path="/manage-booking"      element={<ManageBooking />} />
        <Route path="/auth"                element={<Auth />} />
        <Route path="/list-hotel"          element={<ListHotel />} />
        <Route path="/admin"               element={<Admin />} />
        <Route path="/manage-hotel"        element={<ManageHotel />} />
        <Route path="/my-bookings"         element={<MyBookings />} />
        <Route path="/extranet"            element={<Extranet />} />
        <Route path="/insiders"            element={<BlyInsiders />} />
        <Route path="/terms"               element={<Terms />} />
        <Route path="/contact"             element={<Contact />} />
        <Route path="/partners"            element={<ComingSoon />} />
        <Route path="/destinations"        element={<DestinationsPage />} />
        <Route path="/accommodation/:slug" element={<DestinationPage />} />

        {/* iKhokha redirects here after payment */}
        <Route path="/booking/success"       element={<BookingSuccess />} />
        <Route path="/booking/payment-failed" element={<BookingPaymentFailed />} />
        <Route path="/win"                    element={<Win />} />
        <Route path="/corporate/login"       element={<CorporateLogin />} />
        <Route path="/corporate/request"     element={<CorporateRequest />} />
        <Route path="/corporate/expenses"    element={<CorporateExpenses />} />

        {/* Review flow */}
        <Route path="/review/hg/:hgBookingId" element={<WriteReview />} />

        {/* Promo code redemption */}
        <Route path="/promo" element={<PromoCode />} />
        <Route path="/group-request" element={<GroupRequest />} />
        <Route path="/flights" element={<FlightRequest />} />

        {/* Gated guest itineraries */}
        <Route path="/trips" element={<Trips />} />
        <Route path="/trips/:id" element={<Trips />} />
        <Route path="/trip/:token" element={<Trips />} />

        {/* Events calendar */}
        <Route path="/events/south-africa" element={<EventsCalendar />} />
        <Route path="/events/:slug" element={<EventPage />} />
      </Routes>
    </AuthProvider>
  )
}

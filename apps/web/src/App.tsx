import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { PublicLayout } from './layouts/PublicLayout';
import { AccountLayout } from './layouts/AccountLayout';
import { RequireAuth, RequireGuest, RequirePermission } from './components/guards';
import { Spinner } from './components/ui';
import Home from './pages/public/Home';
import ExamList from './pages/public/ExamList';
import Categories from './pages/public/Categories';
import ExamDetail from './pages/public/ExamDetail';
import Instructions from './pages/public/Instructions';
import { Login, Register, RegisterSuccess, ForgotPassword, SetPassword } from './pages/public/Auth';
import { Contact, Legal, Verify, NotFound } from './pages/public/Misc';
import Dashboard from './pages/user/Dashboard';
import { MyExams, MyAttempts, Certificates } from './pages/user/Lists';
import Profile from './pages/user/Profile';
import { ResultPage, ReviewPage } from './pages/user/Result';
import { Purchases, Checkout, MockCheckout } from './pages/user/Commerce';

const ExamEngine = lazy(() => import('./pages/exam/ExamEngine'));
const AdminApp = lazy(() => import('./pages/admin/AdminApp'));

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Home />} />
          <Route path="exams" element={<ExamList />} />
          <Route path="categories" element={<Categories />} />
          <Route path="exams/:slug" element={<ExamDetail />} />
          <Route path="exams/:slug/instructions" element={<Instructions />} />
          <Route path="login" element={<RequireGuest><Login /></RequireGuest>} />
          <Route path="register" element={<RequireGuest><Register /></RequireGuest>} />
          <Route path="register/success" element={<RegisterSuccess />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="set-password" element={<SetPassword mode="setup" />} />
          <Route path="reset-password" element={<SetPassword mode="reset" />} />
          <Route path="contact" element={<Contact />} />
          <Route path="terms" element={<Legal kind="terms" />} />
          <Route path="privacy" element={<Legal kind="privacy" />} />
          <Route path="verify/:code?" element={<Verify />} />
          <Route element={<RequireAuth><AccountLayout /></RequireAuth>}>
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="my-exams" element={<MyExams />} />
            <Route path="attempts" element={<MyAttempts />} />
            <Route path="results/:attemptId" element={<ResultPage />} />
            <Route path="results/:attemptId/review" element={<ReviewPage />} />
            <Route path="certificates" element={<Certificates />} />
            <Route path="purchases" element={<Purchases />} />
            <Route path="profile" element={<Profile />} />
            <Route path="checkout/:orderId" element={<Checkout />} />
            <Route path="checkout/mock/:paymentId" element={<MockCheckout />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="attempt/:attemptId" element={<RequireAuth><ExamEngine /></RequireAuth>} />
        <Route path="admin/*" element={<RequirePermission perm="admin.access"><AdminApp /></RequirePermission>} />
      </Routes>
    </Suspense>
  );
}

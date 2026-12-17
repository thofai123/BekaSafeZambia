import { useEffect, Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import ConsoleLayout from "./ConsoleLayout";
import { isStaff, isAdminRole, isSuperRole } from "./lib";
import { Loading } from "./ui";
import Overview from "./Overview";

const Alerts = lazy(() => import("./Alerts"));
const Cases = lazy(() => import("./Cases"));
const CaseView = lazy(() => import("./CaseView"));
const People = lazy(() => import("./People"));
const Departments = lazy(() => import("./Departments"));
const Audit = lazy(() => import("./Audit"));
const Resources = lazy(() => import("./Resources"));
const Account = lazy(() => import("./Account"));
const Activity = lazy(() => import("./Activity"));

// Staff only. There is no terms screen, profile setup or emergency-contact step here:
// staff sign in with the account their administrator made for them and go straight to work.
export default function ConsoleApp() {
  const { user, isAuthenticated, isLoadingAuth } = useAuth();
  useEffect(() => { document.documentElement.classList.add("console"); return () => document.documentElement.classList.remove("console"); }, []);
  // Not signed in: the staff sign-in page (phone number, with a link to email sign-in).
  if (!isLoadingAuth && !isAuthenticated) return <Navigate to="/console/login" replace />;
  if (isLoadingAuth || !user) return <div className="fixed inset-0 flex items-center justify-center"><Loading /></div>;
  if (!isStaff(user)) return <Navigate to="/beka/" replace />;
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<ConsoleLayout />}>
          <Route index element={<Overview />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="cases" element={<Cases />} />
          <Route path="cases/:id" element={<CaseView />} />
          <Route path="account" element={<Account />} />
          <Route path="people" element={isAdminRole(user) ? <People /> : <Navigate to="/console" replace />} />
          <Route path="resources" element={isAdminRole(user) ? <Resources /> : <Navigate to="/console" replace />} />
          <Route path="activity" element={isAdminRole(user) ? <Activity /> : <Navigate to="/console" replace />} />
          <Route path="departments" element={isSuperRole(user) ? <Departments /> : <Navigate to="/console" replace />} />
          <Route path="audit" element={isSuperRole(user) ? <Audit /> : <Navigate to="/console" replace />} />
          <Route path="*" element={<Navigate to="/console" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

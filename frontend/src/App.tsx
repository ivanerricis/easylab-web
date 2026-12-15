import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import AppErrorBoundary from "@/components/app-error-boundary";
import { ThemeProvider } from "./components/theme-provider";
import { AuthProvider } from "./components/auth-provider";
import { StatusColorsProvider } from "./components/status-colors-provider";
import { BusyGuardProvider } from "@/components/busy-guard-provider";
import RequireAuth from "@/components/require-auth";
import { Toaster } from "./components/ui/sonner";
import LoadingPage from "./components/loadingPage";
import UnhandledErrorPage from "@/pages/UnhandledErrorPage";

const LoginPage = lazy(() => import("@/pages/auth/LoginPage"));
const MainLayout = lazy(() => import("@/pages/MainLayout").then((module) => ({ default: module.MainLayout })));
const DashboardPage = lazy(() => import("@/pages/dashboard/DashboardPage"));
const InterventionsPage = lazy(() => import("@/pages/interventions/InterventionsPage"));
const InterventionPage = lazy(() => import("./pages/interventions/InterventionPage"));
const CustomersPage = lazy(() => import("@/pages/customers/CustomersPage"));
const CustomerPage = lazy(() => import("./pages/customers/CustomerPage"));
const CustomerDevicesPage = lazy(() => import("@/pages/customer-devices/CustomerDevicesPage"));
const CollaboratorsPage = lazy(() => import("@/pages/collaborators/CollaboratorsPage"));
const CollaboratorPage = lazy(() => import("./pages/collaborators/CollaboratorPage"));
const TechnicianPage = lazy(() => import("@/pages/technicians/TechniciansPage"));
const SingleTechnicianPage = lazy(() => import("./pages/technicians/TechnicianPage"));
const ContractsPage = lazy(() => import("@/pages/contracts/ContractsPage"));
const ContractPage = lazy(() => import("./pages/contracts/ContractPage"));
const ProvidersPage = lazy(() => import("@/pages/providers/ProvidersPage"));
const ProviderPage = lazy(() => import("./pages/providers/ProviderPage"));
const DevicesPage = lazy(() => import("@/pages/devices/DevicesPage"));
const IssuesPage = lazy(() => import("@/pages/issues/IssuesPage"));
const CashPage = lazy(() => import("@/pages/cash/CashPage"));
const PurchasesPage = lazy(() => import("@/pages/purchases/PurchasesPage"));
const SettingsPage = lazy(() => import("./pages/settings/SettingsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

export function App() {
    return (
        <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
            <BusyGuardProvider>
                {/* Niente `TooltipProvider` qui: sta in MainLayout, dove sono i tooltip dell'app,
                    così la pagina di login non ne scarica il codice. Una pagina fuori dal layout
                    che mostra tooltip (anche solo la "X" di un dialogo) ne monta uno suo. */}
                <BrowserRouter>
                    <AppErrorBoundary>
                        <AuthProvider>
                            <StatusColorsProvider>
                                <Suspense fallback={<LoadingPage />}>
                                    <Routes>
                                        <Route path="/login" element={<LoginPage />} />
                                        <Route element={<RequireAuth />}>
                                            <Route path="/" element={<MainLayout />}>
                                                <Route index element={<Navigate to="/dashboard" replace />} />
                                                <Route path="dashboard" element={<DashboardPage />} />
                                                {/* I report sono diventati interventi in laboratorio: i vecchi indirizzi (segnalibri,
                                                    link) portano all'elenco con il filtro Tipo = Laboratorio. */}
                                                <Route
                                                    path="reports"
                                                    element={
                                                        <Navigate
                                                            to="/interventions?type=lab&status=open&collaborator=all"
                                                            replace
                                                        />
                                                    }
                                                />
                                                <Route
                                                    path="reports/:id"
                                                    element={
                                                        <Navigate
                                                            to="/interventions?type=lab&status=open&collaborator=all"
                                                            replace
                                                        />
                                                    }
                                                />
                                                <Route path="interventions" element={<InterventionsPage />} />
                                                <Route path="interventions/:id" element={<InterventionPage />} />
                                                <Route path="clients" element={<CustomersPage />} />
                                                {/* Una sola route con il tab facoltativo (vedi `CustomerPage`): con una route
                                                    per tab, cambiare tab smontava e rimontava la pagina, che ricaricava
                                                    cliente, interventi, contratti e dispositivi. */}
                                                <Route path="clients/:id/:tab?" element={<CustomerPage />} />
                                                <Route path="customer-devices" element={<CustomerDevicesPage />} />
                                                <Route path="collaborators" element={<CollaboratorsPage />} />
                                                <Route path="collaborators/:id" element={<CollaboratorPage />} />
                                                <Route path="technicians" element={<TechnicianPage />} />
                                                <Route path="technicians/:id" element={<SingleTechnicianPage />} />
                                                <Route path="contracts" element={<ContractsPage />} />
                                                <Route path="contracts/:id" element={<ContractPage />} />
                                                <Route path="providers" element={<ProvidersPage />} />
                                                <Route path="providers/:id" element={<ProviderPage />} />
                                                <Route path="devices" element={<DevicesPage />} />
                                                <Route path="issues" element={<IssuesPage />} />
                                                <Route path="cash" element={<CashPage />} />
                                                <Route path="purchases" element={<PurchasesPage />} />
                                                <Route path="settings" element={<SettingsPage />} />
                                                <Route path="error" element={<UnhandledErrorPage />} />
                                                <Route path="*" element={<NotFoundPage />} />
                                            </Route>
                                        </Route>
                                    </Routes>
                                </Suspense>
                            </StatusColorsProvider>
                        </AuthProvider>
                    </AppErrorBoundary>
                </BrowserRouter>
                <Toaster
                    closeButton={true}
                    position="top-center"
                    swipeDirections={["left", "right", "top"]}
                    toastOptions={{
                        classNames: {
                            title: "text-base",
                            description: "text-sm",
                            // Dentro la card, a destra e centrata in verticale (di serie sonner la mette fuori,
                            // sull'angolo sinistro). Il `translate` è la proprietà a sé: `transform-none` toglie solo
                            // lo spostamento di sonner. Il testo lascia lo spazio con `pr-12` (vedi `ui/sonner.tsx`).
                            closeButton:
                                "[&>svg]:h-4 [&>svg]:w-4 w-6! h-6! top-1/2! right-3! left-auto! -translate-y-1/2! transform-none!",
                        },
                    }}
                />
            </BusyGuardProvider>
        </ThemeProvider>
    );
}

export default App;

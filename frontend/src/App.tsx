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
import { pageLoaders } from "@/lib/pageLoaders";
import UnhandledErrorPage from "@/pages/UnhandledErrorPage";

const LoginPage = lazy(() => import("@/pages/auth/LoginPage"));
const MainLayout = lazy(() => import("@/pages/MainLayout").then((module) => ({ default: module.MainLayout })));
const DashboardPage = lazy(pageLoaders.dashboard);
const InterventionsPage = lazy(pageLoaders.interventions);
const InterventionPage = lazy(pageLoaders.intervention);
const CustomersPage = lazy(pageLoaders.customers);
const CustomerPage = lazy(pageLoaders.customer);
const CustomerDevicesPage = lazy(pageLoaders.customerDevices);
const CollaboratorsPage = lazy(pageLoaders.collaborators);
const CollaboratorPage = lazy(pageLoaders.collaborator);
const TechnicianPage = lazy(pageLoaders.technicians);
const SingleTechnicianPage = lazy(pageLoaders.technician);
const ContractsPage = lazy(pageLoaders.contracts);
const ContractPage = lazy(pageLoaders.contract);
const ProvidersPage = lazy(pageLoaders.providers);
const ProviderPage = lazy(pageLoaders.provider);
const DevicesPage = lazy(pageLoaders.devices);
const IssuesPage = lazy(pageLoaders.issues);
const CashPage = lazy(pageLoaders.cash);
const PurchasesPage = lazy(pageLoaders.purchases);
const SettingsPage = lazy(pageLoaders.settings);
const NotFoundPage = lazy(pageLoaders.notFound);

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
                                "[&>svg]:h-4 [&>svg]:w-4 w-6! h-6! top-1/2! right-3! left-auto! -translate-y-1/2! transform-none! rounded-(--radius-pill)!",
                        },
                    }}
                />
            </BusyGuardProvider>
        </ThemeProvider>
    );
}

export default App;

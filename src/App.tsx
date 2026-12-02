import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import AppLayout from "@/app/(app)/layout";
import { INICIO, MODO_COMERCIAL } from "@/lib/plataforma";

// Auth & Setup
import LoginPage from "@/app/(auth)/login/page";
const ConfigurarPage = React.lazy(() => import("@/app/configurar/page"));
const OfflinePage = React.lazy(() => import("@/app/offline/page"));

// App routes
const DashboardPage = React.lazy(() => import("@/app/(app)/dashboard/page"));
const VeiculosPage = React.lazy(() => import("@/app/(app)/cadastros/veiculos/page"));
const VeiculoDetalhePage = React.lazy(() => import("@/app/(app)/cadastros/veiculos/[id]/page"));
const ClientesPage = React.lazy(() => import("@/app/(app)/cadastros/clientes/page"));
const ClienteDetalhePage = React.lazy(() => import("@/app/(app)/cadastros/clientes/[id]/page"));
const LocadoresPage = React.lazy(() => import("@/app/(app)/cadastros/locadores/page"));
const FornecedoresPage = React.lazy(() => import("@/app/(app)/cadastros/fornecedores/page"));
const ContasBancariasPage = React.lazy(() => import("@/app/(app)/cadastros/contas-bancarias/page"));
const CategoriasPage = React.lazy(() => import("@/app/(app)/cadastros/categorias/page"));
const EmpresasPage = React.lazy(() => import("@/app/(app)/cadastros/empresas/page"));
const PropostasPage = React.lazy(() => import("@/app/(app)/comercial/propostas/page"));
const ContratosPage = React.lazy(() => import("@/app/(app)/contratos/page"));
const ContratoDetalhePage = React.lazy(() => import("@/app/(app)/contratos/[id]/page"));
const MedicoesPage = React.lazy(() => import("@/app/(app)/medicoes/page"));
const ReceberPage = React.lazy(() => import("@/app/(app)/receber/page"));
const RepassesPage = React.lazy(() => import("@/app/(app)/repasses/page"));
const PagarPage = React.lazy(() => import("@/app/(app)/pagar/page"));
const EspelhoPage = React.lazy(() => import("@/app/(app)/espelho/page"));
const EspelhoDetalhePage = React.lazy(() => import("@/app/(app)/espelho/[id]/page"));
const AprovacaoEspelhoPage = React.lazy(() => import("@/app/aprovacao/espelho/page"));
const ManutencaoPage = React.lazy(() => import("@/app/(app)/manutencao/page"));
const OrdensPage = React.lazy(() => import("@/app/(app)/manutencao/ordens/page"));
const OrdemDetalhePage = React.lazy(() => import("@/app/(app)/manutencao/ordens/[id]/page"));
const PlanosPage = React.lazy(() => import("@/app/(app)/manutencao/planos/page"));
const LeiturasPage = React.lazy(() => import("@/app/(app)/manutencao/leituras/page"));
const DocumentosPage = React.lazy(() => import("@/app/(app)/manutencao/documentos/page"));
const MultasPage = React.lazy(() => import("@/app/(app)/manutencao/multas/page"));
const LicenciamentoPage = React.lazy(() => import("@/app/(app)/manutencao/licenciamento/page"));
const PneusPage = React.lazy(() => import("@/app/(app)/manutencao/pneus/page"));
const RelatoriosPage = React.lazy(() => import("@/app/(app)/relatorios/page"));
const ConfiguracoesPage = React.lazy(() => import("@/app/(app)/configuracoes/page"));
const ImportacaoPage = React.lazy(() => import("@/app/(app)/configuracoes/importacao/page"));

/** app Android do comercial: login, propostas, clientes e consulta da frota (e o contrato gerado da proposta) */
function AppComercial() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/configurar" element={<ConfigurarPage />} />
      <Route path="/offline" element={<OfflinePage />} />
      <Route element={<AppLayout />}>
        <Route path="/comercial/propostas" element={<PropostasPage />} />
        <Route path="/cadastros/clientes" element={<ClientesPage />} />
        <Route path="/cadastros/clientes/:id" element={<ClienteDetalhePage />} />
        <Route path="/cadastros/veiculos" element={<VeiculosPage />} />
        <Route path="/cadastros/veiculos/:id" element={<VeiculoDetalhePage />} />
        <Route path="/contratos/:id" element={<ContratoDetalhePage />} />
      </Route>
      <Route path="*" element={<Navigate to={INICIO} replace />} />
    </Routes>
  );
}

export function App() {
  if (MODO_COMERCIAL) return <AppComercial />;
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/configurar" element={<ConfigurarPage />} />
      <Route path="/offline" element={<OfflinePage />} />
      {/* link público: o cliente aprova o espelho de horas sem login */}
      <Route path="/aprovacao/espelho/:token" element={<AprovacaoEspelhoPage />} />

      {/* Rotas autenticadas protegidas pelo AppLayout */}
      <Route element={<AppLayout />}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />

        {/* Cadastros */}
        <Route path="/cadastros/veiculos" element={<VeiculosPage />} />
        <Route path="/cadastros/veiculos/:id" element={<VeiculoDetalhePage />} />
        <Route path="/cadastros/clientes" element={<ClientesPage />} />
        <Route path="/cadastros/clientes/:id" element={<ClienteDetalhePage />} />
        <Route path="/cadastros/locadores" element={<LocadoresPage />} />
        <Route path="/cadastros/fornecedores" element={<FornecedoresPage />} />
        <Route path="/cadastros/contas-bancarias" element={<ContasBancariasPage />} />
        <Route path="/cadastros/categorias" element={<CategoriasPage />} />
        <Route path="/cadastros/empresas" element={<EmpresasPage />} />

        {/* Comercial */}
        <Route path="/comercial/propostas" element={<PropostasPage />} />

        {/* Operação */}
        <Route path="/contratos" element={<ContratosPage />} />
        <Route path="/contratos/:id" element={<ContratoDetalhePage />} />
        <Route path="/medicoes" element={<MedicoesPage />} />
        <Route path="/receber" element={<ReceberPage />} />
        <Route path="/repasses" element={<RepassesPage />} />
        <Route path="/pagar" element={<PagarPage />} />
        <Route path="/espelho" element={<EspelhoPage />} />
        <Route path="/espelho/:id" element={<EspelhoDetalhePage />} />

        {/* Manutenção / Frota */}
        <Route path="/manutencao" element={<ManutencaoPage />} />
        <Route path="/manutencao/ordens" element={<OrdensPage />} />
        <Route path="/manutencao/ordens/:id" element={<OrdemDetalhePage />} />
        <Route path="/manutencao/planos" element={<PlanosPage />} />
        <Route path="/manutencao/leituras" element={<LeiturasPage />} />
        <Route path="/manutencao/documentos" element={<DocumentosPage />} />
        <Route path="/manutencao/multas" element={<MultasPage />} />
        <Route path="/manutencao/licenciamento" element={<LicenciamentoPage />} />
        <Route path="/manutencao/pneus" element={<PneusPage />} />

        {/* Gestão */}
        <Route path="/relatorios" element={<RelatoriosPage />} />
        <Route path="/configuracoes" element={<ConfiguracoesPage />} />
        <Route path="/configuracoes/importacao" element={<ImportacaoPage />} />
      </Route>

      {/* Rota 404 padrão redireciona para dashboard */}
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default App;

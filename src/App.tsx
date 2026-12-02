import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import AppLayout from "@/app/(app)/layout";
import { INICIO, MODO_COMERCIAL } from "@/lib/plataforma";

// cada tela vira um arquivo à parte (abertura leve); depois que o sistema abre, baixa todas em segundo plano
// para a troca de tela não esperar download
const carregadores: (() => Promise<unknown>)[] = [];
function pagina<T extends React.ComponentType>(carregar: () => Promise<{ default: T }>) {
  carregadores.push(carregar);
  return React.lazy(carregar);
}
function preCarregarTelas() {
  const ocioso = (cb: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(cb) : setTimeout(cb, 1500));
  ocioso(() => carregadores.forEach((c) => c().catch(() => {})));
}
// Auth & Setup
import LoginPage from "@/app/(auth)/login/page";
const ConfigurarPage = pagina(() => import("@/app/configurar/page"));
const OfflinePage = pagina(() => import("@/app/offline/page"));

// App routes
const DashboardPage = pagina(() => import("@/app/(app)/dashboard/page"));
const VeiculosPage = pagina(() => import("@/app/(app)/cadastros/veiculos/page"));
const VeiculoDetalhePage = pagina(() => import("@/app/(app)/cadastros/veiculos/[id]/page"));
const ClientesPage = pagina(() => import("@/app/(app)/cadastros/clientes/page"));
const ClienteDetalhePage = pagina(() => import("@/app/(app)/cadastros/clientes/[id]/page"));
const LocadoresPage = pagina(() => import("@/app/(app)/cadastros/locadores/page"));
const FornecedoresPage = pagina(() => import("@/app/(app)/cadastros/fornecedores/page"));
const ContasBancariasPage = pagina(() => import("@/app/(app)/cadastros/contas-bancarias/page"));
const CategoriasPage = pagina(() => import("@/app/(app)/cadastros/categorias/page"));
const EmpresasPage = pagina(() => import("@/app/(app)/cadastros/empresas/page"));
const PropostasPage = pagina(() => import("@/app/(app)/comercial/propostas/page"));
const ContratosPage = pagina(() => import("@/app/(app)/contratos/page"));
const ContratoDetalhePage = pagina(() => import("@/app/(app)/contratos/[id]/page"));
const MedicoesPage = pagina(() => import("@/app/(app)/medicoes/page"));
const ReceberPage = pagina(() => import("@/app/(app)/receber/page"));
const RepassesPage = pagina(() => import("@/app/(app)/repasses/page"));
const PagarPage = pagina(() => import("@/app/(app)/pagar/page"));
const EspelhoPage = pagina(() => import("@/app/(app)/espelho/page"));
const EspelhoDetalhePage = pagina(() => import("@/app/(app)/espelho/[id]/page"));
const AprovacaoEspelhoPage = pagina(() => import("@/app/aprovacao/espelho/page"));
const ManutencaoPage = pagina(() => import("@/app/(app)/manutencao/page"));
const OrdensPage = pagina(() => import("@/app/(app)/manutencao/ordens/page"));
const OrdemDetalhePage = pagina(() => import("@/app/(app)/manutencao/ordens/[id]/page"));
const PlanosPage = pagina(() => import("@/app/(app)/manutencao/planos/page"));
const LeiturasPage = pagina(() => import("@/app/(app)/manutencao/leituras/page"));
const DocumentosPage = pagina(() => import("@/app/(app)/manutencao/documentos/page"));
const MultasPage = pagina(() => import("@/app/(app)/manutencao/multas/page"));
const LicenciamentoPage = pagina(() => import("@/app/(app)/manutencao/licenciamento/page"));
const PneusPage = pagina(() => import("@/app/(app)/manutencao/pneus/page"));
const RelatoriosPage = pagina(() => import("@/app/(app)/relatorios/page"));
const ConfiguracoesPage = pagina(() => import("@/app/(app)/configuracoes/page"));
const ImportacaoPage = pagina(() => import("@/app/(app)/configuracoes/importacao/page"));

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
  React.useEffect(preCarregarTelas, []);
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

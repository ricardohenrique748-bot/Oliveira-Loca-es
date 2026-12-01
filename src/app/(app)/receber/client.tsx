"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Ban, Barcode, FileDown, HandCoins, Loader2, Plus, Receipt, RefreshCw, Search, Trash2 } from "lucide-react";
import { DialogoDetalhe, type LinhaMedicao } from "../medicoes/client";
import { carregarFatura } from "../medicoes/carregar-fatura";
import { IconeEmail, IconeWhatsApp } from "@/components/app/icones";
import { Badge, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/basicos";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/overlays";
import { SelectSimples, type Opcao } from "@/components/ui/select";
import { BotaoCopiar, Cabecalho, Confirmar, Moeda, StatusBadge, rodarAcao } from "@/components/app/comuns";
import { KpiCard } from "@/components/app/kpi";
import { DataTable } from "@/components/app/data-table";
import { BarraFiltros, BuscaUrl, FiltroDataUrl, FiltroSelectUrl, useUrlParams } from "@/components/app/url";
import { InputMoeda, InputNumero } from "@/components/app/campos";
import { CampoAnexo, LinkAnexo } from "@/components/app/anexo";
import { formatBRL, formatData, formatPct, formatPeriodo, formatPlaca, hojeSP, linkEmail, linkWhatsApp, preencherTemplate } from "@/lib/format";
import { addMesesClamp, somar } from "@/lib/calculos";
import { APOS_VENCIMENTO, DIAS_APOS_VENCIMENTO, JUROS_TIPOS, type JurosTipo } from "@/lib/schemas/cadastros";
import {
  atualizarBoletos, baixarEmLote, baixarPdfBoleto, buscarFaturasAbertas, cancelarBoleto, emitirBoleto, emitirBoletosParcelados, type EncargosBoleto, estornarRecebimento, listarRecebimentos, registrarRecebimento, type Boleto,
} from "./actions";

export type LinhaReceber = {
  id: string; empresa_id: string; empresa_apelido: string; cliente_id: string; cliente_fantasia: string; obra_id: string | null; obra_nome: string | null;
  contrato_id?: string | null; contrato_numero?: string | null;
  placa: string | null; periodo_inicio: string; periodo_fim: string; numero_nf: string | null; data_emissao: string | null; data_vencimento: string | null;
  valor_final: number; valor_recebido: number; saldo: number; status: string; status_exibicao: string; dias_atraso: number | null; data_ultimo_recebimento: string | null;
  boleto?: Boleto | null;
  /** boletos em aberto (parcelas), por vencimento */
  boletos?: Boleto[];
  /** repasse ao locador (soma dos não cancelados) e quanto dele já foi pago; null = fatura sem repasse */
  repasse?: { valor: number; pago: number } | null;
};
/** o que fica no caixa: recebido menos o repasse ao locador */
const liquidoCaixa = (m: LinhaReceber) => m.valor_recebido - (m.repasse?.valor ?? 0);
export type ContatoCobranca = { cliente_id: string; obra_id: string | null; nome: string; email: string | null; whatsapp: string | null };
/** boleto: conta de cobrança configurada (Sicredi com código do beneficiário ou Itaú com carteira); pix: o boleto sai com QR Code PIX */
type Conta = Opcao & { empresa_id: string; boleto?: boolean; banco?: string; pix?: boolean; encargos?: EncargosBoleto };

const SEM_ENCARGOS: EncargosBoleto = { multa_pct: null, juros: null, juros_tipo: "pct_dia", apos_vencimento: null, dias_apos_vencimento: null };

const FAIXAS = [
  { chave: "a_vencer", rotulo: "A vencer", tom: undefined },
  { chave: "1-30", rotulo: "1–30 dias", tom: "alerta" as const },
  { chave: "31-60", rotulo: "31–60 dias", tom: "alerta" as const },
  { chave: "61-90", rotulo: "61–90 dias", tom: "critico" as const },
  { chave: "90+", rotulo: "+90 dias", tom: "critico" as const },
];

export function ReceberCliente({ linhas, total, pagina, tamanho, aging, clientes, contas, contatos, templates, podeEditar, soAvulsas = false, veRepasse = false, podeEditarFatura = false, baseDias = 30 }: {
  linhas: LinhaReceber[]; total: number; pagina: number; tamanho: number; aging: Record<string, number>; clientes: Opcao[];
  contas: Conta[]; contatos: ContatoCobranca[]; templates: { email: string; whatsapp: string }; podeEditar: boolean; soAvulsas?: boolean; veRepasse?: boolean;
  podeEditarFatura?: boolean; baseDias?: number;
}) {
  const router = useRouter();
  const [abrindoFatura, setAbrindoFatura] = React.useState<string | null>(null);
  const [fatura, setFatura] = React.useState<LinhaMedicao | null>(null);
  /** abre a janela da fatura (medição) — a mesma do Faturamento e de Repasses */
  const verFatura = React.useCallback(async (id: string) => {
    setAbrindoFatura(id);
    try {
      const f = await carregarFatura(id);
      if (f) setFatura(f); else toast.error("Fatura não encontrada");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível abrir a fatura"); }
    finally { setAbrindoFatura(null); }
  }, []);
  const url = useUrlParams();
  const [baixando, setBaixando] = React.useState<LinhaReceber | null>(null);
  const [lote, setLote] = React.useState<LinhaReceber[] | null>(null);
  const [lancando, setLancando] = React.useState(false);
  const [boletoDe, setBoletoDe] = React.useState<LinhaReceber | null>(null);
  const [atualizando, setAtualizando] = React.useState(false);
  const empresasBoleto = React.useMemo(() => new Set(contas.filter((c) => c.boleto).map((c) => c.empresa_id)), [contas]);
  const boletosAbertos = somar(linhas.map((m) => m.boletos?.length ?? (m.boleto?.status === "emitido" ? 1 : 0)));

  const atualizar = async () => {
    setAtualizando(true);
    const r = await atualizarBoletos();
    setAtualizando(false);
    if (!r.ok) return void toast.error(r.erro);
    const { consultados, pagos, erros } = r.dados;
    if (erros.length) toast.error(`${erros.length} boleto(s) não consultado(s): ${erros[0]}`);
    toast.success(pagos ? `${pagos} boleto(s) pago(s) — recebimento lançado` : `${consultados} boleto(s) consultado(s), nenhum pagamento novo`);
    if (pagos) router.refresh();
  };

  const contatosDe = React.useCallback((m: LinhaReceber) =>
    contatos.filter((c) => c.cliente_id === m.cliente_id && (!c.obra_id || c.obra_id === m.obra_id)), [contatos]);

  const mensagem = React.useCallback((m: LinhaReceber, tpl: string, contato: string) => {
    const abertos = m.boletos ?? (m.boleto?.status === "emitido" ? [m.boleto] : []);
    const b = abertos[0] ?? null;
    const texto = preencherTemplate(tpl, {
      contato, nf: m.numero_nf ?? "", placa: (m.placa ? formatPlaca(m.placa) : "Avulsa"), periodo: formatPeriodo(m.periodo_inicio, m.periodo_fim),
      valor: formatBRL(abertos.length === 1 ? abertos[0].valor : m.saldo), vencimento: formatData(b ? b.data_vencimento : m.data_vencimento),
      empresa: m.empresa_apelido === "TDTS" ? "TDTS & Oliveira Locações" : "Oliveira & Oliveira Locações",
    });
    if (!b) return texto;
    // parcelas: uma seção por boleto (valor + vencimento + linha + PIX); um boleto só: como antes
    if (abertos.length > 1) return `${texto}\n${abertos.map((x, i) => `\nBoleto ${i + 1}/${abertos.length} — ${formatBRL(x.valor)} · vence ${formatData(x.data_vencimento)}\nLinha digitável:\n${x.linha_digitavel}${x.pix_copia_cola ? `\nPIX copia e cola:\n${x.pix_copia_cola}` : ""}`).join("\n")}`;
    return `${texto}\n\nBoleto — linha digitável:\n${b.linha_digitavel}${b.pix_copia_cola ? `\n\nPIX copia e cola:\n${b.pix_copia_cola}` : ""}`;
  }, []);

  const colunas = React.useMemo<ColumnDef<LinhaReceber, unknown>[]>(() => [
    { id: "placa", header: "Placa / cliente", meta: { tituloMobile: true }, cell: ({ row: { original: m } }) => (
      <div className="max-w-[13rem]" title={`${m.cliente_fantasia}${m.obra_nome ? ` · ${m.obra_nome}` : ""}`}>
        <span className="font-mono font-semibold">{(m.placa ? formatPlaca(m.placa) : "Avulsa")}</span> <span className="text-xs text-muted-foreground">{m.empresa_apelido}</span>
        <p className="truncate text-xs text-muted-foreground">{m.cliente_fantasia}</p>
        {m.obra_nome && <p className="truncate text-xs text-muted-foreground">{m.obra_nome}</p>}
      </div>
    ) },
    { accessorKey: "numero_nf", header: "NF", cell: ({ getValue }) => <span className="num">{(getValue() as string) ?? "—"}</span> },
    { id: "periodo", header: "Período", cell: ({ row: { original: m } }) => (
      <span className="whitespace-nowrap text-xs leading-tight">{formatData(m.periodo_inicio)}<br /><span className="text-muted-foreground">a {formatData(m.periodo_fim)}</span></span>
    ) },
    { accessorKey: "data_vencimento", header: "Vencimento", meta: { ordem: "data_vencimento" }, cell: ({ row: { original: m } }) => (
      <div className="whitespace-nowrap leading-tight">
        {formatData(m.data_vencimento)}{m.status_exibicao === "vencido" && m.dias_atraso ? <Badge variant="critico" className="ml-1 px-1.5 py-0 text-[11px]">{m.dias_atraso} d</Badge> : null}
        <p className="text-[11px] text-muted-foreground">emissão {formatData(m.data_emissao)}</p>
        <button type="button" onClick={(e) => { e.stopPropagation(); void verFatura(m.id); }} disabled={abrindoFatura === m.id} title="Abrir a fatura"
          className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-primary-ink underline decoration-dotted underline-offset-2 hover:decoration-solid disabled:opacity-60">
          {abrindoFatura === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Receipt className="h-3 w-3" />} Ver fatura
        </button>
      </div>
    ) },
    { accessorKey: "valor_final", header: "Valor", meta: { direita: true, ordem: "valor_final" }, cell: ({ row: { original: m } }) => (
      <div className="whitespace-nowrap leading-tight">
        <Moeda valor={m.valor_final} />
        {m.valor_recebido > 0 && <p className="text-[11px] text-status-ok">recebido <Moeda valor={m.valor_recebido} /></p>}
      </div>
    ), footer: () => (
      <div className="leading-tight"><Moeda valor={somar(linhas.map((l) => l.valor_final))} />
        <p className="text-[11px] font-normal text-muted-foreground">recebido <Moeda valor={somar(linhas.map((l) => l.valor_recebido))} /></p></div>
    ) },
    { accessorKey: "saldo", header: "Saldo", meta: { direita: true, ordem: "saldo" }, cell: ({ getValue }) => <Moeda valor={getValue() as number} className="whitespace-nowrap font-semibold" />, footer: () => <Moeda valor={somar(linhas.map((l) => l.saldo))} /> },
    ...(veRepasse ? [
      { id: "repasse", header: "Repasse", meta: { direita: true }, cell: ({ row: { original: m } }) => !m.repasse ? <span className="text-muted-foreground">—</span> : (
        <div className="whitespace-nowrap leading-tight" title="Valor líquido do repasse ao locador">
          <Moeda valor={m.repasse.valor} className="text-status-critico" />
          <p className={`text-[11px] ${m.repasse.pago >= m.repasse.valor ? "text-status-ok" : "text-muted-foreground"}`}>
            {m.repasse.pago >= m.repasse.valor ? "pago" : m.repasse.pago > 0 ? <>pago <Moeda valor={m.repasse.pago} /></> : "a pagar"}</p>
        </div>
      ), footer: () => <Moeda valor={somar(linhas.map((l) => l.repasse?.valor ?? 0))} /> },
      { id: "liquido", header: "Líquido", meta: { direita: true }, cell: ({ row: { original: m } }) => m.valor_recebido > 0
        ? <span title="Recebido menos o repasse ao locador"><Moeda valor={liquidoCaixa(m)} className="whitespace-nowrap font-semibold" /></span>
        : <span className="text-muted-foreground" title="Nada recebido ainda">—</span>,
        footer: () => <Moeda valor={somar(linhas.filter((l) => l.valor_recebido > 0).map(liquidoCaixa))} /> },
    ] satisfies ColumnDef<LinhaReceber, unknown>[] : []),
    { accessorKey: "status_exibicao", header: "Status", cell: ({ getValue }) => <StatusBadge status={getValue() as string} className="whitespace-nowrap" /> },
    { id: "acoes", header: () => <span className="sr-only">Ações</span>, meta: { classe: "text-right" }, cell: ({ row: { original: m } }) => {
      const cs = contatosDe(m);
      const comEmail = cs.find((c) => c.email);
      const comZap = cs.find((c) => c.whatsapp);
      const mail = comEmail && linkEmail(cs.filter((c) => c.email).map((c) => c.email).join(","), `Fatura ${m.numero_nf ?? ""} — ${(m.placa ? formatPlaca(m.placa) : "Avulsa")}`, mensagem(m, templates.email, comEmail.nome));
      const zap = comZap && linkWhatsApp(comZap.whatsapp, mensagem(m, templates.whatsapp, comZap.nome));
      return (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          {mail ? <Button asChild variant="ghost" size="icon-sm" aria-label="Enviar cobrança por e-mail" title={`E-mail para ${comEmail!.nome}`}><a href={mail}><IconeEmail /></a></Button>
            : <Button variant="ghost" size="icon-sm" disabled aria-label="Sem e-mail de faturamento" title="Cliente sem contato de faturamento com e-mail"><IconeEmail className="grayscale" /></Button>}
          {zap ? <Button asChild variant="ghost" size="icon-sm" aria-label="Enviar cobrança por WhatsApp" title={`WhatsApp ${comZap!.nome}`}><a href={zap} target="_blank" rel="noopener"><IconeWhatsApp /></a></Button>
            : <Button variant="ghost" size="icon-sm" disabled aria-label="Sem WhatsApp" title="Cliente sem contato de faturamento com WhatsApp"><IconeWhatsApp className="grayscale" /></Button>}
          {m.boleto?.status === "emitido"
            ? <Button variant="ghost" size="icon-sm" aria-label="Ver boleto" onClick={() => setBoletoDe(m)}
                title={(m.boletos?.length ?? 1) > 1 ? `${m.boletos!.length} boletos em aberto · 1º venc. ${formatData(m.boletos![0].data_vencimento)}` : `Boleto ${m.boleto.nosso_numero} · venc. ${formatData(m.boleto.data_vencimento)}`}><Barcode className="text-primary-ink" /></Button>
            : podeEditar && m.saldo > 0 && <Button variant="ghost" size="icon-sm" aria-label="Gerar boleto" onClick={() => setBoletoDe(m)}
              title={empresasBoleto.has(m.empresa_id) ? "Gerar boleto" : "Gerar boleto — falta configurar a conta de cobrança (Sicredi ou Itaú)"}><Barcode className={empresasBoleto.has(m.empresa_id) ? undefined : "opacity-50"} /></Button>}
          {podeEditar && m.status !== "recebido" && <Button size="xs" onClick={() => setBaixando(m)}><HandCoins /> Baixar</Button>}
          {m.status === "recebido" && <Button size="xs" variant="outline" onClick={() => setBaixando(m)}>Ver</Button>}
        </div>
      );
    } },
  ], [linhas, contatosDe, mensagem, templates, podeEditar, empresasBoleto, veRepasse, verFatura, abrindoFatura]);

  const totalAberto = Object.values(aging).reduce((a, b) => a + b, 0);
  const faixaAtual = url.get("faixa");

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Contas a receber" descricao="Medições faturadas. Baixa total ou parcial; o status da medição e a liberação do repasse são atualizados automaticamente."
        acoes={podeEditar && <>
          {empresasBoleto.size > 0 && <Button variant="outline" disabled={atualizando} onClick={atualizar} title="Consulta no banco (Sicredi / Itaú) os boletos em aberto e lança os pagos">
            {atualizando ? <Loader2 className="animate-spin" /> : <RefreshCw />} Atualizar boletos{boletosAbertos ? ` (${boletosAbertos})` : ""}
          </Button>}
          <Button onClick={() => setLancando(true)}><Plus /> Lançar recebimento</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard titulo="Total em aberto" valor={<Moeda valor={totalAberto} />} destaque={!faixaAtual} href="/receber" />
        {FAIXAS.map((f) => (
          <button key={f.chave} type="button" className="text-left" onClick={() => url.set({ faixa: faixaAtual === f.chave ? null : f.chave, status: null })}>
            <KpiCard titulo={f.rotulo} valor={<Moeda valor={aging[f.chave] ?? 0} />} tom={(aging[f.chave] ?? 0) > 0 ? f.tom : undefined} destaque={faixaAtual === f.chave} />
          </button>
        ))}
      </div>

      <BarraFiltros>
        <FiltroSelectUrl param="status" rotulo="Situação" vazio="Em aberto" opcoes={[
          { value: "a_vencer", label: "A vencer" }, { value: "vencido", label: "Vencidas" }, { value: "recebido_parcial", label: "Recebidas parcial" },
          { value: "recebido", label: "Recebidas" }, { value: "todos", label: "Todas" },
        ]} />
        <FiltroSelectUrl param="cliente" rotulo="Cliente" opcoes={clientes} />
        {!soAvulsas && <FiltroSelectUrl param="contrato" rotulo="Contrato" opcoes={[
          { value: "com", label: "Com contrato" }, { value: "sem", label: "Sem contrato (avulsa)" },
        ]} />}
        <FiltroDataUrl param="mes_fat" rotulo="Mês faturado" tipo="month" />
        {/* período de faturamento (data de emissão da NF): de uma data até outra */}
        <FiltroDataUrl param="fat_de" rotulo="Faturado de" />
        <FiltroDataUrl param="fat_ate" rotulo="Faturado até" />
        <div className="flex flex-col gap-1">
          <Label className="text-xs text-muted-foreground">Nº da fatura</Label>
          <BuscaUrl param="nf" placeholder="NF ou TD-013/26…" className="sm:w-44" />
        </div>
        <FiltroDataUrl param="venc_de" rotulo="Vencimento de" />
        <FiltroDataUrl param="venc_ate" rotulo="Vencimento até" />
        <BuscaUrl placeholder="Placa ou NF…" />
      </BarraFiltros>

      <DataTable colunas={colunas} dados={linhas} getId={(m) => m.id} total={total} pagina={pagina} tamanho={tamanho} rodape compacta
        selecionavel={podeEditar} aoClicarLinha={(m) => setBaixando(m)}
        classeLinha={(m) => (m.status_exibicao === "vencido" ? "border-l-2 border-l-status-critico" : undefined)}
        acoesLote={(sel) => <Button size="xs" onClick={() => setLote(sel)}><HandCoins /> Baixa total em lote</Button>}
        exportar={{ nome: "contas_a_receber", titulo: "Contas a receber", colunas: [
          { titulo: "Empresa", valor: (m) => m.empresa_apelido }, { titulo: "Cliente", valor: (m) => m.cliente_fantasia, largura: 20 },
          { titulo: "Obra", valor: (m) => m.obra_nome, largura: 20 }, { titulo: "Placa", valor: (m) => m.placa }, { titulo: "NF", valor: (m) => m.numero_nf },
          { titulo: "Emissão", valor: (m) => m.data_emissao, tipo: "data" }, { titulo: "Vencimento", valor: (m) => m.data_vencimento, tipo: "data" },
          { titulo: "Dias atraso", valor: (m) => (m.status_exibicao === "vencido" ? m.dias_atraso : null), tipo: "numero" },
          { titulo: "Valor", valor: (m) => m.valor_final, tipo: "moeda" }, { titulo: "Recebido", valor: (m) => m.valor_recebido, tipo: "moeda" },
          { titulo: "Saldo", valor: (m) => m.saldo, tipo: "moeda" },
          ...(veRepasse ? [
            { titulo: "Repasse locador", valor: (m: LinhaReceber) => m.repasse?.valor ?? null, tipo: "moeda" as const },
            { titulo: "Repasse pago", valor: (m: LinhaReceber) => m.repasse?.pago ?? null, tipo: "moeda" as const },
            { titulo: "Líquido (recebido − repasse)", valor: (m: LinhaReceber) => (m.valor_recebido > 0 ? liquidoCaixa(m) : null), tipo: "moeda" as const },
          ] : []),
          { titulo: "Status", valor: (m) => m.status_exibicao },
        ] }} />

      <DialogoBaixa medicao={baixando} contas={contas} podeEditar={podeEditar} onOpenChange={(v) => !v && setBaixando(null)} onFeito={() => router.refresh()} />
      <DialogoLancar aberto={lancando} onOpenChange={setLancando} onEscolher={(m) => { setLancando(false); setBaixando(m); }} />
      <DialogoLote lote={lote} contas={contas} onOpenChange={(v) => !v && setLote(null)} onFeito={() => router.refresh()} />
      <DialogoDetalhe medicao={fatura} baseDias={baseDias} podeEditar={podeEditarFatura} onOpenChange={(v) => !v && setFatura(null)}
        onSalvo={() => { setFatura(null); router.refresh(); }} />
      <DialogoBoleto medicao={boletoDe} contas={contas.filter((c) => c.boleto)} podeEditar={podeEditar} onOpenChange={(v) => !v && setBoletoDe(null)} onFeito={() => router.refresh()} />
      <p className="text-xs text-muted-foreground">Cobrança usa os contatos marcados “recebe fatura” do cliente/obra e os templates em <Link href="/configuracoes" className="underline">Configurações</Link>.</p>
    </div>
  );
}

/** Passo 1 do lançamento: escolher a fatura em aberto; o passo 2 é o diálogo de baixa. */
function DialogoLancar({ aberto, onOpenChange, onEscolher }: { aberto: boolean; onOpenChange: (v: boolean) => void; onEscolher: (m: LinhaReceber) => void }) {
  const [busca, setBusca] = React.useState("");
  const [faturas, setFaturas] = React.useState<LinhaReceber[] | null>(null);

  React.useEffect(() => {
    if (!aberto) return;
    let ativo = true;
    setFaturas(null);
    const t = setTimeout(async () => {
      const r = await buscarFaturasAbertas(busca);
      if (!ativo) return;
      if (r.ok) setFaturas(r.dados);
      else { toast.error(r.erro); setFaturas([]); }
    }, busca ? 300 : 0);
    return () => { ativo = false; clearTimeout(t); };
  }, [aberto, busca]);

  React.useEffect(() => { if (!aberto) setBusca(""); }, [aberto]);

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent tamanho="lg">
        <DialogHeader>
          <DialogTitle>Lançar recebimento</DialogTitle>
          <DialogDescription>Escolha a fatura em aberto que foi paga. Em seguida você informa data, valor e conta.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por placa, NF ou cliente…" aria-label="Buscar fatura" className="pl-9" />
        </div>
        <div className="max-h-[50vh] min-h-40 overflow-y-auto">
          {faturas === null ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Buscando faturas…</p>
          ) : faturas.length === 0 ? (
            <div className="space-y-1 py-10 text-center text-sm text-muted-foreground">
              <p>{busca ? "Nenhuma fatura em aberto encontrada." : "Não há faturas em aberto."}</p>
              {/* só medição faturada vira fatura em aberto */}
              <p className="text-xs">A medição aparece aqui depois de faturada: em <Link className="underline" href="/medicoes">Faturamento</Link>, preencha o valor, a NF e a emissão, selecione a linha e clique em <strong>Marcar como faturado</strong>.</p>
            </div>
          ) : (
            <ul className="space-y-1">
              {faturas.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => onEscolher(m)}
                    className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm"><span className="font-mono font-semibold">{(m.placa ? formatPlaca(m.placa) : "Avulsa")}</span> · NF {m.numero_nf ?? "—"} <span className="text-xs text-muted-foreground">{m.empresa_apelido}</span></p>
                      <p className="truncate text-xs text-muted-foreground">{m.cliente_fantasia}{m.obra_nome ? ` · ${m.obra_nome}` : ""} · venc. {formatData(m.data_vencimento)}</p>
                    </div>
                    {m.status_exibicao === "vencido" && <Badge variant="critico">{m.dias_atraso} d</Badge>}
                    <div className="text-right">
                      <Moeda valor={m.saldo} className="text-sm font-semibold" />
                      {m.valor_recebido > 0 && <p className="text-[11px] text-muted-foreground">de {formatBRL(m.valor_final)}</p>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Recebimento = { id: string; data: string; valor: number; comprovante_url: string | null; observacoes: string | null; conta: string | null };

function DialogoBaixa({ medicao: m, contas, podeEditar, onOpenChange, onFeito }: {
  medicao: LinhaReceber | null; contas: Conta[]; podeEditar: boolean; onOpenChange: (v: boolean) => void; onFeito: () => void;
}) {
  const [data, setData] = React.useState(hojeSP());
  const [valor, setValor] = React.useState<number | null>(null);
  const [conta, setConta] = React.useState<string | null>(null);
  const [comprovante, setComprovante] = React.useState<string | null>(null);
  const [obs, setObs] = React.useState<string>("");
  const [historico, setHistorico] = React.useState<Recebimento[]>([]);
  const [salvando, setSalvando] = React.useState(false);
  const [estornar, setEstornar] = React.useState<Recebimento | null>(null);
  const contasEmpresa = contas.filter((c) => !m || c.empresa_id === m.empresa_id);

  React.useEffect(() => {
    if (!m) return;
    setData(hojeSP()); setValor(m.saldo); setConta(contasEmpresa[0]?.value ?? null); setComprovante(null); setObs("");
    listarRecebimentos(m.id).then((r) => r.ok && setHistorico(r.dados));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id]);

  const salvar = async () => {
    if (!m || !valor) return;
    setSalvando(true);
    const r = await rodarAcao(registrarRecebimento({ medicao_id: m.id, data, valor, conta_bancaria_id: conta, comprovante_url: comprovante, observacoes: obs || null }));
    setSalvando(false);
    if (r.ok) { onOpenChange(false); onFeito(); }
  };

  return (
    <Dialog open={!!m} onOpenChange={onOpenChange}>
      <DialogContent tamanho="md">
        <DialogHeader>
          <DialogTitle>{m ? `Fatura ${m.numero_nf ? `NF ${m.numero_nf}` : "sem NF"}` : "Fatura"}</DialogTitle>
          <DialogDescription>{m && <>{(m.placa ? formatPlaca(m.placa) : "Avulsa")} · {m.cliente_fantasia} · {m.empresa_apelido}</>}</DialogDescription>
        </DialogHeader>
        {m && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">Cliente</dt><dd className="truncate" title={m.cliente_fantasia}>{m.cliente_fantasia}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Obra</dt><dd className="truncate" title={m.obra_nome ?? undefined}>{m.obra_nome ?? "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Contrato</dt><dd>{m.contrato_id
                ? <Link href={`/contratos/${m.contrato_id}`} className="underline">{m.contrato_numero ?? "Abrir"}</Link>
                : <span className="text-muted-foreground">Avulsa</span>}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Período</dt><dd className="whitespace-nowrap">{formatPeriodo(m.periodo_inicio, m.periodo_fim)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Emissão</dt><dd>{formatData(m.data_emissao)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Vencimento</dt><dd className="whitespace-nowrap">{formatData(m.data_vencimento)}
                {m.status_exibicao === "vencido" && m.dias_atraso ? <Badge variant="critico" className="ml-1 px-1.5 py-0 text-[11px]">{m.dias_atraso} d</Badge> : null}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Status</dt><dd><StatusBadge status={m.status_exibicao} /></dd></div>
              {m.data_ultimo_recebimento && <div><dt className="text-xs text-muted-foreground">Último recebimento</dt><dd>{formatData(m.data_ultimo_recebimento)}</dd></div>}
            </dl>
            <div className="grid grid-cols-3 gap-2 rounded-md bg-muted p-3 text-sm">
              <div><p className="text-xs text-muted-foreground">Valor</p><Moeda valor={m.valor_final} /></div>
              <div><p className="text-xs text-muted-foreground">Recebido</p><Moeda valor={m.valor_recebido} /></div>
              <div><p className="text-xs text-muted-foreground">Saldo</p><Moeda valor={m.saldo} className="font-bold" /></div>
            </div>
            {historico.length > 0 && (
              <Table>
                <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Conta</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Comprovante</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {historico.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{formatData(r.data)}</TableCell><TableCell>{r.conta ?? "—"}</TableCell>
                      <TableCell className="text-right"><Moeda valor={r.valor} /></TableCell>
                      <TableCell><LinkAnexo referencia={r.comprovante_url} rotulo="Abrir" /></TableCell>
                      <TableCell>{podeEditar && <Button variant="ghost" size="icon-sm" aria-label="Estornar" onClick={() => setEstornar(r)}><Trash2 /></Button>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {podeEditar && m.saldo > 0 && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label htmlFor="rec-data">Data</Label><Input id="rec-data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="rec-valor">Valor recebido</Label><InputMoeda id="rec-valor" value={valor} onChange={setValor} />
                  {valor !== null && valor < m.saldo && <p className="text-xs text-status-alerta">Baixa parcial — saldo restante {formatBRL(m.saldo - valor)}</p>}</div>
                <div className="col-span-2 space-y-1.5"><Label>Conta bancária</Label><SelectSimples value={conta} onChange={setConta} opcoes={contasEmpresa} vazio="—" /></div>
                <div className="col-span-2 space-y-1.5"><Label>Comprovante</Label><CampoAnexo bucket="comprovantes" pasta="recebimentos" valor={comprovante} onChange={setComprovante} /></div>
                <div className="col-span-2 space-y-1.5"><Label htmlFor="rec-obs">Observações</Label><Textarea id="rec-obs" value={obs} onChange={(e) => setObs(e.target.value)} /></div>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          {podeEditar && m && m.saldo > 0 && <Button disabled={salvando || !valor} onClick={salvar}><HandCoins /> Registrar recebimento</Button>}
        </DialogFooter>
        <Confirmar aberto={!!estornar} onOpenChange={(v) => !v && setEstornar(null)} titulo="Estornar recebimento?" destrutivo rotulo="Estornar"
          descricao={estornar && `${formatData(estornar.data)} · ${formatBRL(estornar.valor)}. O status da medição será recalculado.`}
          onConfirmar={async () => {
            if (!estornar) return;
            const r = await rodarAcao(estornarRecebimento(estornar.id));
            if (r.ok) { onOpenChange(false); onFeito(); }
          }} />
      </DialogContent>
    </Dialog>
  );
}

/** juros de um dia de atraso em R$ (% ao mês: o Sicredi rateia por 30 dias) */
function jurosPorDia(valor: number, juros: number, tipo: JurosTipo) {
  return tipo === "valor_dia" ? juros : tipo === "pct_dia" ? valor * juros / 100 : valor * juros / 100 / 30;
}
function descreverJuros(juros: number, tipo: JurosTipo) {
  return tipo === "valor_dia" ? `${formatBRL(juros)} por dia` : `${formatPct(juros, 2)} ${tipo === "pct_dia" ? "ao dia" : "ao mês"}`;
}

/** 47 dígitos → "74891.12115 00397.367899 03123.451001 1 87340000000050" (formato impresso no boleto). */
function formatLinhaDigitavel(l: string) {
  const d = l.replace(/\D/g, "");
  if (d.length !== 47) return l;
  return `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} ${d.slice(21, 26)}.${d.slice(26, 32)} ${d[32]} ${d.slice(33)}`;
}

/** Divide o valor em n parcelas iguais (os centavos que sobram vão na última), uma por mês a partir do 1º vencimento. */
function dividirParcelas(valor: number, n: number, primeiro: string): { valor: number; vencimento: string }[] {
  const total = Math.round(valor * 100);
  const base = Math.floor(total / n);
  const dia = primeiro ? Number(primeiro.slice(8, 10)) : undefined;
  return Array.from({ length: n }, (_, i) => ({
    valor: (i === n - 1 ? total - base * (n - 1) : base) / 100,
    vencimento: primeiro ? (i === 0 ? primeiro : addMesesClamp(primeiro, i, dia)) : "",
  }));
}

/** Boleto em aberto: valor, vencimento, linha digitável, PIX e as ações dele. */
function CartaoBoleto({ b, podeEditar, ocupado, onPdf, onConsultar, onCancelar }: {
  b: Boleto; podeEditar: boolean; ocupado: string | null; onPdf: () => void; onConsultar: () => void; onCancelar: () => void;
}) {
  const itens = [
    b.multa_pct && `Multa ${formatPct(b.multa_pct)}`,
    b.juros && `Juros ${descreverJuros(b.juros, b.juros_tipo ?? "pct_mes")}`,
    b.protesto_dias && `Protesto ${b.protesto_dias} dias após o vencimento`,
    b.negativacao_dias && `Serasa ${b.negativacao_dias} dias após o vencimento`,
  ].filter(Boolean);
  return (
    <div className="space-y-3 rounded-md border p-3">
      {b.ambiente === "sandbox" && <Badge variant="alerta">Ambiente de testes — este boleto não vale para pagamento</Badge>}
      <div className="rounded-md bg-muted p-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Moeda valor={b.valor} className="text-2xl font-bold" />
          <span className="flex items-center gap-1">
            {b.parcelas && b.parcelas > 1 && <Badge variant="neutro">Parcela {b.parcela}/{b.parcelas}</Badge>}
            <Badge variant="info">Aguardando pagamento</Badge>
          </span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-foreground/10 pt-3">
          <div><p className="text-xs text-muted-foreground">Vencimento</p><span className="font-medium">{formatData(b.data_vencimento)}</span></div>
          <div><p className="text-xs text-muted-foreground">Nosso número</p><span className="num font-medium">{b.nosso_numero}</span></div>
        </div>
        {itens.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{itens.join(" · ")}</p>}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2"><Label>Linha digitável</Label><BotaoCopiar texto={b.linha_digitavel} /></div>
        <code className="num block rounded-md border px-3 py-2.5 text-sm tracking-wide">{formatLinhaDigitavel(b.linha_digitavel)}</code>
      </div>
      {b.pix_copia_cola && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2"><Label>PIX copia e cola</Label><BotaoCopiar texto={b.pix_copia_cola} /></div>
          <code className="line-clamp-2 break-all rounded-md border px-3 py-2.5 text-xs text-muted-foreground" title={b.pix_copia_cola}>{b.pix_copia_cola}</code>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {podeEditar && <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto" onClick={onCancelar} disabled={!!ocupado}><Ban /> Cancelar boleto</Button>}
        {podeEditar && <Button size="sm" variant="outline" onClick={onConsultar} disabled={!!ocupado}>{ocupado === `atualizar:${b.id}` ? <Loader2 className="animate-spin" /> : <RefreshCw />} Consultar pagamento</Button>}
        <Button size="sm" onClick={onPdf} disabled={!!ocupado}>{ocupado === `pdf:${b.id}` ? <Loader2 className="animate-spin" /> : <FileDown />} Baixar PDF</Button>
      </div>
    </div>
  );
}

/** Boletos em aberto da fatura (um ou vários — parcelas) e, enquanto faltar cobrar parte do saldo, o formulário de emissão. */
function DialogoBoleto({ medicao: m, contas, podeEditar, onOpenChange, onFeito }: {
  medicao: LinhaReceber | null; contas: Conta[]; podeEditar: boolean; onOpenChange: (v: boolean) => void; onFeito: () => void;
}) {
  const [conta, setConta] = React.useState<string | null>(null);
  const [vencimento, setVencimento] = React.useState("");
  const [encargos, setEncargos] = React.useState<EncargosBoleto>(SEM_ENCARGOS);
  const [qtd, setQtd] = React.useState(1);
  const [parcelas, setParcelas] = React.useState<{ valor: number; vencimento: string }[]>([]);
  const [ocupado, setOcupado] = React.useState<string | null>(null);
  const [cancelar, setCancelar] = React.useState<Boleto | null>(null);
  const [gerarMais, setGerarMais] = React.useState(false);
  const contasEmpresa = contas.filter((c) => m && c.empresa_id === m.empresa_id);
  const abertos = m ? (m.boletos ?? (m.boleto?.status === "emitido" ? [m.boleto] : [])) : [];
  // o que falta cobrar: saldo da fatura menos os boletos já em aberto
  const restante = m ? Math.max(0, Math.round((m.saldo - somar(abertos.map((b) => b.valor))) * 100) / 100) : 0;
  const formulario = !!m && restante > 0 && (abertos.length === 0 || gerarMais);
  const contaSel = contasEmpresa.find((c) => c.value === conta);
  /** banco do boleto em aberto ou da conta escolhida para emitir */
  const banco = contas.find((c) => c.value === abertos[0]?.conta_bancaria_id)?.banco ?? contaSel?.banco ?? contasEmpresa[0]?.banco ?? "";

  React.useEffect(() => {
    if (!m) return;
    escolherConta(contasEmpresa[0]?.value ?? null);
    setVencimento(m.data_vencimento && m.data_vencimento >= hojeSP() ? m.data_vencimento : "");
    setQtd(1);
    setGerarMais(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id]);
  // mudar a quantidade, o 1º vencimento ou o valor a cobrar refaz a divisão
  React.useEffect(() => { setParcelas(dividirParcelas(restante, qtd, vencimento)); }, [restante, qtd, vencimento]);

  /** trocar a conta traz a multa/juros/protesto padrão dela */
  const escolherConta = (id: string | null) => {
    setConta(id);
    const c = contas.find((x) => x.value === id);
    const e = c?.encargos ?? SEM_ENCARGOS;
    // Itaú: só protesto automático
    setEncargos(c?.banco === "Itaú" && e.apos_vencimento === "negativacao" ? { ...e, apos_vencimento: null, dias_apos_vencimento: null } : e);
  };
  const enc = (v: Partial<EncargosBoleto>) => setEncargos((e) => ({ ...e, ...v }));
  const limitesDias = encargos.apos_vencimento ? DIAS_APOS_VENCIMENTO[encargos.apos_vencimento] : null;
  const diasInvalidos = !!limitesDias && (encargos.dias_apos_vencimento == null || encargos.dias_apos_vencimento < limitesDias[0] || encargos.dias_apos_vencimento > limitesDias[1]);
  const editarParcela = (i: number, v: Partial<{ valor: number; vencimento: string }>) => setParcelas((ps) => ps.map((p, j) => (j === i ? { ...p, ...v } : p)));
  const soma = Math.round(somar(parcelas.map((p) => p.valor)) * 100) / 100;
  const diferenca = Math.round((restante - soma) * 100) / 100;
  const parcelasInvalidas = parcelas.some((p) => !(p.valor > 0) || !p.vencimento || p.vencimento < hojeSP()) || diferenca !== 0;
  const menorParcela = parcelas.length ? Math.min(...parcelas.map((p) => p.valor || 0)) : restante;

  const emitir = async () => {
    if (!m) return;
    setOcupado("emitir");
    // boleto único do saldo inteiro: ação de sempre (funciona mesmo antes de publicar a função nova); parcelas ou restante: ação nova
    const r = qtd === 1 && abertos.length === 0
      ? await rodarAcao(emitirBoleto(m.id, conta, parcelas[0]?.vencimento ?? vencimento, encargos))
      : await rodarAcao(emitirBoletosParcelados(m.id, conta, parcelas, encargos));
    setOcupado(null);
    if (r.ok) { onOpenChange(false); onFeito(); }
  };

  const pdf = async (b: Boleto) => {
    setOcupado(`pdf:${b.id}`);
    const r = await baixarPdfBoleto(b);
    setOcupado(null);
    if (!r.ok) toast.error(r.erro);
  };

  const consultar = async (b: Boleto) => {
    setOcupado(`atualizar:${b.id}`);
    const r = await atualizarBoletos([b.id]);
    setOcupado(null);
    if (!r.ok) return void toast.error(r.erro);
    if (r.dados.erros.length) return void toast.error(r.dados.erros[0]);
    if (r.dados.pagos) { toast.success("Boleto pago — recebimento lançado"); onOpenChange(false); onFeito(); }
    else if (r.dados.baixados) { toast.info("Boleto foi baixado no banco"); onOpenChange(false); onFeito(); }
    else toast.info("Boleto ainda em aberto no banco");
  };

  return (
    <Dialog open={!!m} onOpenChange={onOpenChange}>
      <DialogContent tamanho="md">
        <DialogHeader>
          <DialogTitle>{abertos.length > 1 ? `Boletos ${banco} (${abertos.length})` : abertos.length ? `Boleto ${banco}` : `Gerar boleto ${banco}`}</DialogTitle>
          <DialogDescription>{m && <>{(m.placa ? formatPlaca(m.placa) : "Avulsa")} · {m.cliente_fantasia} · NF {m.numero_nf ?? "—"}</>}</DialogDescription>
        </DialogHeader>
        {m && abertos.length > 0 && !gerarMais && (
          <div className="space-y-3">
            {abertos.map((b) => (
              <CartaoBoleto key={b.id} b={b} podeEditar={podeEditar} ocupado={ocupado} onPdf={() => void pdf(b)} onConsultar={() => void consultar(b)} onCancelar={() => setCancelar(b)} />
            ))}
            {restante > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm">
                <span>Falta gerar boleto de <strong>{formatBRL(restante)}</strong> do saldo desta fatura.</span>
                {podeEditar && contasEmpresa.length > 0 && <Button size="sm" variant="outline" onClick={() => setGerarMais(true)}><Plus /> Gerar boleto do restante</Button>}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Os botões de e-mail e WhatsApp da fatura já incluem a linha digitável e o PIX{abertos.length > 1 ? " de todos os boletos" : ""}.</p>
          </div>
        )}
        {m && formulario && (
          contasEmpresa.length === 0 ? (
            <div className="space-y-2 text-sm">
              <p>Para gerar boleto, uma conta Sicredi ou Itaú da <strong>{m.empresa_apelido}</strong> precisa estar configurada para cobrança.</p>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>Em <Link href="/cadastros/contas-bancarias" className="text-foreground underline">Cadastros → Contas bancárias</Link>, edite a conta Sicredi ou Itaú desta empresa.</li>
                <li><strong>Sicredi:</strong> preencha a <strong>agência (cooperativa)</strong>, o <strong>posto</strong> e o <strong>código do beneficiário</strong>, que vêm do contrato de cobrança.</li>
                <li><strong>Itaú:</strong> preencha a <strong>agência</strong>, a <strong>conta com dígito</strong> e a <strong>carteira</strong> (ex.: 109); a chave PIX é opcional (boleto com QR Code).</li>
                <li>Volte aqui e clique de novo no ícone do boleto.</li>
              </ol>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-md bg-muted p-3 text-sm">
                <p className="text-xs text-muted-foreground">{abertos.length ? "Valor a cobrar (restante do saldo)" : "Valor a cobrar (saldo em aberto)"}</p>
                <Moeda valor={restante} className="text-lg font-bold" />
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem] gap-3">
                <div className="space-y-1.5"><Label htmlFor="bol-venc">{qtd > 1 ? "1º vencimento" : "Vencimento"}</Label><Input id="bol-venc" type="date" min={hojeSP()} value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
                  {m.data_vencimento && m.data_vencimento < hojeSP() && <p className="text-xs text-status-alerta">Fatura venceu em {formatData(m.data_vencimento)} — informe nova data</p>}</div>
                <div className="space-y-1.5"><Label>Conta de cobrança</Label><SelectSimples value={conta} onChange={escolherConta} opcoes={contasEmpresa} /></div>
                <div className="space-y-1.5"><Label htmlFor="bol-qtd">Parcelas</Label>
                  <SelectSimples id="bol-qtd" value={String(qtd)} onChange={(v) => setQtd(Number(v ?? 1))}
                    opcoes={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "1 (à vista)" : `${i + 1}×` }))} /></div>
              </div>
              {qtd > 1 && (
                <div className="space-y-2 rounded-md border p-3">
                  <p className="text-xs font-medium text-muted-foreground">Uma parcela por mês — dá para mudar o valor e a data de cada uma</p>
                  {parcelas.map((p, i) => (
                    <div key={i} className="grid grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
                      <span className="text-sm font-medium">{i + 1}/{qtd}</span>
                      <InputMoeda aria-label={`Valor da parcela ${i + 1}`} value={p.valor} onChange={(v) => editarParcela(i, { valor: v ?? 0 })} />
                      <Input aria-label={`Vencimento da parcela ${i + 1}`} type="date" min={hojeSP()} value={p.vencimento} onChange={(e) => editarParcela(i, { vencimento: e.target.value })} />
                    </div>
                  ))}
                  <p className={diferenca !== 0 ? "text-xs font-medium text-status-critico" : "text-xs text-muted-foreground"}>
                    Soma {formatBRL(soma)} de {formatBRL(restante)}
                    {diferenca > 0 && ` — faltam ${formatBRL(diferenca)}`}{diferenca < 0 && ` — passou ${formatBRL(-diferenca)}`}
                  </p>
                </div>
              )}
              <fieldset className="space-y-3 rounded-md border p-3">
                <legend className="px-1 text-xs font-medium text-muted-foreground">Após o vencimento{qtd > 1 ? " (vale para cada parcela)" : ""}</legend>
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
                  <div className="space-y-1.5"><Label htmlFor="bol-multa">Multa (%)</Label>
                    <InputNumero id="bol-multa" casas={2} placeholder="Sem multa" value={encargos.multa_pct} onChange={(v) => enc({ multa_pct: v })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="bol-juros">Juros por dia de atraso</Label>
                    <div className="flex gap-2">
                      <InputNumero id="bol-juros" casas={2} placeholder="Sem juros" value={encargos.juros} onChange={(v) => enc({ juros: v })} className="min-w-0 flex-1" />
                      <SelectSimples aria-label="Unidade dos juros" value={encargos.juros_tipo} opcoes={[...JUROS_TIPOS]} className="w-32 shrink-0"
                        onChange={(v) => enc({ juros_tipo: (v ?? "pct_dia") as JurosTipo })} />
                    </div></div>
                </div>
                {(encargos.multa_pct || encargos.juros) ? <p className="text-xs text-muted-foreground">
                  Se atrasar{qtd > 1 ? ` (parcela de ${formatBRL(menorParcela)})` : ""}: {[
                    encargos.multa_pct && `multa de ${formatBRL(menorParcela * encargos.multa_pct / 100)} (uma vez)`,
                    encargos.juros && `+ ${formatBRL(jurosPorDia(menorParcela, encargos.juros, encargos.juros_tipo))} por dia`,
                  ].filter(Boolean).join(" ")}</p> : null}
                <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
                  <div className="space-y-1.5"><Label>Se não pagar</Label>
                    <SelectSimples aria-label="Se não pagar" value={encargos.apos_vencimento} vazio="Não protestar nem negativar" opcoes={contaSel?.banco === "Itaú" ? APOS_VENCIMENTO.filter((o) => o.value === "protesto") : [...APOS_VENCIMENTO]}
                      onChange={(v) => enc({ apos_vencimento: v as EncargosBoleto["apos_vencimento"], dias_apos_vencimento: v ? encargos.dias_apos_vencimento ?? DIAS_APOS_VENCIMENTO[v as "protesto" | "negativacao"][0] : null })} /></div>
                  {limitesDias && <div className="space-y-1.5"><Label htmlFor="bol-dias">Após (dias)</Label>
                    <InputNumero id="bol-dias" value={encargos.dias_apos_vencimento} onChange={(v) => enc({ dias_apos_vencimento: v })} aria-invalid={diasInvalidos} /></div>}
                </div>
                {limitesDias && <p className={diasInvalidos ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                  {encargos.apos_vencimento === "protesto" ? "Protesto" : "Negativação no Serasa"}: de {limitesDias[0]} a {limitesDias[1]} dias após o vencimento.
                  {encargos.apos_vencimento === "negativacao" && " Precisa do Serasa ativo no seu contrato de cobrança."}</p>}
              </fieldset>
              <p className="text-xs text-muted-foreground">{qtd > 1 ? `São gerados ${qtd} boletos separados${contaSel?.pix ? ", com QR Code PIX" : ""} e registrados` : `O boleto sai${contaSel?.pix ? " com QR Code PIX" : ""} e é registrado`} no {banco} em nome do cliente (CNPJ e endereço do cadastro).</p>
            </div>
          )
        )}
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={() => (gerarMais ? setGerarMais(false) : onOpenChange(false))}>{gerarMais ? "Voltar" : "Fechar"}</Button>
          {m && formulario && podeEditar && contasEmpresa.length > 0 && (
            <Button onClick={emitir} disabled={!!ocupado || !conta || !vencimento || diasInvalidos || parcelasInvalidas}>
              {ocupado === "emitir" ? <Loader2 className="animate-spin" /> : <Barcode />} {qtd > 1 ? `Gerar ${qtd} boletos` : "Gerar boleto"}
            </Button>
          )}
        </DialogFooter>
        <Confirmar aberto={!!cancelar} onOpenChange={(v) => !v && setCancelar(null)} titulo={`Cancelar boleto no ${banco}?`} destrutivo rotulo="Cancelar boleto"
          descricao={`O boleto${cancelar?.parcelas && cancelar.parcelas > 1 ? ` (parcela ${cancelar.parcela}/${cancelar.parcelas})` : ""} é baixado no banco e não poderá mais ser pago. A fatura continua em aberto e você pode gerar outro no lugar.`}
          onConfirmar={async () => {
            if (!cancelar) return;
            const r = await rodarAcao(cancelarBoleto(cancelar.id));
            if (r.ok) { setCancelar(null); onOpenChange(false); onFeito(); }
          }} />
      </DialogContent>
    </Dialog>
  );
}

function DialogoLote({ lote, contas, onOpenChange, onFeito }: { lote: LinhaReceber[] | null; contas: Conta[]; onOpenChange: (v: boolean) => void; onFeito: () => void }) {
  const [data, setData] = React.useState(hojeSP());
  const [conta, setConta] = React.useState<string | null>(null);
  const abertas = (lote ?? []).filter((m) => m.saldo > 0 && m.status !== "recebido");
  const empresas = new Set(abertas.map((m) => m.empresa_id));
  const opcoes = contas.filter((c) => empresas.size === 1 && empresas.has(c.empresa_id));
  return (
    <Confirmar aberto={!!lote} onOpenChange={onOpenChange} titulo={`Baixa total de ${abertas.length} fatura(s)`} rotulo="Baixar"
      descricao={<>Total: <strong>{formatBRL(somar(abertas.map((m) => m.saldo)))}</strong>. Cada fatura recebe o saldo em aberto na data informada.</>}
      onConfirmar={async () => {
        const r = await baixarEmLote(abertas.map((m) => m.id), data, conta);
        if (!r.ok) { toast.error(r.erro); throw new Error(r.erro); }
        toast.success(`${r.dados.baixadas} fatura(s) baixada(s)`);
        onFeito();
      }}>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label htmlFor="lote-data">Data</Label><Input id="lote-data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
        <div className="space-y-1.5"><Label>Conta</Label><SelectSimples value={conta} onChange={setConta} opcoes={opcoes} vazio={empresas.size > 1 ? "Várias empresas" : "—"} /></div>
      </div>
    </Confirmar>
  );
}

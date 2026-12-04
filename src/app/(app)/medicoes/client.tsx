"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Ban, CalendarPlus, CheckCheck, Eye, FileDown, FileSpreadsheet, FileText, History, Loader2, Plus, Save, Trash2, Undo2, Wand2 } from "lucide-react";
import { Badge, Card, Checkbox, Label, Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/basicos";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/overlays";
import type { Opcao } from "@/components/ui/select";
import { Cabecalho, Confirmar, Moeda, StatusBadge, rodarAcao } from "@/components/app/comuns";
import { InputMoeda, InputNumero } from "@/components/app/campos";
import { BarraFiltros, FiltroSelectUrl, useUrlParams } from "@/components/app/url";
import { SeletorMes } from "@/components/app/seletor-mes";
import { baseCobranca, cobrancaAvulsa, rotuloValorCobranca, calcularHoraExtra, calcularValorMedicao, calcularVencimento, hojeSP, somar, type TipoCobrancaFatura } from "@/lib/calculos";
import { formatBRL, formatCompetencia, formatData, formatPeriodo, formatPlaca } from "@/lib/format";
import { exportarPDF, exportarXLSX, type ColunaExport } from "@/lib/exportar";
import { FORMAS_FATURA, UNIDADES_AVULSA, formatQuantidadeAvulsa, type FormaFatura, type ItemAvulsoSalvo, type ItemFatura, type PlacaFatura, type UnidadeAvulsa } from "@/lib/schemas/operacao";
import { SelectSimples } from "@/components/ui/select";
import { baixarFaturaPDF } from "@/lib/documentos/baixar";
import { entregarArquivo } from "@/lib/plataforma";
import { CampoAnexo, LinkAnexo } from "@/components/app/anexo";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { temPerfil } from "@/lib/permissoes";
import {
  cancelarMedicoes, dadosLembrete, excluirCanceladas, faturarMedicoes, gerarMedicoes, historicoMedicao, previaMedicoes, salvarAnexosFatura, salvarMedicoes, voltarParaAFaturar,
  type EventoHistorico, type LinhaLembrete, type LinhaPrevia,
} from "./actions";
import { DialogoLancarMedicao, type OpcaoCliente } from "./lancar";
import { DialogoTentativasNFSe } from "./tentativas-nfse";

export type LinhaMedicao = {
  /** contrato_id nulo = fatura avulsa (sem contrato nem veículo) */
  id: string; contrato_id: string | null; empresa_id: string; empresa_apelido: string; periodo_inicio: string; periodo_fim: string; competencia: string;
  dias: number; valor_mensal: number; valor_base: number; acrescimos: number; descontos: number; valor_final: number; numero_nf: string | null; numero_fatura?: string | null;
  data_emissao: string | null; data_vencimento: string | null; status: string; status_exibicao: string; observacoes: string | null; final: boolean;
  cliente_id: string; cliente_fantasia: string; obra_nome: string | null; placa: string | null; proprietario: string | null; prazo_pagamento_dias: number | null; dia_pagamento?: number | null;
  dia_corte_inicio: number; valor_recebido: number; repasse_liquido: number | null; margem: number;
  contrato_numero: string | number | null; cliente_nome: string | null; veiculo_tipo: string | null; saldo: number;
  tipo_cobranca: TipoCobrancaFatura | null; descricao: string | null; unidade: string | null; numero_os: string | null; forma_pagamento: string | null; acrescimos_itens: ItemFatura[] | null; descontos_itens: ItemFatura[] | null;
  /** fatura avulsa com vários itens (vazio = um item só, nas colunas dias / unidade / valor_mensal) */
  itens: ItemAvulsoSalvo[] | null;
  /** contrato com várias placas: uma linha por placa (vazio = contrato de uma placa só) */
  placas?: PlacaFatura[] | null;
};

/** Fatura de contrato com várias placas: o valor vem das placas, não se edita na grade */
const temPlacas = (m: LinhaMedicao) => (m.placas?.length ?? 0) > 0;

/** Fatura avulsa com vários itens: quantidade e valor vêm dos itens, não se editam na grade */
const temItens = (m: LinhaMedicao) => (m.itens?.length ?? 0) > 0;
/** "3 itens"; um item só (quantidade com fração) mostra a quantidade: "7,5 h" */
const rotuloItens = (m: LinhaMedicao) => m.itens!.length === 1 ? formatQuantidadeAvulsa(m.itens![0].quantidade, m.itens![0].unidade) : `${m.itens!.length} itens`;

type Editavel = Pick<LinhaMedicao, "dias" | "valor_mensal" | "acrescimos" | "descontos" | "numero_nf" | "data_emissao" | "data_vencimento" | "observacoes">;
const COLS = ["dias", "valor_mensal", "acrescimos", "descontos", "numero_nf", "data_emissao", "data_vencimento", "observacoes"] as const;

const STATUS_OPCOES: Opcao[] = [
  { value: "a_faturar", label: "A faturar" }, { value: "faturado", label: "Faturado" }, { value: "vencido", label: "Vencido" },
  { value: "recebido_parcial", label: "Recebido parcial" }, { value: "recebido", label: "Recebido" }, { value: "cancelado", label: "Cancelado" },
];

const COLUNAS_LEMBRETE: ColunaExport<LinhaLembrete>[] = [
  { titulo: "Empresa", valor: (l) => l.empresa }, { titulo: "Cliente", valor: (l) => l.cliente, largura: 20 }, { titulo: "Obra", valor: (l) => l.obra, largura: 22 },
  { titulo: "Placa", valor: (l) => l.placa }, { titulo: "Período", valor: (l) => formatPeriodo(l.periodo_inicio, l.periodo_fim), largura: 20 },
  { titulo: "Dias", valor: (l) => l.dias, tipo: "numero" }, { titulo: "Valor (R$)", valor: (l) => l.valor_final, tipo: "moeda", largura: 14 },
  { titulo: "NF", valor: (l) => l.numero_nf }, { titulo: "Emissão", valor: (l) => l.data_emissao, tipo: "data" },
  { titulo: "Vencimento", valor: (l) => l.data_vencimento, tipo: "data" }, { titulo: "Status", valor: (l) => l.status },
  { titulo: "Responsável (faturamento)", valor: (l) => l.contatos, largura: 50 }, { titulo: "Observações", valor: (l) => l.observacoes, largura: 30 },
];

export function MedicoesCliente({ linhas, total, pagina, tamanho, competencia, competenciaPadrao, clientes, contratos, placas, veiculos, sublocados, empresas, empresaPadrao, baseDias, podeEditar }: {
  linhas: LinhaMedicao[]; total: number; pagina: number; tamanho: number; competencia: string; competenciaPadrao: string;
  clientes: OpcaoCliente[]; contratos: Opcao[]; placas: Opcao[]; veiculos: Opcao[]; sublocados: string[]; empresas: Opcao[]; empresaPadrao: string | null; baseDias: number; podeEditar: boolean;
}) {
  const router = useRouter();
  const url = useUrlParams();
  const [edicoes, setEdicoes] = React.useState<Record<string, Partial<Editavel>>>({});
  const [selecao, setSelecao] = React.useState<Set<string>>(new Set());
  const [salvando, setSalvando] = React.useState(false);
  const [gerarAberto, setGerarAberto] = React.useState(false);
  // faturas no diálogo de faturar: as selecionadas ou a da linha clicada
  const [faturando, setFaturando] = React.useState<LinhaMedicao[] | null>(null);
  const [cancelarAberto, setCancelarAberto] = React.useState(false);
  const [excluirAberto, setExcluirAberto] = React.useState(false);
  const [detalhe, setDetalhe] = React.useState<LinhaMedicao | null>(null);
  const [lancarAberto, setLancarAberto] = React.useState(false);
  const tabela = React.useRef<HTMLTableElement>(null);

  React.useEffect(() => { setEdicoes({}); setSelecao(new Set()); }, [linhas]);

  const valor = <K extends keyof Editavel>(m: LinhaMedicao, k: K): Editavel[K] => (k in (edicoes[m.id] ?? {}) ? (edicoes[m.id]![k] as Editavel[K]) : m[k]);
  const editar = (m: LinhaMedicao, k: keyof Editavel, v: unknown) => {
    setEdicoes((e) => {
      const atual: Partial<Editavel> = { ...(e[m.id] ?? {}), [k]: v };
      // emissão alterada e vencimento não mexido → recalcula vencimento (emissão + prazo)
      if (k === "data_emissao" && m.prazo_pagamento_dias != null && !("data_vencimento" in (e[m.id] ?? {}) && e[m.id]!.data_vencimento !== m.data_vencimento)) {
        atual.data_vencimento = calcularVencimento(v as string | null, m.prazo_pagamento_dias, m.dia_pagamento);
      }
      return { ...e, [m.id]: atual };
    });
  };
  const calc = (m: LinhaMedicao) => {
    const base = baseCobranca(m.tipo_cobranca, baseDias);
    // várias placas: cada placa com os dias dela (igual ao banco e à fatura aberta), não o total × dias da fatura
    if (temPlacas(m)) {
      const valorBase = somar(m.placas!.map((p) => calcularValorMedicao({ valorMensal: p.valor_mensal, dias: p.dias, baseDias: base }).valorFinal));
      return { valorBase, valorFinal: Math.max(0, somar([valorBase, valor(m, "acrescimos"), -valor(m, "descontos")])) };
    }
    return calcularValorMedicao({
      valorMensal: valor(m, "valor_mensal"), dias: valor(m, "dias"), acrescimos: valor(m, "acrescimos"), descontos: valor(m, "descontos"), baseDias: base,
    });
  };
  const alterados = Object.keys(edicoes).filter((id) => {
    const m = linhas.find((l) => l.id === id);
    return m && COLS.some((k) => k in edicoes[id] && edicoes[id][k] !== m[k]);
  });

  const salvar = React.useCallback(async (): Promise<boolean> => {
    if (!alterados.length) return true;
    setSalvando(true);
    const payload = alterados.map((id) => {
      const m = linhas.find((l) => l.id === id)!;
      const e = edicoes[id];
      const out: Record<string, unknown> = { id };
      for (const k of COLS) if (k in e && e[k] !== m[k]) out[k] = e[k];
      return out;
    });
    const r = await rodarAcao(salvarMedicoes(payload));
    setSalvando(false);
    if (r.ok) router.refresh();
    return r.ok;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alterados, edicoes, linhas]);

  // Ctrl+S salva a grade
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); salvar(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [salvar]);

  // Enter/↓/↑ navegam na mesma coluna (estilo planilha)
  const navegar = (e: React.KeyboardEvent<HTMLElement>) => {
    const alvo = e.target as HTMLElement;
    const linha = Number(alvo.dataset.linha);
    const col = alvo.dataset.col;
    if (Number.isNaN(linha) || !col) return;
    let prox: number | null = null;
    if (e.key === "Enter" || (e.key === "ArrowDown" && (alvo as HTMLInputElement).type !== "date")) prox = linha + (e.shiftKey && e.key === "Enter" ? -1 : 1);
    else if (e.key === "ArrowUp" && (alvo as HTMLInputElement).type !== "date") prox = linha - 1;
    if (prox === null) return;
    const el = tabela.current?.querySelector<HTMLElement>(`[data-linha="${prox}"][data-col="${col}"]`);
    if (el) { e.preventDefault(); el.focus(); (el as HTMLInputElement).select?.(); }
  };

  const selecionados = linhas.filter((l) => selecao.has(l.id));
  const canceladasSel = selecionados.filter((l) => l.status === "cancelado");
  const todos = linhas.length > 0 && selecao.size === linhas.length;
  const alternar = (id: string) => setSelecao((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const exportarLembrete = async (tipo: "xlsx" | "pdf") => {
    const ids = (selecionados.length ? selecionados : linhas).map((l) => l.id);
    if (!ids.length) return toast.info("Nada para exportar");
    const r = await dadosLembrete(ids);
    if (!r.ok) return toast.error(r.erro);
    const titulo = `Lembrete de faturamento — ${competencia === "todas" ? "pendentes" : competencia === "historico" ? "histórico" : formatCompetencia(competencia, true)}`;
    if (tipo === "xlsx") {
      const porCliente = Object.entries(r.dados.reduce<Record<string, LinhaLembrete[]>>((acc, l) => ((acc[l.cliente] ??= []).push(l), acc), {}));
      await exportarXLSX("lembrete_faturamento", COLUNAS_LEMBRETE, r.dados, [{ nome: "Todos", linhas: r.dados }, ...porCliente.map(([nome, ls]) => ({ nome, linhas: ls }))]);
    } else {
      await exportarPDF("lembrete_faturamento", titulo, COLUNAS_LEMBRETE.filter((c) => c.titulo !== "Observações"), r.dados, {
        paisagem: true, totais: ["Total", "", "", "", "", "", somar(r.dados.map((l) => l.valor_final)), "", "", "", "", ""],
      });
    }
  };

  const editavel = (m: LinhaMedicao) => podeEditar && (m.status === "a_faturar" || m.status === "faturado");
  // canceladas aparecem no histórico, mas não entram no total
  const totalValor = somar(linhas.filter((m) => m.status !== "cancelado").map((m) => calc(m).valorFinal));

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Faturamento"
        descricao={<>Faturas de cada contrato: digite o valor, a NF e a emissão e marque como faturado. Vencimento = emissão + prazo do contrato. <kbd className="rounded border px-1 text-xs">Ctrl+S</kbd> salva · <kbd className="rounded border px-1 text-xs">Enter</kbd> desce na coluna.</>}
        acoes={podeEditar && <>
          <Button variant="outline" onClick={() => setLancarAberto(true)}><Plus /> Lançar fatura</Button>
          <Button onClick={() => setGerarAberto(true)}><Wand2 /> Gerar faturas do período</Button>
        </>} />

      <BarraFiltros>
        <div className="flex flex-col gap-1">
          <Label htmlFor="comp" className="text-xs text-muted-foreground">Competência (mês de fim do período) — de / até</Label>
          <div className="flex flex-wrap items-center gap-1">
            <SeletorMes id="comp" value={competencia === "todas" || competencia === "historico" ? "" : competencia}
              onChange={(v) => url.set({ comp: v, pagina: null })} />
            {/* "até": com ele, mostra as competências do mês de cima até este (inclusive) */}
            <span className="px-1 text-xs text-muted-foreground">até</span>
            <SeletorMes id="comp_ate" limpavel value={competencia === "todas" || competencia === "historico" ? "" : (url.get("comp_ate") ?? "")}
              onChange={(v) => url.set({ comp_ate: v || null, comp: competencia === "todas" || competencia === "historico" ? competenciaPadrao : competencia, pagina: null })} />
            <Button variant={competencia === "todas" ? "default" : "outline"} size="sm" onClick={() => url.set({ comp: competencia === "todas" ? competenciaPadrao : "todas", comp_ate: null, pagina: null })}>
              Todas pendentes
            </Button>
            <Button variant={competencia === "historico" ? "default" : "outline"} size="sm" onClick={() => url.set({ comp: competencia === "historico" ? competenciaPadrao : "historico", comp_ate: null, pagina: null })}>
              <History /> Histórico completo
            </Button>
          </div>
        </div>
        <FiltroSelectUrl param="tipo" rotulo="Tipo" vazio="Todas" opcoes={[{ value: "contrato", label: "Com contrato" }, { value: "avulsa", label: "Avulsas" }]} />
        <FiltroSelectUrl param="status" rotulo="Status" opcoes={STATUS_OPCOES} />
        <FiltroSelectUrl param="cliente" rotulo="Cliente" opcoes={clientes} />
        <FiltroSelectUrl param="placa" rotulo="Placa" opcoes={placas} vazio="Todas" />
      </BarraFiltros>

      <div className="flex flex-wrap items-center gap-2">
        {selecionados.length > 0 && podeEditar && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary bg-accent px-3 py-1.5 text-sm">
            <span className="font-medium">{selecionados.length} selecionada(s)</span>
            <Button size="xs" onClick={() => setFaturando(selecionados)}><CheckCheck /> Marcar como faturado</Button>
            <Button size="xs" variant="outline" onClick={async () => { const r = await rodarAcao(voltarParaAFaturar(selecionados.map((s) => s.id))); if (r.ok) router.refresh(); }}><Undo2 /> Voltar p/ a faturar</Button>
            <Button size="xs" variant="outline" onClick={() => setCancelarAberto(true)}><Ban /> Cancelar</Button>
            {canceladasSel.length > 0 && (
              <Button size="xs" variant="destructive" onClick={() => setExcluirAberto(true)}><Trash2 /> Excluir canceladas ({canceladasSel.length})</Button>
            )}
          </div>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => exportarLembrete("xlsx")}><FileSpreadsheet /> Lembrete XLSX</Button>
          <Button variant="outline" size="sm" onClick={() => exportarLembrete("pdf")}><FileText /> Lembrete PDF</Button>
          {podeEditar && (
            <Button size="sm" disabled={!alterados.length || salvando} onClick={salvar} variant={alterados.length ? "default" : "outline"}>
              {salvando ? <Loader2 className="animate-spin" /> : <Save />} Salvar alterações{alterados.length ? ` (${alterados.length})` : ""}
            </Button>
          )}
        </div>
      </div>

      {/* grade desktop: largura fixa por coluna, cabe na tela sem rolagem horizontal */}
      <Card className={cn("hidden overflow-hidden md:block", url.pendente && "opacity-60")}>
        <Table ref={tabela} onKeyDown={navegar} className="min-w-[1080px] table-fixed text-xs [&_td]:px-1.5 [&_td]:py-1.5 [&_th]:h-10 [&_th]:px-1.5 [&_th]:text-xs">
          <colgroup>
            {/* datas com folga para o texto + ícone do calendário não cortarem */}
            <col className="w-[3%]" /><col className="w-[18%]" /><col className="w-[10%]" /><col className="w-[12%]" />
            <col className="w-[8%]" /><col className="w-[13%]" /><col className="w-[13%]" /><col className="w-[8.5%]" /><col className="w-[11%]" /><col className="w-[3.5%]" />
          </colgroup>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead><Checkbox aria-label="Selecionar todas" checked={todos ? true : selecao.size ? "indeterminate" : false}
                onCheckedChange={(v) => setSelecao(v ? new Set(linhas.map((l) => l.id)) : new Set())} /></TableHead>
              <TableHead>Contrato / cliente</TableHead>
              <TableHead>Período</TableHead>
              <TableHead className="text-right" title="Valor da fatura (mensal abaixo)">Valor</TableHead>
              <TableHead>NF</TableHead>
              <TableHead>Emissão</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Obs.</TableHead>
              <TableHead><span className="sr-only">Abrir</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.length === 0 && (
              <TableRow><TableCell colSpan={10} className="h-24 text-center text-sm text-muted-foreground">
                Nenhuma fatura {competencia === "todas" ? "pendente" : competencia === "historico" ? "encontrada" : `em ${formatCompetencia(competencia)}`}. {podeEditar && "Use “Gerar faturas do período”."}
              </TableCell></TableRow>
            )}
            {linhas.map((m, i) => {
              const ed = editavel(m);
              const { valorFinal } = calc(m);
              const mudou = alterados.includes(m.id);
              const campo = "h-8 w-full min-w-0 px-1.5 text-xs";
              const data = cn(campo, "pr-1 [&::-webkit-calendar-picker-indicator]:m-0 [&::-webkit-calendar-picker-indicator]:w-3 [&::-webkit-calendar-picker-indicator]:shrink-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer");
              return (
                <TableRow key={m.id} data-state={selecao.has(m.id) ? "selected" : undefined} className={cn(mudou && "bg-accent/50", m.status_exibicao === "vencido" && "border-l-2 border-l-status-critico")}>
                  <TableCell><Checkbox aria-label={`Selecionar ${m.placa}`} checked={selecao.has(m.id)} onCheckedChange={() => alternar(m.id)} /></TableCell>
                  <TableCell className="cursor-pointer" onClick={() => setDetalhe(m)} title={`${m.empresa_apelido} · ${m.cliente_fantasia}${m.obra_nome ? ` · ${m.obra_nome}` : ""}`}>
                    <div className="flex items-center gap-1">
                      {/* placa em destaque; o número do contrato fica menor ao lado */}
                      {m.contrato_id
                        ? <>
                            <span className="font-mono text-base font-bold tracking-wide hover:underline">{formatPlaca(m.placa)}</span>
                            {temPlacas(m) && <span className="font-mono text-xs font-semibold" title={m.placas!.map((p) => formatPlaca(p.placa)).join(", ")}>+{m.placas!.length - 1}</span>}
                            {/* nº próprio da fatura; o do contrato se repete em todas as faturas dele */}
                            {(m.numero_fatura || m.contrato_numero != null) && <span className="font-mono text-xs text-muted-foreground" title={m.contrato_numero != null ? `Contrato ${m.contrato_numero}` : undefined}>{m.numero_fatura ? `Nº ${m.numero_fatura}` : m.contrato_numero}</span>}
                          </>
                        : <><Badge variant="neutro" className="px-1.5 py-0 text-[10px]">Avulsa</Badge>{m.numero_os && <span className="shrink-0 font-mono text-sm font-semibold">OS {m.numero_os}</span>}{m.placa && <span className="font-mono text-sm font-semibold">{formatPlaca(m.placa)}</span>}<span className={cn("truncate", m.placa ? "text-muted-foreground" : "text-sm font-semibold hover:underline")}>{m.descricao}</span></>}
                      {m.proprietario === "locador" && <Badge variant="info" className="px-1.5 py-0 text-[10px]">Sub</Badge>}
                      {m.final && <Badge variant="neutro" className="px-1.5 py-0 text-[10px]">Final</Badge>}
                    </div>
                    <p className="truncate text-muted-foreground">{m.empresa_apelido} · {m.cliente_fantasia}{m.obra_nome ? ` · ${m.obra_nome}` : ""}</p>
                  </TableCell>
                  <TableCell className="leading-tight">{formatData(m.periodo_inicio)}<br /><span className="text-muted-foreground">a {formatData(m.periodo_fim)}</span>
                    {(m.dias !== baseCobranca(m.tipo_cobranca, baseDias) || m.acrescimos > 0 || m.descontos > 0) && !cobrancaAvulsa(m.tipo_cobranca) && (
                      <p className="text-[11px] text-status-alerta" title="Dias, acréscimos e descontos: abra a fatura para ajustar">{m.dias} dias{m.acrescimos > 0 ? " · +acr." : ""}{m.descontos > 0 ? " · −desc." : ""}</p>
                    )}
                    {cobrancaAvulsa(m.tipo_cobranca) && <p className="text-[11px] text-muted-foreground">{m.dias} {m.tipo_cobranca === "hora" ? "h" : "diárias"}</p>}
                    {m.tipo_cobranca === "avulsa" && <p className="text-[11px] text-muted-foreground">{temItens(m) ? rotuloItens(m) : formatQuantidadeAvulsa(m.dias, m.unidade)}</p>}
                  </TableCell>
                  <TableCell className="text-right leading-tight">
                    <span className="text-sm font-semibold"><Moeda valor={valorFinal} /></span><br />
                    {ed && !temItens(m) && !temPlacas(m)
                      ? <InputMoeda data-linha={i} data-col="valor_mensal" aria-label={rotuloValorCobranca(m.tipo_cobranca)} title={rotuloValorCobranca(m.tipo_cobranca)}
                          className="mt-0.5 h-6 w-28 pl-7 text-right text-[11px]" permitirVazio={false} value={valor(m, "valor_mensal")} onChange={(v) => editar(m, "valor_mensal", v ?? 0)} />
                      : <span className="text-[11px] text-muted-foreground" title={rotuloValorCobranca(m.tipo_cobranca)}>{temItens(m) ? rotuloItens(m) : <>{m.tipo_cobranca === "avulsa" ? "unit." : temPlacas(m) ? `${m.placas!.length} placas` : "mensal"} <Moeda valor={m.valor_mensal} /></>}</span>}
                  </TableCell>
                  <TableCell><Input data-linha={i} data-col="numero_nf" aria-label="Número da NF" className={campo} disabled={!ed} value={valor(m, "numero_nf") ?? ""} onChange={(e) => editar(m, "numero_nf", e.target.value || null)} /></TableCell>
                  <TableCell><Input data-linha={i} data-col="data_emissao" aria-label="Data de emissão" type="date" className={data} disabled={!ed} value={valor(m, "data_emissao") ?? ""} onChange={(e) => editar(m, "data_emissao", e.target.value || null)} /></TableCell>
                  <TableCell><Input data-linha={i} data-col="data_vencimento" aria-label="Vencimento" type="date" className={data} disabled={!ed} value={valor(m, "data_vencimento") ?? ""} onChange={(e) => editar(m, "data_vencimento", e.target.value || null)} /></TableCell>
                  <TableCell>
                    <StatusBadge status={m.status_exibicao} className="whitespace-nowrap px-1.5 text-[11px]" />
                    {podeEditar && m.status === "a_faturar" && (
                      <Button size="xs" className="mt-1 h-6 px-2 text-[11px]" onClick={() => setFaturando([m])} aria-label={`Faturar ${m.contrato_numero ?? m.placa}`}><CheckCheck /> Faturar</Button>
                    )}
                  </TableCell>
                  <TableCell><Input data-linha={i} data-col="observacoes" aria-label="Observações" className={campo} title={valor(m, "observacoes") ?? ""} disabled={!podeEditar || m.status === "cancelado"} value={valor(m, "observacoes") ?? ""} onChange={(e) => editar(m, "observacoes", e.target.value || null)} /></TableCell>
                  <TableCell><Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Abrir fatura ${m.placa}`} onClick={() => setDetalhe(m)}><Eye /></Button></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          {linhas.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>{linhas.length} faturas{total > linhas.length ? ` (de ${total})` : ""}</TableCell>
                <TableCell className="text-right text-sm"><Moeda valor={totalValor} /></TableCell>
                <TableCell colSpan={6} />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </Card>

      {/* mobile */}
      <div className="space-y-2 md:hidden">
        {linhas.map((m) => {
          const ed = editavel(m);
          return (
            <Card key={m.id} className={cn("space-y-2 p-3", selecao.has(m.id) && "border-primary")}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono font-semibold">{m.contrato_id ? <><span className="text-base font-bold">{formatPlaca(m.placa)}</span>{m.contrato_numero != null && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{m.contrato_numero}</span>}</> : <span className="font-sans">Avulsa · {m.placa ? `${formatPlaca(m.placa)} · ` : ""}{m.descricao}</span>} <span className="font-sans text-xs font-normal text-muted-foreground">{m.empresa_apelido}</span></p>
                  <p className="text-xs text-muted-foreground">{m.cliente_fantasia} · {formatPeriodo(m.periodo_inicio, m.periodo_fim)}</p>
                </div>
                <div className="flex items-center gap-2"><StatusBadge status={m.status_exibicao} /><Checkbox aria-label="Selecionar" checked={selecao.has(m.id)} onCheckedChange={() => alternar(m.id)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="col-span-2 space-y-1"><span className="text-xs text-muted-foreground">Valor da fatura</span><p className="font-semibold"><Moeda valor={calc(m).valorFinal} /></p></div>
                <label className="col-span-2 space-y-1"><span className="text-xs text-muted-foreground">{rotuloValorCobranca(m.tipo_cobranca)}</span>
                  <InputMoeda className="h-9" permitirVazio={false} disabled={!ed || temItens(m)} value={valor(m, "valor_mensal")} onChange={(v) => editar(m, "valor_mensal", v ?? 0)} /></label>
                <label className="space-y-1"><span className="text-xs text-muted-foreground">NF</span><Input className="h-9" disabled={!ed} value={valor(m, "numero_nf") ?? ""} onChange={(e) => editar(m, "numero_nf", e.target.value || null)} /></label>
                <label className="space-y-1"><span className="text-xs text-muted-foreground">Emissão</span><Input className="h-9" type="date" disabled={!ed} value={valor(m, "data_emissao") ?? ""} onChange={(e) => editar(m, "data_emissao", e.target.value || null)} /></label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Vencimento: {formatData(valor(m, "data_vencimento"))}</p>
                <div className="flex gap-2">
                  {podeEditar && m.status === "a_faturar" && <Button size="xs" onClick={() => setFaturando([m])}><CheckCheck /> Faturar</Button>}
                  <Button size="xs" variant="outline" onClick={() => setDetalhe(m)}><Eye /> Abrir</Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {total > tamanho && (
        <div className="flex justify-end gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => url.set({ pagina: String(pagina - 1) })}>Anterior</Button>
          <span className="self-center">Página {pagina} de {Math.ceil(total / tamanho)}</span>
          <Button variant="outline" size="sm" disabled={pagina * tamanho >= total} onClick={() => url.set({ pagina: String(pagina + 1) })}>Próxima</Button>
        </div>
      )}

      <DialogoLancarMedicao aberto={lancarAberto} onOpenChange={setLancarAberto} contratos={contratos} clientes={clientes} veiculos={veiculos} sublocados={sublocados} empresas={empresas} empresaPadrao={empresaPadrao} baseDias={baseDias}
        onLancado={(comp) => { url.set({ comp, status: null }); router.refresh(); }} />
      <DialogoDetalhe medicao={detalhe} baseDias={baseDias} podeEditar={podeEditar} onOpenChange={(v) => !v && setDetalhe(null)}
        onSalvo={() => { setDetalhe(null); router.refresh(); }} />
      <DialogoGerar aberto={gerarAberto} onOpenChange={setGerarAberto} competenciaInicial={competencia === "todas" || competencia === "historico" ? competenciaPadrao : competencia}
        onGerado={(comp) => { url.set({ comp, status: null }); router.refresh(); }} />
      <DialogoFaturar aberto={!!faturando} onOpenChange={(v) => !v && setFaturando(null)} selecionados={faturando ?? []}
        alteracoesPendentes={alterados.length > 0} salvarAntes={salvar} valorDe={(m) => calc(m).valorFinal} onFeito={() => router.refresh()} />
      <Confirmar aberto={cancelarAberto} onOpenChange={setCancelarAberto} titulo={`Cancelar ${selecionados.length} fatura(s)?`} destrutivo rotulo="Cancelar faturas"
        descricao="Faturas canceladas saem do faturamento e o repasse vinculado (se houver e não pago) também é cancelado."
        onConfirmar={async () => { const r = await rodarAcao(cancelarMedicoes(selecionados.map((s) => s.id))); if (r.ok) router.refresh(); }} />
      <Confirmar aberto={excluirAberto} onOpenChange={setExcluirAberto} titulo={`Excluir ${canceladasSel.length} fatura(s) cancelada(s)?`} destrutivo rotulo="Excluir de vez"
        descricao="A fatura some do sistema, junto com boletos, recebimentos e repasses ligados a ela. Não dá para desfazer. Só as canceladas da seleção são excluídas."
        onConfirmar={async () => { const r = await rodarAcao(excluirCanceladas(canceladasSel.map((s) => s.id))); if (r.ok) router.refresh(); }} />
    </div>
  );
}

const brl = (v: number | null | undefined) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const ROTULOS_HISTORICO: Record<string, string> = {
  status: "Status", periodo_inicio: "Início", periodo_fim: "Fim", dias: "Dias", valor_mensal: "Mensal", acrescimos: "Acréscimos",
  descontos: "Descontos", valor_final: "Valor", numero_nf: "NF", data_emissao: "Emissão", data_vencimento: "Vencimento",
  observacoes: "Observações", final: "Medição final", forma_pagamento: "Pagamento", acrescimos_itens: "Itens de acréscimo", descontos_itens: "Itens de desconto",
};
const OPCOES_FORMA: Opcao[] = Object.entries(FORMAS_FATURA).map(([value, label]) => ({ value, label }));
const rotuloForma = (f: string | null) => FORMAS_FATURA[(f ?? "boleto") as FormaFatura] ?? f ?? "—";
const MOEDA_HISTORICO = new Set(["valor_mensal", "acrescimos", "descontos", "valor_final"]);
const DATA_HISTORICO = new Set(["periodo_inicio", "periodo_fim", "data_emissao", "data_vencimento"]);
const STATUS_ROTULO = Object.fromEntries(STATUS_OPCOES.map((o) => [o.value, o.label]));

function valorHistorico(campo: string, v: unknown) {
  if (v === null || v === undefined || v === "") return "—";
  if (MOEDA_HISTORICO.has(campo)) return brl(Number(v));
  if (DATA_HISTORICO.has(campo)) return formatData(String(v));
  if (campo === "status") return STATUS_ROTULO[String(v)] ?? String(v);
  if (campo === "forma_pagamento") return rotuloForma(String(v));
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  return String(v);
}

/** Linha do tempo da medição (quem mudou o quê e quando). */
function HistoricoMedicao({ id }: { id: string }) {
  const [eventos, setEventos] = React.useState<EventoHistorico[] | null>(null);
  React.useEffect(() => {
    let vivo = true;
    setEventos(null);
    historicoMedicao(id).then((r) => { if (vivo) setEventos(r.ok ? r.dados : []); });
    return () => { vivo = false; };
  }, [id]);
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-sm font-semibold"><History className="h-4 w-4" /> Histórico de alterações</p>
      {eventos === null ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Carregando…</p>
        : eventos.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum registro de alteração disponível (o histórico é visível apenas para administradores).</p>
        : (
          <ol className="max-h-60 space-y-2 overflow-y-auto border-l pl-4">
            {[...eventos].reverse().map((e, i) => (
              <li key={i} className="text-xs">
                <p className="font-medium">
                  {new Date(e.quando).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {e.acao === "INSERT" ? "Criada" : e.acao === "DELETE" ? "Excluída" : "Alterada"}
                  {e.usuario && <span className="font-normal text-muted-foreground"> por {e.usuario}</span>}
                </p>
                {e.acao === "UPDATE" && (
                  <ul className="text-muted-foreground">
                    {e.mudancas.map(([k, a, d]) => <li key={k}>{ROTULOS_HISTORICO[k] ?? k}: {valorHistorico(k, a)} → <span className="text-foreground">{valorHistorico(k, d)}</span></li>)}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
    </div>
  );
}

/** itens salvos; fatura antiga só com o total vira um item "Acréscimos"/"Descontos" */
function itensDe(m: LinhaMedicao | null, tipo: "acrescimos" | "descontos"): ItemFatura[] {
  if (!m) return [];
  const salvos = m[`${tipo}_itens`];
  if (salvos?.length) return salvos.map((i) => ({ descricao: i.descricao, valor: Number(i.valor), ...(i.descontar_locador === true ? { descontar_locador: true } : {}) }));
  return m[tipo] > 0 ? [{ descricao: tipo === "acrescimos" ? "Acréscimos" : "Descontos", valor: m[tipo] }] : [];
}

const HORA_EXTRA = "Hora extra";

/** troca o item "Hora extra" dos acréscimos pelo das horas informadas (some se não passou de 10 h por diária) */
function comHoraExtra(itens: ItemFatura[], valorDiaria: number, diarias: number, horas: number): ItemFatura[] {
  const outros = itens.filter((i) => !i.descricao.startsWith(HORA_EXTRA));
  const he = calcularHoraExtra(valorDiaria, diarias, horas);
  if (!he.total) return outros;
  return [...outros, { descricao: `${HORA_EXTRA} — ${String(he.horas).replace(".", ",")} h × ${formatBRL(he.valorHora)}`, valor: he.total }];
}

/** linha vazia é descartada ao salvar; incompleta é barrada pelo servidor com a mensagem */
const preenchidos = (itens: ItemFatura[]) => itens.filter((i) => i.descricao.trim() || i.valor);

/** Lista editável de acréscimos ou descontos: descrição + valor, quantas linhas quiser. */
function ListaItensFatura({ titulo, nome, exemplo, itens, total, editavel, onChange, negativo, opcaoDono }: {
  titulo: string; nome: string; exemplo: string; itens: ItemFatura[]; total: number; editavel: boolean; onChange: (itens: ItemFatura[]) => void;
  /** descontos: mostra o valor com sinal de menos (digita-se positivo) */
  negativo?: boolean;
  /** veículo sublocado: cada desconto pode sair (ou não) do repasse do dono, na proporção do repasse */
  opcaoDono?: boolean;
}) {
  const editar = (i: number, campo: Partial<ItemFatura>) => onChange(itens.map((it, j) => (j === i ? { ...it, ...campo } : it)));
  return (
    <TableRow><TableCell colSpan={2} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span>{titulo}</span>
        <span className="text-right"><Moeda valor={negativo && total ? -total : total} sinal /></span>
      </div>
      {itens.map((it, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input aria-label={`Descrição do ${nome} ${i + 1}`} className="h-8 flex-1" placeholder={exemplo} maxLength={200}
            disabled={!editavel} value={it.descricao} onChange={(e) => editar(i, { descricao: e.target.value })} />
          {negativo && <span className="shrink-0 text-status-critico" aria-hidden>−</span>}
          <div className="w-36 shrink-0"><InputMoeda aria-label={`Valor do ${nome} ${i + 1}`} className="h-8" disabled={!editavel} value={it.valor || null}
            onChange={(v) => editar(i, { valor: v ?? 0 })} /></div>
          {editavel && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Remover ${nome} ${i + 1}`}
            onClick={() => onChange(itens.filter((_, j) => j !== i))}><Trash2 /></Button>}
          {opcaoDono && (
            <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground"
              title="Sai do repasse do dono do veículo na mesma proporção do desconto do cliente">
              <Checkbox checked={it.descontar_locador === true} disabled={!editavel} aria-label={`Descontar do dono o ${nome} ${i + 1}`}
                onCheckedChange={(v) => editar(i, { descontar_locador: v === true ? true : undefined })} />
              Descontar do dono
            </label>
          )}
        </div>
      ))}
      {editavel && <Button size="xs" variant="outline" onClick={() => onChange([...itens, { descricao: "", valor: 0 }])}>
        <Plus /> Adicionar {nome}
      </Button>}
    </TableCell></TableRow>
  );
}

type TipoNota = "locacao" | "mao_de_obra";
type DadosMaoObra = { configurado: boolean; aliquota: number; regime: string | null };

/** Janela da fatura (também aberta pela tela de Repasses, em "Ver fatura"). */
export function DialogoDetalhe({ medicao: m, baseDias, podeEditar, onOpenChange, onSalvo }: {
  medicao: LinhaMedicao | null; baseDias: number; podeEditar: boolean; onOpenChange: (v: boolean) => void; onSalvo: () => void;
}) {
  const [gerando, setGerando] = React.useState(false);
  const [emitindo, setEmitindo] = React.useState(false);
  const [verEnvios, setVerEnvios] = React.useState(false);
  /** nota já emitida desta fatura (chave gravada pela emissão) */
  const [nota, setNota] = React.useState<{ chave: string; ambiente: string | null } | null>(null);
  const [baixando, setBaixando] = React.useState<"pdf" | "xml" | null>(null);
  /** última nota cancelada desta fatura (SQL 0076; sem ele fica null) */
  const [cancelada, setCancelada] = React.useState<{ numero: string | null; em: string; motivo: string | null } | null>(null);
  const carregarNota = React.useCallback(async (id: string) => {
    const sb = createClient();
    const { data } = await sb.from("medicoes").select("nfse_chave, nfse_ambiente").eq("id", id).maybeSingle();
    setNota(data?.nfse_chave ? { chave: data.nfse_chave, ambiente: data.nfse_ambiente } : null);
    const { data: c, error } = await sb.from("medicoes").select("nfse_cancelada_numero, nfse_cancelada_em, nfse_cancelamento_motivo").eq("id", id).maybeSingle();
    setCancelada(!error && c?.nfse_cancelada_em ? { numero: c.nfse_cancelada_numero, em: c.nfse_cancelada_em, motivo: c.nfse_cancelamento_motivo } : null);
  }, []);
  // cancelar a NFS-e na Receita: só admin e financeiro (a função do servidor confere de novo)
  const { sessao } = useAuth();
  const podeCancelarNota = temPerfil(sessao, "admin", "financeiro");
  const [pedidoCanc, setPedidoCanc] = React.useState<{ codigo: string; motivo: string } | null>(null);
  const [cancelandoNota, setCancelandoNota] = React.useState(false);
  const cancelarNota = async () => {
    if (!m || !nota || !pedidoCanc) return;
    setCancelandoNota(true);
    try {
      const { data } = await createClient().auth.getSession();
      const r = await fetch("/api/nfse/cancelar", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ medicaoId: m.id, codigo: Number(pedidoCanc.codigo), motivo: pedidoCanc.motivo }),
      });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; erro?: string; numero?: string | null; ambiente?: string; jaCancelada?: boolean; cancelada?: boolean };
      if (j.ok) {
        setPedidoCanc(null);
        toast.success(`NFS-e ${j.numero ?? ""} cancelada na Receita${j.ambiente === "homologacao" ? " (homologação)" : ""}${j.jaCancelada ? " — ela já estava cancelada lá" : ""}. A fatura pode emitir uma nova nota.`, { duration: 15_000 });
        void carregarNota(m.id);
        onSalvo();
      } else toast.error(`NFS-e não cancelada${j.ambiente ? ` (${j.ambiente})` : ""}: ${j.erro ?? `HTTP ${r.status}`}`, { duration: 30_000 });
    } catch (e) {
      toast.error(`Falha ao cancelar a NF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCancelandoNota(false);
    }
  };
  React.useEffect(() => { setNota(null); if (m) void carregarNota(m.id); }, [m, carregarNota]);
  /** anexos da fatura (PDF / fotos); undefined = o banco ainda não tem o campo (SQL 0072) */
  const [anexos, setAnexos] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    setAnexos(undefined);
    if (!m) return;
    void createClient().from("medicoes").select("anexo_url").eq("id", m.id).maybeSingle()
      .then(({ data, error }) => setAnexos(error ? undefined : data?.anexo_url ?? null));
  }, [m]);
  const alterarAnexos = async (valor: string | null) => {
    if (!m) return;
    const antes = anexos;
    setAnexos(valor);
    const r = await rodarAcao(salvarAnexosFatura(m.id, valor));
    if (!r.ok) setAnexos(antes);
  };
  /** baixa a NFS-e emitida (PDF/DANFSe ou XML) pela função da Vercel, que busca na Receita com o certificado */
  const baixarNota = async (formato: "pdf" | "xml") => {
    if (!m || !nota) return;
    setBaixando(formato);
    try {
      const { data } = await createClient().auth.getSession();
      const r = await fetch("/api/nfse/danfse", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ medicaoId: m.id, formato }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { erro?: string; chave?: string };
        // Receita fora do ar: a chave serve para pegar o PDF na Consulta Pública (www.nfse.gov.br/consultapublica)
        const chave = j.chave ?? nota.chave;
        toast.error(`Não foi possível baixar a NF: ${j.erro ?? `HTTP ${r.status}`}`, {
          duration: 30_000,
          action: { label: "Copiar chave", onClick: () => { void navigator.clipboard.writeText(chave).then(() => toast.success("Chave da NFS-e copiada")); } },
        });
        return;
      }
      let arquivo: Blob;
      if (formato === "pdf" && r.headers.get("content-type")?.includes("application/json")) {
        // PDF da Receita fora do ar: veio o XML autorizado e o sistema monta o DANFSe no mesmo desenho
        const j = (await r.json()) as { danfseLocal?: boolean; xml?: string; chave?: string };
        if (!j.xml) throw new Error("a Receita não devolveu o PDF nem o XML");
        const { gerarDanfsePDF, lerNFSe } = await import("@/lib/nfse/danfse");
        arquivo = await gerarDanfsePDF(lerNFSe(j.xml, j.chave ?? nota.chave));
        toast.info("O PDF da Receita está fora do ar: o DANFSe foi montado pelo sistema a partir do XML da nota", { duration: 8_000 });
      } else arquivo = await r.blob();
      await entregarArquivo(arquivo, `NFSe_${nota.chave}.${formato}`);
    } catch (e) {
      toast.error(`Falha ao baixar a NF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBaixando(null);
    }
  };
  /** NFS-e no Emissor Nacional pela função da Vercel (certificado fica lá); o ambiente é o da variável NFSE_AMBIENTE */
  /** descrição do serviço da nota: escrita por quem emite (abre preenchida com a última do cliente ou a sugestão) */
  /** tipo = nota de locação (como sempre) ou de mão de obra (ISS destacado); mo = dados fiscais da mão de obra da empresa (null = banco sem a 0099) */
  const [descNota, setDescNota] = React.useState<{ texto: string; sugestao: string; sugestaoMaoObra: string; origem: string;
    tipo: TipoNota; issRetido: boolean; mo: DadosMaoObra | null } | null>(null);
  const chamarEmissao = async (corpo: Record<string, unknown>) => {
    const { data } = await createClient().auth.getSession();
    const r = await fetch("/api/nfse/emitir", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify(corpo),
    });
    return { r, j: (await r.json().catch(() => ({}))) as { ok?: boolean; erro?: string; chave?: string; numero?: string; ambiente?: string; aviso?: string; descricao?: string;
      sugestao?: string; sugestaoMaoObra?: string; origem?: string; maoDeObra?: DadosMaoObra | null } };
  };
  /** troca o tipo da nota; se o texto ainda é a sugestão do tipo anterior, troca pela do novo */
  const mudarTipoNota = (tipo: TipoNota) => setDescNota((d) => {
    if (!d) return d;
    const de = (t: TipoNota) => (t === "mao_de_obra" ? d.sugestaoMaoObra : d.sugestao);
    return { ...d, tipo, texto: d.texto === de(d.tipo) ? de(tipo) : d.texto };
  });
  const abrirEmissao = async () => {
    if (!m) return;
    setEmitindo(true);
    try {
      const { r, j } = await chamarEmissao({ medicaoId: m.id, previa: true });
      if (!j.ok) return void toast.error(`NFS-e: ${j.erro ?? `HTTP ${r.status}`}`, { duration: 30_000 });
      const mo = j.maoDeObra ?? null;
      setDescNota({ texto: j.descricao ?? "", sugestao: j.sugestao ?? "", sugestaoMaoObra: j.sugestaoMaoObra ?? j.sugestao ?? "", origem: j.origem ?? "sugestao",
        // no Simples o ISS só sai na nota se for retido pelo tomador: começa marcado
        tipo: "locacao", issRetido: mo?.regime !== "normal" && mo?.regime !== "mei", mo });
    } catch (e) {
      toast.error(`Falha ao preparar a emissão: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setEmitindo(false);
    }
  };
  const emitirNota = async (nf: { texto: string; tipo: TipoNota; issRetido: boolean }) => {
    if (!m) return;
    if (!nf.texto.trim()) return void toast.error("Escreva a descrição do serviço da nota");
    setEmitindo(true);
    try {
      const { r, j } = await chamarEmissao({ medicaoId: m.id, descricao: nf.texto, tipo: nf.tipo, ...(nf.tipo === "mao_de_obra" ? { issRetido: nf.issRetido } : {}) });
      if (j.ok) { setDescNota(null); toast.success(`NFS-e ${j.numero ?? ""} emitida (${j.ambiente}) · chave ${j.chave}`, { duration: 15_000 }); void carregarNota(m.id); onSalvo(); }
      else toast.error(`NFS-e não emitida${j.ambiente ? ` (${j.ambiente})` : ""}: ${j.erro ?? `HTTP ${r.status}`}`, { duration: 30_000 });
      // o envio aconteceu mas o histórico (nfse_tentativas) não gravou: avisar, senão a evidência some sem ninguém saber
      if (j.aviso) toast.warning(j.aviso, { duration: 30_000 });
    } catch (e) {
      toast.error(`Falha ao chamar a emissão: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setEmitindo(false);
    }
  };
  // dias, acréscimos e descontos saíram da grade: ajustam-se aqui
  const [ajuste, setAjuste] = React.useState({ dias: 0, os: "", forma: "boleto" as FormaFatura, acrescimos: [] as ItemFatura[], descontos: [] as ItemFatura[], placas: [] as number[] });
  const [salvando, setSalvando] = React.useState(false);
  const [horas, setHoras] = React.useState<number | null>(null);
  const formaAtual = (m?.forma_pagamento ?? "boleto") as FormaFatura;
  const salvos = React.useMemo(() => JSON.stringify([itensDe(m, "acrescimos"), itensDe(m, "descontos")]), [m]);
  React.useEffect(() => {
    setHoras(null);
    if (m) setAjuste({ dias: m.dias, os: m.numero_os ?? "", forma: (m.forma_pagamento ?? "boleto") as FormaFatura, acrescimos: itensDe(m, "acrescimos"), descontos: itensDe(m, "descontos"), placas: (m.placas ?? []).map((p) => p.dias) });
  }, [m]);
  const ed = !!m && podeEditar && (m.status === "a_faturar" || m.status === "faturado");
  const acrescimos = somar(ajuste.acrescimos.map((i) => i.valor ?? 0));
  const descontos = somar(ajuste.descontos.map((i) => i.valor ?? 0));
  const mudouItens = JSON.stringify([ajuste.acrescimos, ajuste.descontos]) !== salvos;
  const mudouOS = !!m && ajuste.os.trim() !== (m.numero_os ?? "");
  const mudouPlacas = !!m && (m.placas ?? []).some((p, k) => ajuste.placas[k] !== p.dias);
  const mudou = !!m && (ajuste.dias !== m.dias || mudouOS || ajuste.forma !== formaAtual || mudouItens || mudouPlacas);
  // várias placas: cada uma proporcional aos dias dela
  const valorPlaca = (p: PlacaFatura, dias: number) => m ? calcularValorMedicao({ valorMensal: p.valor_mensal, dias, acrescimos: 0, descontos: 0, baseDias: baseCobranca(m.tipo_cobranca, baseDias) }).valorFinal : 0;
  const total = !m ? 0 : temPlacas(m)
    ? Math.max(0, somar([...m.placas!.map((p, k) => valorPlaca(p, ajuste.placas[k] ?? p.dias)), acrescimos, -descontos]))
    : calcularValorMedicao({ valorMensal: m.valor_mensal, dias: ajuste.dias, acrescimos, descontos, baseDias: baseCobranca(m.tipo_cobranca, baseDias) }).valorFinal;
  const salvarAjuste = async () => {
    if (!m) return;
    setSalvando(true);
    const r = await rodarAcao(salvarMedicoes([{
      id: m.id, ...(!temPlacas(m) && ajuste.dias !== m.dias ? { dias: ajuste.dias } : {}),
      ...(mudouPlacas ? { placas_dias: m.placas!.map((p, k) => ({ veiculo_id: p.veiculo_id, dias: ajuste.placas[k] ?? p.dias })) } : {}),
      acrescimos_itens: preenchidos(ajuste.acrescimos), descontos_itens: preenchidos(ajuste.descontos),
      ...(ajuste.forma !== formaAtual ? { forma_pagamento: ajuste.forma } : {}),
      ...(mudouOS ? { numero_os: ajuste.os.trim() || null } : {}),
    }]));
    setSalvando(false);
    if (r.ok) onSalvo();
  };
  const item = (rotulo: string, valor: React.ReactNode) => (
    <div className="space-y-0.5"><p className="text-xs text-muted-foreground">{rotulo}</p><div className="text-sm font-medium">{valor ?? "—"}</div></div>
  );
  return (
    <Dialog open={!!m} onOpenChange={onOpenChange}>
      <DialogContent tamanho="xl">
        {m && <>
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              Fatura <span className="font-mono">{m.contrato_id ? (m.numero_fatura ? `Nº ${m.numero_fatura}` : m.contrato_numero ?? formatPlaca(m.placa)) : m.numero_os ? `avulsa · OS ${m.numero_os}` : "avulsa"}</span> <StatusBadge status={m.status_exibicao} />
              {m.final && <Badge variant="neutro">Final</Badge>}
            </DialogTitle>
            <DialogDescription>{m.empresa_apelido} · {m.cliente_fantasia}{m.obra_nome ? ` · ${m.obra_nome}` : ""} · {formatCompetencia(m.competencia.slice(0, 7), true)}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {item("Cliente", m.cliente_nome ?? m.cliente_fantasia)}
            {item("Obra", m.obra_nome)}
            {m.contrato_id
              ? item("Contrato", <Link className="underline" href={`/contratos/${m.contrato_id}`}>{m.contrato_numero ?? "Abrir contrato"}</Link>)
              : ed
                ? <label className="space-y-0.5"><span className="block text-xs text-muted-foreground">OS <span className="font-normal">(sem contrato)</span></span>
                    <Input className="h-8" maxLength={30} placeholder="Nº da OS" value={ajuste.os} onChange={(e) => setAjuste((a) => ({ ...a, os: e.target.value }))} /></label>
                : item("OS", m.numero_os ?? "Sem contrato (avulsa)")}
            {item("Período", m.contrato_id ? `${formatPeriodo(m.periodo_inicio, m.periodo_fim)} (${m.dias} dias)` : formatPeriodo(m.periodo_inicio, m.periodo_fim))}
            {m.contrato_id
              ? item(temPlacas(m) ? "Veículos" : "Veículo", temPlacas(m) ? m.placas!.map((p) => formatPlaca(p.placa)).join(", ") : `${formatPlaca(m.placa)}${m.veiculo_tipo ? ` · ${m.veiculo_tipo}` : ""}${m.proprietario === "locador" ? " · sublocado" : ""}`)
              : temItens(m) ? item("Serviço", `${m.itens!.length === 1 ? m.itens![0].descricao : `${m.itens!.length} itens`}${m.placa ? ` · ${formatPlaca(m.placa)}` : ""}`)
              : item("Serviço", `${m.descricao ?? ""}${m.placa ? ` · ${formatPlaca(m.placa)}${m.veiculo_tipo ? ` (${m.veiculo_tipo})` : ""}` : ""}`)}
            {m.contrato_id && item("Pagamento", m.dia_pagamento ? `Todo dia ${m.dia_pagamento} do mês seguinte` : `${m.prazo_pagamento_dias} dias`)}
          </div>
          <div className="rounded-md border">
            <Table>
              <TableBody>
                {/* vários itens: cada um com quantidade × valor; a fatura soma (quantidade fixa em 1) */}
                {temItens(m) ? m.itens!.map((it, k) => (
                  <TableRow key={k}><TableCell>{it.descricao}{it.placa && <span className="font-mono"> · {formatPlaca(it.placa)}</span>}
                    <span className="block text-xs text-muted-foreground">{it.periodo_inicio && it.periodo_fim ? `${formatPeriodo(it.periodo_inicio, it.periodo_fim)} · ` : ""}{formatQuantidadeAvulsa(it.quantidade, it.unidade)} × <Moeda valor={it.valor_unitario} /></span></TableCell>
                    <TableCell className="text-right"><Moeda valor={Math.round(it.quantidade * it.valor_unitario * 100) / 100} /></TableCell></TableRow>
                ))
                : temPlacas(m) ? m.placas!.map((p, k) => (
                  <TableRow key={p.veiculo_id}>
                    <TableCell><span className="font-mono font-semibold">{formatPlaca(p.placa)}</span>{p.proprietario === "locador" && <Badge variant="info" className="ml-2 px-1.5 py-0 text-[10px]">Sub</Badge>}
                      <span className="block text-xs text-muted-foreground">{formatPeriodo(p.periodo_inicio, p.periodo_fim)} · <Moeda valor={p.valor_mensal} />{m.tipo_cobranca === "mensal" ? ` ÷ ${baseDias}` : ""} × {m.tipo_cobranca === "hora" ? "horas" : m.tipo_cobranca === "diaria" ? "diárias" : "dias"}
                        {p.valor_repasse_mensal != null && <> · repasse <Moeda valor={p.valor_repasse_mensal} /></>}</span></TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <InputNumero aria-label={`Dias da placa ${formatPlaca(p.placa)}`} className="h-8 w-16 text-right" value={ajuste.placas[k] ?? p.dias} disabled={!ed || m.status !== "a_faturar"}
                          onChange={(v) => setAjuste((a) => ({ ...a, placas: m.placas!.map((x, j) => (j === k ? Math.min(31, v ?? 0) : a.placas[j] ?? x.dias)) }))} />
                        <span className="w-28"><Moeda valor={valorPlaca(p, ajuste.placas[k] ?? p.dias)} /></span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
                : <TableRow><TableCell>{m.tipo_cobranca === "diaria" ? "Valor da diária (10 h)" : rotuloValorCobranca(m.tipo_cobranca)}</TableCell><TableCell className="text-right"><Moeda valor={m.valor_mensal} /></TableCell></TableRow>}
                {/* diária = 10 h; o que passar vira o item "Hora extra" dos acréscimos (10% da diária por hora) */}
                {m.tipo_cobranca === "diaria" && <TableRow><TableCell>Horas trabalhadas <span className="text-xs text-muted-foreground">(passou de 10 h por diária = hora extra, 10% da diária cada)</span></TableCell><TableCell className="text-right">
                  <InputNumero aria-label="Horas trabalhadas" className="ml-auto h-8 w-20 text-right" casas={1} value={horas} placeholder="h" disabled={!ed}
                    onChange={(v) => { setHoras(v); if (v != null) setAjuste((a) => ({ ...a, acrescimos: comHoraExtra(a.acrescimos, m.valor_mensal, a.dias, v) })); }} />
                </TableCell></TableRow>}
                {!temItens(m) && !temPlacas(m) && <TableRow><TableCell>{m.tipo_cobranca === "diaria" ? "Diárias" : m.tipo_cobranca === "hora" ? "Horas trabalhadas (hora × horas)" : m.tipo_cobranca === "avulsa" ? `Quantidade${m.unidade ? ` de ${UNIDADES_AVULSA[m.unidade as UnidadeAvulsa]?.toLowerCase() ?? m.unidade}` : ""} (unitário × quantidade)` : `Dias (mensal ÷ ${baseDias} × dias)`}</TableCell><TableCell className="text-right">
                  <InputNumero aria-label={m.tipo_cobranca === "hora" ? "Horas" : m.tipo_cobranca === "avulsa" ? "Quantidade" : "Dias"} className="ml-auto h-8 w-20 text-right" value={ajuste.dias} disabled={!ed || m.status !== "a_faturar"}
                    onChange={(v) => setAjuste((a) => ({ ...a, dias: Math.min(m.tipo_cobranca === "avulsa" ? 99_999 : 31, v ?? 0) }))} />
                </TableCell></TableRow>}
                <ListaItensFatura titulo="Acréscimos" nome="acréscimo" exemplo="Ex.: hora extra do operador, frete, pedágio…" itens={ajuste.acrescimos} total={acrescimos}
                  editavel={ed} onChange={(itens) => setAjuste((a) => ({ ...a, acrescimos: itens }))} />
                <ListaItensFatura titulo="Descontos" nome="desconto" exemplo="Ex.: dia parado por chuva, abatimento combinado…" itens={ajuste.descontos} total={descontos} negativo
                  opcaoDono={m.proprietario === "locador" || m.repasse_liquido != null || !!m.placas?.some((p) => p.proprietario === "locador")}
                  editavel={ed} onChange={(itens) => setAjuste((a) => ({ ...a, descontos: itens }))} />
              </TableBody>
              <TableFooter><TableRow><TableCell>Total da fatura</TableCell><TableCell className="text-right"><Moeda valor={total} /></TableCell></TableRow></TableFooter>
            </Table>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {item("Condição de pagamento", ed
              ? <SelectSimples aria-label="Condição de pagamento" className="h-8" value={ajuste.forma} opcoes={OPCOES_FORMA}
                  onChange={(v) => setAjuste((a) => ({ ...a, forma: (v as FormaFatura | null) ?? "boleto" }))} />
              : rotuloForma(m.forma_pagamento))}
            {item("NF", m.numero_nf)}
            {item("Emissão", formatData(m.data_emissao))}
            {item("Vencimento", formatData(m.data_vencimento))}
            {item("Recebido", <Moeda valor={m.valor_recebido} />)}
            {item("Saldo a receber", <Moeda valor={m.saldo} />)}
            {m.repasse_liquido != null && item("Repasse líquido / margem", <><Moeda valor={m.repasse_liquido} /> / <Moeda valor={m.margem} /></>)}
          </div>
          {m.observacoes && <div className="rounded-md bg-muted p-3 text-sm"><p className="text-xs text-muted-foreground">Observações</p>{m.observacoes}</div>}
          {anexos !== undefined && (podeEditar && m.status !== "cancelado"
            ? <div className="space-y-1"><p className="text-xs text-muted-foreground">Anexos (PDF ou fotos)</p>
                <CampoAnexo bucket="anexos" pasta="faturas" valor={anexos} onChange={(v) => void alterarAnexos(v)} multiplo rotulo="Anexar PDF ou foto" /></div>
            : anexos && <div className="space-y-1"><p className="text-xs text-muted-foreground">Anexos</p><LinkAnexo referencia={anexos} /></div>)}
          <HistoricoMedicao id={m.id} />
          <p className="text-xs text-muted-foreground">Valores salvos. Edições não salvas na grade não aparecem aqui nem no PDF.{m.status === "faturado" && " Dias só mudam enquanto a fatura está “a faturar”."}</p>
          {/* rodapé grudado embaixo: os botões ficam à vista sem rolar; quebram linha em vez de alargar a janela */}
          <DialogFooter className="sticky bottom-0 -mx-5 -mb-5 border-t bg-background px-5 py-3 sm:flex-wrap">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
            {ed && <Button variant="outline" disabled={!mudou || salvando} onClick={salvarAjuste}>{salvando ? <Loader2 className="animate-spin" /> : <Save />} Salvar ajustes</Button>}
            {podeEditar && m.status !== "cancelado" && !nota && (
              <Button variant="outline" disabled={emitindo || mudou} title={mudou ? "Salve os ajustes antes de emitir" : "Escreva a descrição do serviço e emita a NFS-e no Emissor Nacional"} onClick={() => void abrirEmissao()}>
                {emitindo ? <Loader2 className="animate-spin" /> : <FileText />} Emitir NF
              </Button>
            )}
            {/* nota já emitida: baixa da Receita (o sistema guarda só a chave) */}
            {nota && <>
              <Button variant="outline" disabled={!!baixando} title={`Chave ${nota.chave}${nota.ambiente === "homologacao" ? " (homologação)" : ""}`} onClick={() => baixarNota("pdf")}>
                {baixando === "pdf" ? <Loader2 className="animate-spin" /> : <FileDown />} Baixar NF (PDF)
              </Button>
              <Button variant="outline" disabled={!!baixando} title="XML da NFS-e" onClick={() => baixarNota("xml")}>
                {baixando === "xml" ? <Loader2 className="animate-spin" /> : <FileDown />} XML
              </Button>
              {podeCancelarNota && (
                <Button variant="outline" className="border-status-critico text-status-critico" disabled={cancelandoNota}
                  title="Cancela a NFS-e no Emissor Nacional (Receita)" onClick={() => setPedidoCanc({ codigo: "1", motivo: "" })}>
                  <Ban /> Cancelar NF
                </Button>
              )}
            </>}
            {podeEditar && <Button variant="outline" onClick={() => setVerEnvios(true)}><History /> Ver último envio</Button>}
            <Button disabled={gerando} title={mudou ? "Salve os ajustes antes: o PDF usa os valores salvos" : undefined}
              onClick={async () => { setGerando(true); try { await baixarFaturaPDF(m.id, baseDias); } finally { setGerando(false); } }}>
              {gerando ? <Loader2 className="animate-spin" /> : <FileDown />} Gerar fatura (PDF)
            </Button>
          </DialogFooter>
          {cancelada && !nota && (
            <p className="px-1 text-xs text-muted-foreground">
              NFS-e {cancelada.numero ?? ""} cancelada na Receita em {formatData(cancelada.em.slice(0, 10))}{cancelada.motivo && ` · motivo: ${cancelada.motivo}`}
            </p>
          )}
          <Dialog open={!!pedidoCanc} onOpenChange={(v) => { if (!v && !cancelandoNota) setPedidoCanc(null); }}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Cancelar NFS-e{m.numero_nf ? ` ${m.numero_nf}` : ""}</DialogTitle>
                <DialogDescription>
                  O pedido vai para a Receita (Emissor Nacional) e não tem volta: a nota fica cancelada lá.
                  {nota?.ambiente === "homologacao" ? " Esta nota é de homologação (teste)." : " Esta nota é de produção (vale de verdade)."}
                  {" "}Depois, a fatura fica sem NF e pode emitir uma nova. Se o prazo do município já passou, a Receita recusa e mostra o motivo.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="canc-codigo">Motivo</Label>
                  <SelectSimples id="canc-codigo" value={pedidoCanc?.codigo ?? "1"} onChange={(v) => setPedidoCanc((p) => p && { ...p, codigo: v ?? "1" })}
                    opcoes={[{ value: "1", label: "Erro na emissão" }, { value: "2", label: "Serviço não prestado" }, { value: "9", label: "Outros" }]} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="canc-motivo">Justificativa (15 a 255 caracteres)</Label>
                  <Textarea id="canc-motivo" rows={3} maxLength={255} autoFocus value={pedidoCanc?.motivo ?? ""}
                    placeholder="Ex.: valor da nota emitido errado, será emitida outra"
                    onChange={(e) => setPedidoCanc((p) => p && { ...p, motivo: e.target.value })} />
                  {(() => {
                    // a Receita exige no mínimo 15 caracteres: avisa quanto falta (senão o botão só fica apagado, sem explicação)
                    const n = pedidoCanc?.motivo.replace(/\s+/g, " ").trim().length ?? 0;
                    return (
                      <p className="text-xs text-muted-foreground">
                        {n < 15
                          ? <span className="font-medium text-status-critico">Faltam {15 - n} caractere(s) — a Receita exige pelo menos 15</span>
                          : `${n}/255`} · {m.cliente_fantasia} · <Moeda valor={m.valor_final} />
                      </p>
                    );
                  })()}
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={cancelandoNota} onClick={() => setPedidoCanc(null)}>Voltar</Button>
                <Button variant="destructive" disabled={cancelandoNota || (pedidoCanc?.motivo.replace(/s+/g, " ").trim().length ?? 0) < 15} onClick={() => void cancelarNota()}>
                  {cancelandoNota ? <Loader2 className="animate-spin" /> : <Ban />} Cancelar a NF na Receita
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <DialogoTentativasNFSe medicaoId={m.id} rotulo={m.contrato_id ? String(m.contrato_numero ?? formatPlaca(m.placa)) : `avulsa · ${m.cliente_fantasia}`} aberto={verEnvios} onOpenChange={setVerEnvios} />
          <Dialog open={!!descNota} onOpenChange={(v) => { if (!v && !emitindo) setDescNota(null); }}>
            <DialogContent tamanho="lg">
              <DialogHeader>
                <DialogTitle>Emitir NFS-e</DialogTitle>
                <DialogDescription>
                  Escreva a descrição do serviço exatamente como deve sair na nota: obra, CNO, endereço, vencimento, PIX…
                  {descNota?.origem === "cliente" && " Veio preenchida com a última descrição usada para este cliente."}
                  {descNota?.origem === "fatura" && " Veio preenchida com o que você escreveu da última vez para esta fatura."}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="nfse-tipo">Tipo de nota</Label>
                <SelectSimples id="nfse-tipo" value={descNota?.tipo ?? "locacao"} onChange={(v) => mudarTipoNota((v as TipoNota | null) ?? "locacao")}
                  opcoes={[{ value: "locacao", label: "Locação" },
                    ...(descNota?.mo ? [{ value: "mao_de_obra", label: `Mão de obra (ISS ${descNota.mo.aliquota.toLocaleString("pt-BR")}%)` }] : [])]} />
                {!descNota?.mo && <p className="text-xs text-muted-foreground">Nota de mão de obra disponível depois da atualização do banco (migration 0099).</p>}
              </div>
              {descNota?.tipo === "mao_de_obra" && descNota.mo && (() => {
                const { aliquota, configurado, regime } = descNota.mo;
                const iss = Math.round(m.valor_final * aliquota) / 100;
                return (
                  <div className="space-y-2 rounded-md border p-3 text-sm">
                    {!configurado && <p className="font-medium text-status-critico">Cadastre o código do serviço de mão de obra da empresa em Cadastros → Empresas antes de emitir.</p>}
                    <p>ISS {aliquota.toLocaleString("pt-BR")}% sobre <Moeda valor={m.valor_final} /> = <span className="font-semibold"><Moeda valor={iss} /></span></p>
                    {regime !== "mei" && (
                      <label className="flex items-center gap-2">
                        <Checkbox checked={descNota.issRetido} onCheckedChange={(v) => setDescNota((d) => d && { ...d, issRetido: v === true })} />
                        ISS retido pelo cliente (ele desconta e paga o ISS à prefeitura)
                      </label>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {descNota.issRetido
                        ? <>Valor líquido da nota: <Moeda valor={Math.round((m.valor_final - iss) * 100) / 100} />. A fatura no sistema continua com o valor cheio.</>
                        : regime === "normal" ? "ISS não retido: a empresa paga o ISS na guia da prefeitura."
                        : "Sem retenção, no Simples o ISS é pago no DAS e a Receita não deixa a alíquota sair na nota."}
                    </p>
                  </div>
                );
              })()}
              <div className="space-y-1.5">
                <Label htmlFor="nfse-descricao">Descrição do serviço</Label>
                <Textarea id="nfse-descricao" rows={9} maxLength={2000} value={descNota?.texto ?? ""} autoFocus
                  onChange={(e) => setDescNota((d) => d && { ...d, texto: e.target.value })} />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{(descNota?.texto.length ?? 0)}/2000 caracteres · {m.cliente_fantasia} · <Moeda valor={m.valor_final} /></span>
                  <span className="flex gap-1">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setDescNota((d) => d && { ...d, texto: d.tipo === "mao_de_obra" ? d.sugestaoMaoObra : d.sugestao })}>Usar dados da fatura</Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setDescNota((d) => d && { ...d, texto: "" })}>Limpar</Button>
                  </span>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={emitindo} onClick={() => setDescNota(null)}>Cancelar</Button>
                <Button disabled={emitindo || !descNota?.texto.trim() || (descNota.tipo === "mao_de_obra" && !descNota.mo?.configurado)}
                  onClick={() => descNota && void emitirNota(descNota)}>
                  {emitindo ? <Loader2 className="animate-spin" /> : <FileText />} Emitir NF{descNota?.tipo === "mao_de_obra" ? " de mão de obra" : " de locação"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>}
      </DialogContent>
    </Dialog>
  );
}

function DialogoGerar({ aberto, onOpenChange, competenciaInicial, onGerado }: {
  aberto: boolean; onOpenChange: (v: boolean) => void; competenciaInicial: string; onGerado: (comp: string) => void;
}) {
  const [comp, setComp] = React.useState(competenciaInicial);
  const [previa, setPrevia] = React.useState<LinhaPrevia[] | null>(null);
  const [carregando, setCarregando] = React.useState(false);
  React.useEffect(() => { if (aberto) { setComp(competenciaInicial); setPrevia(null); } }, [aberto, competenciaInicial]);

  const carregar = async () => {
    setCarregando(true);
    const r = await previaMedicoes(comp);
    setCarregando(false);
    if (r.ok) setPrevia(r.dados);
    else toast.error(r.erro);
  };
  const confirmar = async () => {
    setCarregando(true);
    const r = await gerarMedicoes(comp);
    setCarregando(false);
    if (!r.ok) return toast.error(r.erro);
    toast.success(`${r.dados.geradas} fatura(s) gerada(s) em ${formatCompetencia(comp)}`);
    onOpenChange(false);
    onGerado(comp);
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent tamanho="xl">
        <DialogHeader>
          <DialogTitle>Gerar faturas do período</DialogTitle>
          <DialogDescription>
            Cria faturas “a faturar” para todos os contratos vigentes que ainda não têm fatura no período. Corte dia 01: 01 ao fim do mês; corte dia 21: 21 do mês anterior a 20 do mês escolhido.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="gerar-comp">Competência</Label>
            <Input id="gerar-comp" type="month" className="w-44" value={comp} onChange={(e) => { setComp(e.target.value); setPrevia(null); }} />
          </div>
          <Button variant="outline" onClick={carregar} disabled={carregando || !comp}>{carregando && !previa ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Ver prévia</Button>
        </div>
        {previa && (
          previa.length === 0 ? (
            <p className="rounded-md bg-muted p-4 text-sm">Nenhuma fatura a gerar em {formatCompetencia(comp)} — todos os contratos vigentes já têm fatura neste período.</p>
          ) : (
            <div className="max-h-[50vh] overflow-auto rounded-md border">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Placa</TableHead><TableHead>Empresa</TableHead><TableHead>Cliente / obra</TableHead><TableHead>Período</TableHead>
                  <TableHead className="text-right">Dias</TableHead><TableHead className="text-right">Mensal</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Repasse bruto</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {previa.map((l) => (
                    <TableRow key={l.contrato_id}>
                      <TableCell className="font-mono font-semibold">{formatPlaca(l.placa)}</TableCell>
                      <TableCell>{l.empresa}</TableCell>
                      <TableCell>{l.cliente}{l.obra && <span className="text-xs text-muted-foreground"> · {l.obra}</span>}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{formatPeriodo(l.periodo_inicio, l.periodo_fim)}</TableCell>
                      <TableCell className={cn("num text-right", l.dias !== 30 && "font-semibold text-status-alerta")}>{l.dias}</TableCell>
                      <TableCell className="text-right"><Moeda valor={l.valor_mensal} /></TableCell>
                      <TableCell className="text-right font-semibold"><Moeda valor={l.valor_final} /></TableCell>
                      <TableCell className="text-right"><Moeda valor={l.valor_repasse_bruto} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter><TableRow>
                  <TableCell colSpan={6}>{previa.length} faturas</TableCell>
                  <TableCell className="text-right"><Moeda valor={somar(previa.map((l) => l.valor_final))} /></TableCell>
                  <TableCell className="text-right"><Moeda valor={somar(previa.map((l) => l.valor_repasse_bruto ?? 0))} /></TableCell>
                </TableRow></TableFooter>
              </Table>
            </div>
          )
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button disabled={!previa?.length || carregando} onClick={confirmar}>{carregando && previa ? <Loader2 className="animate-spin" /> : <Wand2 />} Gerar {previa?.length ?? ""} faturas</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoFaturar({ aberto, onOpenChange, selecionados, alteracoesPendentes, salvarAntes, valorDe, onFeito }: {
  aberto: boolean; onOpenChange: (v: boolean) => void; selecionados: LinhaMedicao[]; alteracoesPendentes: boolean;
  salvarAntes: () => Promise<boolean>; valorDe: (m: LinhaMedicao) => number; onFeito: () => void;
}) {
  const [emissao, setEmissao] = React.useState(hojeSP());
  const aFaturar = selecionados.filter((s) => s.status === "a_faturar");
  const semNF = aFaturar.filter((s) => !s.numero_nf).length;
  const semValor = aFaturar.filter((s) => valorDe(s) <= 0).length;
  return (
    <Confirmar aberto={aberto} onOpenChange={onOpenChange} titulo={`Faturar ${aFaturar.length} fatura(s)`} rotulo="Marcar como faturado"
      descricao={<div className="space-y-2">
        <p>As faturas sem data de emissão receberão a data abaixo; o vencimento é calculado pelo prazo de cada contrato.</p>
        {alteracoesPendentes && <p>O que foi digitado na grade será salvo antes de faturar.</p>}
        {semValor > 0 && <p className="font-semibold text-status-alerta">{semValor === 1 && aFaturar.length === 1 ? "A fatura está" : `${semValor} fatura(s) estão`} com valor R$ 0,00.</p>}
        {semNF > 0 && <p className="text-status-alerta">{semNF} sem número de NF.</p>}
        {aFaturar.length < selecionados.length && <p>{selecionados.length - aFaturar.length} já faturada(s) serão ignoradas.</p>}
      </div>}
      onConfirmar={async () => {
        if (alteracoesPendentes && !(await salvarAntes())) throw new Error("Não foi possível salvar as alterações");
        const r = await faturarMedicoes(aFaturar.map((s) => s.id), emissao);
        if (!r.ok) { toast.error(r.erro); throw new Error(r.erro); }
        toast.success(`${r.dados.faturadas} fatura(s) marcada(s) como faturada(s)`);
        onFeito();
      }}>
      <div className="space-y-1.5">
        <Label htmlFor="emissao-padrao">Data de emissão padrão</Label>
        <Input id="emissao-padrao" type="date" value={emissao} onChange={(e) => setEmissao(e.target.value)} />
      </div>
    </Confirmar>
  );
}

import React from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth, exigirSessao } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";
import { podeEscrever, podeLer } from "@/lib/permissoes";
import { lerParams } from "@/lib/consulta";
import { getConfig } from "@/lib/config";
import { hojeSP } from "@/lib/calculos";
import { CarregandoPagina } from "@/components/app/carregando";
import { useAsyncPage } from "@/lib/use-async-page";
import { ReceberCliente, type LinhaReceber, type ContatoCobranca } from "./client";
import type { Boleto } from "./actions";
import { emiteBoleto } from "@/lib/schemas/cadastros";

export default function ReceberPage() {
  const { sessao } = useAuth();
  const [searchParams] = useSearchParams();

  const { data, loading } = useAsyncPage(async () => {
    const s = await exigirSessao("receber");
    const p = lerParams(searchParams, { ordem: "data_vencimento" });
    const supabase = createClient();
    const cfg = await getConfig();
    const hoje = hojeSP();

    let q = supabase.from("medicoes_v").select(`id, empresa_id, empresa_apelido, cliente_id, cliente_fantasia, obra_id, obra_nome, contrato_id, contrato_numero, placa, periodo_inicio, periodo_fim,
      numero_nf, data_emissao, data_vencimento, valor_final, valor_recebido, saldo, status, status_exibicao, dias_atraso, data_ultimo_recebimento`, { count: "exact" });
    if (s.empresaId) q = q.eq("empresa_id", s.empresaId);
    const status = p.get("status") ?? "abertos";
    if (status === "abertos") q = q.in("status", ["faturado", "recebido_parcial"]);
    else if (status === "vencido") q = q.eq("status_exibicao", "vencido");
    else if (status === "a_vencer") q = q.in("status", ["faturado", "recebido_parcial"]).gte("data_vencimento", hoje);
    else if (status === "todos") q = q.in("status", ["faturado", "recebido_parcial", "recebido"]);
    else q = q.eq("status", status as "recebido");
    const faixa = p.get("faixa");
    if (faixa) {
      const desde = (d: number) => new Date(Date.parse(hoje) - d * 86400000).toISOString().slice(0, 10);
      const faixas: Record<string, [number, number | null]> = { "1-30": [1, 30], "31-60": [31, 60], "61-90": [61, 90], "90+": [91, null] };
      if (faixa === "a_vencer") q = q.gte("data_vencimento", hoje);
      else if (faixas[faixa]) {
        const [a, b] = faixas[faixa];
        q = q.lte("data_vencimento", desde(a));
        if (b) q = q.gte("data_vencimento", desde(b));
      }
    }
    if (p.get("cliente")) q = q.eq("cliente_id", p.get("cliente")!);
    if (p.get("id")) q = q.eq("id", p.get("id")!);
    // mês de faturamento = mês da emissão da NF (AAAA-MM)
    const mesFat = p.get("mes_fat");
    if (mesFat && /^\d{4}-\d{2}$/.test(mesFat)) {
      const [a, m] = mesFat.split("-").map(Number);
      const prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
      q = q.gte("data_emissao", `${mesFat}-01`).lt("data_emissao", `${prox}-01`);
    }
    // período de faturamento: emissão de uma data até outra (as duas inclusas)
    if (p.get("fat_de")) q = q.gte("data_emissao", p.get("fat_de")!);
    if (p.get("fat_ate")) q = q.lte("data_emissao", p.get("fat_ate")!);
    // nº da fatura: NF, nº do contrato (ex.: TD-013/26, o que sai no cabeçalho do PDF) ou nº da OS da avulsa
    const nf = p.get("nf")?.trim().replace(/[^\w\-/]/g, "");
    if (nf) q = q.or(`numero_nf.ilike.%${nf}%,contrato_numero.ilike.%${nf}%,numero_os.ilike.%${nf}%`);
    // sem contrato = fatura avulsa (contrato_id nulo)
    if (p.get("contrato") === "com") q = q.not("contrato_id", "is", null);
    else if (p.get("contrato") === "sem") q = q.is("contrato_id", null);
    if (p.get("venc_de")) q = q.gte("data_vencimento", p.get("venc_de")!);
    if (p.get("venc_ate")) q = q.lte("data_vencimento", p.get("venc_ate")!);
    if (p.q) q = q.or(`placa.ilike.%${p.q.toUpperCase().replace(/[^A-Z0-9]/g, "")}%,numero_nf.ilike.%${p.q.replace(/[^\w]/g, "")}%`);
    const ordem = ["data_vencimento", "valor_final", "saldo", "data_emissao", "cliente_fantasia"].includes(p.ordem!) ? p.ordem! : "data_vencimento";

    let qa = supabase.from("vw_aging_receber").select("faixa, saldo");
    if (s.empresaId) qa = qa.eq("empresa_id", s.empresaId);

    const [{ data: linhas, count }, { data: aging }, { data: clientes }, { data: contas }] = await Promise.all([
      q.order(ordem, { ascending: !p.desc, nullsFirst: false }).range(p.de, p.ate),
      qa,
      supabase.from("clientes").select("id, razao_social, nome_fantasia").eq("ativo", true).order("nome_fantasia"),
      // "*": continua funcionando antes da migration 0078 (colunas do Itaú) estar aplicada
      supabase.from("contas_bancarias").select("*").eq("ativo", true).order("apelido"),
    ]);
    const ids = [...new Set((linhas ?? []).map((m) => m.cliente_id!))];
    const medicoes = (linhas ?? []).map((m) => m.id!);
    const veRepasse = podeLer(s, "repasses");
    const [{ data: contatos }, { data: boletos }, { data: repasses }] = await Promise.all([
      ids.length
        ? supabase.from("contatos").select("cliente_id, obra_id, nome, email, whatsapp").in("cliente_id", ids).eq("recebe_fatura", true)
        : Promise.resolve({ data: [] }),
      medicoes.length
        ? supabase.from("boletos").select("*")
          .in("medicao_id", medicoes).in("status", ["emitido", "pago"]).order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      // repasse ao locador (um por placa sublocada): mostra quanto da fatura fica de fato no caixa
      veRepasse && medicoes.length
        ? supabase.from("repasses").select("medicao_id, valor_liquido, status").in("medicao_id", medicoes).neq("status", "cancelado")
        : Promise.resolve({ data: [] as { medicao_id: string; valor_liquido: number; status: string }[] }),
    ]);
    const repasseDe = new Map<string, { valor: number; pago: number }>();
    for (const r of repasses ?? []) {
      const a = repasseDe.get(r.medicao_id) ?? { valor: 0, pago: 0 };
      a.valor += Number(r.valor_liquido);
      if (r.status === "pago") a.pago += Number(r.valor_liquido);
      repasseDe.set(r.medicao_id, a);
    }
    // o mais recente por medição (em aberto tem prioridade) e todos os em aberto (parcelas), por vencimento
    const boletoDe = new Map<string, Boleto>();
    const abertosDe = new Map<string, Boleto[]>();
    for (const b of (boletos ?? []) as unknown as Boleto[]) {
      const atual = boletoDe.get(b.medicao_id);
      if (!atual || (atual.status !== "emitido" && b.status === "emitido") || (atual.status === "emitido" && b.status === "emitido" && b.data_vencimento < atual.data_vencimento)) boletoDe.set(b.medicao_id, b);
      if (b.status === "emitido") abertosDe.set(b.medicao_id, [...(abertosDe.get(b.medicao_id) ?? []), b]);
    }
    for (const l of abertosDe.values()) l.sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento));

    const resumo: Record<string, number> = { a_vencer: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
    for (const a of aging ?? []) resumo[a.faixa!] = (resumo[a.faixa!] ?? 0) + Number(a.saldo);

    return {
      linhas: ((linhas ?? []) as LinhaReceber[]).map((m) => ({ ...m, boleto: boletoDe.get(m.id) ?? null, boletos: abertosDe.get(m.id) ?? [], repasse: repasseDe.get(m.id) ?? null })),
      veRepasse,
      total: count ?? 0,
      pagina: p.pagina,
      tamanho: p.tamanho,
      aging: resumo,
      clientes: (clientes ?? []).map((c) => ({ value: c.id, label: c.nome_fantasia ?? c.razao_social })),
      contas: (contas ?? []).map((c) => ({ value: c.id, label: c.apelido, empresa_id: c.empresa_id, boleto: emiteBoleto(c), banco: c.banco, pix: c.banco === "Sicredi" || !!c.pix_chave,
        encargos: { multa_pct: c.boleto_multa_pct, juros: c.boleto_juros, juros_tipo: c.boleto_juros_tipo, apos_vencimento: c.boleto_apos_vencimento, dias_apos_vencimento: c.boleto_dias_apos_vencimento } })),
      contatos: (contatos ?? []) as ContatoCobranca[],
      templates: { email: cfg.template_cobranca_email, whatsapp: cfg.template_cobranca_whatsapp },
      podeEditar: podeEscrever(s, "receber"),
      soAvulsas: s.soFaturasAvulsas,
      // janela da fatura (Ver fatura): edita só quem pode mexer no Faturamento; base de dias do proporcional igual ao Faturamento
      podeEditarFatura: podeEscrever(s, "medicoes"),
      baseDias: Number(cfg.base_dias_mes) || 30,
    };
  }, [searchParams, sessao?.empresaId]);

  if (loading || !data) return <CarregandoPagina />;
  return <ReceberCliente {...data} />;
}

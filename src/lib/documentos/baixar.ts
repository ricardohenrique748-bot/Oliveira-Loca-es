"use client";
/** Busca no banco o que cada documento precisa e baixa o PDF. */
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { montarContrato, type DadosContrato } from "./contrato";
import { montarFatura, type DadosFatura } from "./fatura";
import { montarProposta, type DadosProposta, type EmpresaDoc } from "./proposta";
import { baixarDocumentoPDF, documentoPDFBase64 } from "./pdf";
import { montarReciboDescontos, montarReciboRepasse, type DadosReciboRepasse } from "./recibo-repasse";
export type { ItemRecibo } from "./recibo-repasse";
import { hojeSP } from "@/lib/calculos";
import type { PlacaFatura } from "@/lib/schemas/operacao";

const EMPRESA = "razao_social, cnpj, endereco, cidade, uf, contato_nome, telefone, email, dados_bancarios_fatura";
const CLIENTE = "razao_social, nome_fantasia, cnpj, endereco, cidade, uf, email, cep";

async function gerar(montar: () => Promise<Parameters<typeof baixarDocumentoPDF>[0] | null>) {
  try {
    const d = await montar();
    if (!d) return void toast.error("Registro não encontrado");
    await baixarDocumentoPDF(d);
  } catch (e) {
    console.error(e);
    // mostra o motivo: sem ele não dá para saber se foi o banco (consulta) ou o desenho do PDF
    const motivo = e instanceof Error ? e.message : (e as { message?: string })?.message;
    toast.error(`Não foi possível gerar o PDF${motivo ? `: ${motivo}` : ""}`);
  }
}

export function baixarPropostaPDF(id: string) {
  return gerar(async () => {
    const { data: p, error } = await createClient().from("propostas")
      .select(`numero, created_at, modelo_documento, modalidade, tipo_cobranca, valor, quantidade, franquia, km_livre, jornada, equipamento, contato_cliente,
        local_operacao, data_inicio_prevista, periodo_minimo, validade, prazo_pagamento_dias, dia_corte_inicio, valor_mobilizacao,
        valor_desmobilizacao, multa_rescisao_pct, condicoes,
        empresas(${EMPRESA}), clientes(${CLIENTE}), obras(nome), veiculos(placa, tipo, marca, modelo, ano)`)
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!p?.empresas || !p.clientes) return null;
    // outros caminhões da proposta (consulta à parte: sem a migration 0085 o PDF sai só com o principal)
    const { data: outras } = await createClient().from("proposta_placas")
      .select("valor, veiculos(placa, tipo, marca, modelo, ano)").eq("proposta_id", id).order("ordem").order("created_at");
    const dados: DadosProposta = {
      ...p,
      modelo_documento: p.modelo_documento as DadosProposta["modelo_documento"], modalidade: p.modalidade as DadosProposta["modalidade"],
      tipo_cobranca: p.tipo_cobranca as DadosProposta["tipo_cobranca"], valor: Number(p.valor),
      valor_mobilizacao: p.valor_mobilizacao == null ? null : Number(p.valor_mobilizacao),
      valor_desmobilizacao: p.valor_desmobilizacao == null ? null : Number(p.valor_desmobilizacao),
      multa_rescisao_pct: Number(p.multa_rescisao_pct),
      empresa: p.empresas, cliente: p.clientes, obra: p.obras?.nome ?? null, veiculo: p.veiculos ?? null,
      outras_placas: (outras ?? []).filter((o) => o.veiculos).map((o) => ({ veiculo: o.veiculos!, valor: Number(o.valor) })),
    };
    return montarProposta(dados);
  });
}

export function baixarContratoPDF(id: string) {
  return gerar(() => documentoContrato(id));
}

/** PDF do contrato em base64, para mandar à Clicksign */
export async function contratoPDFBase64(id: string): Promise<string> {
  const d = await documentoContrato(id);
  if (!d) throw new Error("Contrato sem empresa, cliente ou veículo");
  return documentoPDFBase64(d);
}

async function documentoContrato(id: string) {
  const { data: c, error } = await createClient().from("contratos")
    .select(`numero, tipo_cobranca, valor_mensal, dia_corte_inicio, prazo_pagamento_dias, dia_pagamento, data_inicio, data_fim,
      empresas(${EMPRESA}), clientes(${CLIENTE}), obras(nome),
      veiculos(placa, marca, modelo, ano, chassi, cor, km_atual, horimetro_atual, proprietario)`)
    .eq("id", id).maybeSingle();
  if (error) throw error;
  if (!c?.empresas || !c.clientes || !c.veiculos) return null;
  // quantidade informativa (consulta à parte: sem a migration 0086 o PDF sai sem ela)
  const { data: qtd } = await createClient().from("contratos").select("quantidade").eq("id", id).maybeSingle();
  // outras placas do contrato (consulta à parte: sem a migration 0071 o PDF sai só com a principal)
  const { data: outras } = await createClient().from("contrato_placas")
    .select("valor_mensal, ordem, created_at, veiculos(placa, marca, modelo, ano, chassi, cor)").eq("contrato_id", id).order("ordem").order("created_at");
  const dados: DadosContrato = {
    outros_veiculos: (outras ?? []).filter((o) => o.veiculos).map((o) => ({ ...o.veiculos!, valor_mensal: Number(o.valor_mensal) })),
    ...c,
    tipo_cobranca: c.tipo_cobranca as DadosContrato["tipo_cobranca"], valor_mensal: Number(c.valor_mensal), quantidade: qtd?.quantidade ?? null,
    empresa: c.empresas, cliente: c.clientes, obra: c.obras?.nome ?? null,
    veiculo: { ...c.veiculos, km_atual: Number(c.veiculos.km_atual), horimetro_atual: Number(c.veiculos.horimetro_atual) },
  };
  return montarContrato(dados);
}

export function baixarFaturaPDF(id: string, baseDias: number) {
  return gerar(async () => {
    const { data: m, error } = await createClient().from("medicoes")
      .select(`cliente_id, periodo_inicio, periodo_fim, dias, valor_mensal, valor_base, acrescimos, descontos, valor_final, numero_nf, data_emissao,
        data_vencimento, forma_pagamento, acrescimos_itens, descontos_itens, observacoes, descricao, unidade, itens, numero_os, numero_fatura,
        empresas(${EMPRESA}), clientes(${CLIENTE}), veiculos(placa, tipo), contratos(numero, cliente_id, tipo_cobranca, clientes(${CLIENTE}), obras(nome), veiculos(placa, tipo))`)
      .eq("id", id).maybeSingle();
    if (error) throw error;
    // sem contrato (fatura avulsa): o cliente vem da própria fatura e não há veículo
    const c = m?.contratos;
    const cliente = c?.clientes ?? m?.clientes;
    if (!m?.empresas || !cliente || (c && !c.veiculos)) return null;
    // sem obra no contrato (ou fatura avulsa): usa a obra do cliente, se ele tiver só uma ativa
    let obra = c?.obras?.nome ?? null;
    const clienteId = c?.cliente_id ?? m.cliente_id;
    if (!obra && clienteId) {
      const { data: obras } = await createClient().from("obras").select("nome")
        .eq("cliente_id", clienteId).eq("ativo", true).limit(2);
      if (obras?.length === 1) obra = obras[0].nome;
    }
    // placas da fatura de contrato com várias (consulta à parte: sem a migration 0071 sai como antes)
    const { data: comPlacas } = c ? await createClient().from("medicoes").select("placas").eq("id", id).maybeSingle() : { data: null };
    const dados: DadosFatura = {
      ...m,
      placas: ((comPlacas?.placas ?? []) as unknown as PlacaFatura[]).map((p) => ({ ...p, valor_mensal: Number(p.valor_mensal), dias: Number(p.dias) })),
      valor_mensal: Number(m.valor_mensal), valor_base: Number(m.valor_base), acrescimos: Number(m.acrescimos),
      descontos: Number(m.descontos), valor_final: Number(m.valor_final),
      forma_pagamento: m.forma_pagamento as DadosFatura["forma_pagamento"],
      acrescimos_itens: ((m.acrescimos_itens ?? []) as DadosFatura["acrescimos_itens"]).map((a) => ({ descricao: a.descricao, valor: Number(a.valor) })),
      descontos_itens: ((m.descontos_itens ?? []) as DadosFatura["descontos_itens"]).map((a) => ({ descricao: a.descricao, valor: Number(a.valor) })),
      itens: (m.itens ?? []) as unknown as DadosFatura["itens"],
      contrato_numero: c?.numero == null ? null : String(c.numero), tipo_cobranca: (c?.tipo_cobranca ?? "avulsa") as DadosFatura["tipo_cobranca"], base_dias: baseDias,
      placa: (c?.veiculos ?? m.veiculos)?.placa ?? null, veiculo_tipo: (c?.veiculos ?? m.veiculos)?.tipo ?? null, obra,
      empresa: m.empresas, cliente,
    };
    return montarFatura(dados);
  });
}

/**
 * Recibo para o locador assinar: os repasses escolhidos (mesma placa), com os abatimentos de cada um.
 * Descontos salvos no repasse já vêm nos abatimentos; acréscimos salvos saem como linhas "(+)".
 */
export type DespesaADescontar = { placa: string; descricao: string; data: string | null; valor: number };

/**
 * Despesas "descontar do locador" das placas que ainda não saíram de nenhum repasse pago nem dos repasses
 * `ids` (os do recibo/extrato). O desconto em cada repasse vai só até o valor dele; o que não coube
 * fica aqui e é descontado no próximo repasse da placa.
 */
export async function despesasADescontar(veiculoIds: string[], ids: string[]): Promise<DespesaADescontar[]> {
  const veics = [...new Set(veiculoIds.filter(Boolean))];
  if (!veics.length) return [];
  const supabase = createClient();
  const [{ data: contas, error: e1 }, { data: reps, error: e2 }] = await Promise.all([
    supabase.from("contas_pagar_v").select("id, placa, descricao, vencimento, valor, valor_locador")
      .in("veiculo_id", veics).eq("descontar_locador", true).order("vencimento"),
    supabase.from("repasses").select("id").in("veiculo_id", veics).eq("status", "pago"),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const contam = [...new Set([...(reps ?? []).map((r) => r.id), ...ids])];
  const contaIds = (contas ?? []).map((c) => c.id!).filter(Boolean);
  const { data: abats, error: e3 } = contam.length && contaIds.length
    ? await supabase.from("repasse_abatimentos").select("conta_pagar_id, valor").in("repasse_id", contam).in("conta_pagar_id", contaIds)
    : { data: [], error: null };
  if (e3) throw e3;
  const abatido = new Map<string, number>();
  for (const a of abats ?? []) if (a.conta_pagar_id) abatido.set(a.conta_pagar_id, (abatido.get(a.conta_pagar_id) ?? 0) + Number(a.valor));
  // só as despesas marcadas nestes repasses (escolha gravada ao pagar); sem escolha gravada, todas da placa
  const { data: escolhas, error: e4 } = ids.length
    ? await supabase.from("repasse_descontos_escolha" as never).select("conta_pagar_id").in("repasse_id", ids).eq("incluir", true)
    : { data: [], error: null };
  if (e4) throw e4;
  const marcadas = new Set(((escolhas ?? []) as unknown as { conta_pagar_id: string }[]).map((x) => x.conta_pagar_id));
  return (contas ?? [])
    .filter((c) => !marcadas.size || marcadas.has(c.id!))
    .map((c) => ({ placa: c.placa ?? "", descricao: c.descricao ?? "Despesa", data: c.vencimento,
      valor: Math.round((Number(c.valor_locador ?? c.valor ?? 0) - (abatido.get(c.id!) ?? 0)) * 100) / 100 }))
    .filter((x) => x.valor > 0.004);
}

export function baixarReciboRepassePDF(ids: string[]) {
  return gerar(async () => {
    const supabase = createClient();
    const { data: rs, error } = await supabase.from("repasses_v")
      .select("id, placa, veiculo_id, locador_id, empresa_id, periodo_inicio, periodo_fim, dias, dias_placa, valor_bruto, valor_liquido").in("id", ids);
    if (error) throw error;
    const [r0] = rs ?? [];
    if (!r0?.locador_id || !r0.empresa_id) return null;
    // um recibo é de um locador só (pode ter várias placas e várias empresas pagadoras)
    if ((rs ?? []).some((r) => r.locador_id !== r0.locador_id)) throw new Error("Os repasses escolhidos são de parceiros diferentes: gere um recibo para cada parceiro.");
    const empresaIds = [...new Set((rs ?? []).map((r) => r.empresa_id).filter((x): x is string => !!x))];
    const [loc, emp, abat, aj, pendentes] = await Promise.all([
      supabase.from("locadores").select("nome, cpf_cnpj, chave_pix, tipo_chave_pix, banco, nome_titular_pix").eq("id", r0.locador_id).maybeSingle(),
      supabase.from("empresas").select(`id, ${EMPRESA}`).in("id", empresaIds),
      supabase.from("repasse_abatimentos").select("repasse_id, descricao, valor").in("repasse_id", ids),
      supabase.from("repasse_ajustes").select("repasse_id, descricao, valor").eq("tipo", "acrescimo").in("repasse_id", ids).order("ordem"),
      despesasADescontar((rs ?? []).map((r) => r.veiculo_id ?? ""), ids),
    ]);
    for (const x of [loc, emp, abat, aj]) if (x.error) throw x.error;
    const empresas = (emp.data ?? []) as unknown as (EmpresaDoc & { id: string })[];
    const empresaDe = (id: string | null) => empresas.find((e) => e.id === id);
    if (!loc.data || !empresaDe(r0.empresa_id)) return null;
    const acrescimos = aj.data ?? [];
    const acrescimosDe = (id: string) => acrescimos.filter((a) => a.repasse_id === id).map((a) => ({ descricao: a.descricao, valor: Number(a.valor) }));
    const dados: DadosReciboRepasse = {
      placa: r0.placa ?? "", empresa: empresaDe(r0.empresa_id)!, locador: loc.data as DadosReciboRepasse["locador"], data: hojeSP(),
      repasses: (rs ?? []).map((r) => ({
        placa: r.placa ?? "", empresa: empresaDe(r.empresa_id) ?? empresaDe(r0.empresa_id)!,
        // o líquido gravado já soma os acréscimos; o recibo os mostra como linhas "(+)" do próprio repasse
        periodo_inicio: r.periodo_inicio!, periodo_fim: r.periodo_fim!, dias: r.dias_placa ?? r.dias, valor_bruto: r.valor_bruto ?? 0,
        valor_liquido: Math.round(((r.valor_liquido ?? 0) - acrescimosDe(r.id!).reduce((s, a) => s + a.valor, 0)) * 100) / 100,
        acrescimos: acrescimosDe(r.id!),
        abatimentos: (abat.data ?? []).filter((a) => a.repasse_id === r.id).map((a) => ({ descricao: a.descricao, valor: a.valor })),
      })),
      pendentes,
    };
    return montarReciboRepasse(dados);
  });
}

/** Recibo das despesas "descontar do locador" de uma placa sem fatura (mesmo modelo do recibo de repasse). */
export function baixarReciboDescontosPDF(contaIds: string[], ajustes?: DadosReciboRepasse["ajustes"]) {
  return gerar(async () => {
    const supabase = createClient();
    const { data: cs, error } = await supabase.from("contas_pagar_v")
      .select("id, placa, veiculo_id, empresa_id, descricao, vencimento, valor, valor_locador, valor_abatido").in("id", contaIds);
    if (error) throw error;
    const [c0] = cs ?? [];
    if (!c0?.veiculo_id || !c0.empresa_id) return null;
    const { data: v, error: ev } = await supabase.from("veiculos").select("locador_id").eq("id", c0.veiculo_id).maybeSingle();
    if (ev) throw ev;
    if (!v?.locador_id) return null;
    const [loc, emp] = await Promise.all([
      supabase.from("locadores").select("nome, cpf_cnpj, chave_pix, tipo_chave_pix, banco, nome_titular_pix").eq("id", v.locador_id).maybeSingle(),
      supabase.from("empresas").select(EMPRESA).eq("id", c0.empresa_id).maybeSingle(),
    ]);
    for (const x of [loc, emp]) if (x.error) throw x.error;
    if (!loc.data || !emp.data) return null;
    return montarReciboDescontos({
      placa: c0.placa ?? "", empresa: emp.data, locador: loc.data as DadosReciboRepasse["locador"], data: hojeSP(), ajustes,
      descontos: (cs ?? []).map((c) => ({ descricao: c.descricao ?? "Despesa", data: c.vencimento,
        valor: Math.round(((c.valor_locador ?? c.valor ?? 0) - (c.valor_abatido ?? 0)) * 100) / 100 })).filter((x) => x.valor > 0),
    });
  });
}

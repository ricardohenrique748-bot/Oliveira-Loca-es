import React from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth, exigirSessao } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";
import { podeEscrever } from "@/lib/permissoes";
import { getConfig } from "@/lib/config";
import { buscarTudo, lerParams } from "@/lib/consulta";
import { CarregandoPagina } from "@/components/app/carregando";
import { useAsyncPage } from "@/lib/use-async-page";
import { RepassesCliente, type Repasse, type Abatimento, type Locador, type DescontoPendente } from "./client";

export default function RepassesPage() {
  const { sessao } = useAuth();
  const [searchParams] = useSearchParams();

  const { data, loading } = useAsyncPage(async () => {
    const s = await exigirSessao("repasses");
    const p = lerParams(searchParams);
    const supabase = createClient();

    let q = supabase.from("repasses_v").select(`id, medicao_id, locador_id, locador_nome, empresa_id, empresa_apelido, veiculo_id, placa, valor_repasse_mensal,
      valor_bruto, valor_abatimentos, valor_liquido, data_prevista, data_pagamento, adiantado, aprovado_por, comprovante_url, status,
      periodo_inicio, periodo_fim, dias, dias_placa, numero_nf, medicao_valor, medicao_status, medicao_vencimento, competencia, cliente_nome, seria_adiantado,
      obra_nome, medicao_emissao, contrato_numero, responsavel_nome, responsavel_whatsapp, responsavel_email`);
    if (s.empresaId) q = q.eq("empresa_id", s.empresaId);
    const status = p.get("status") ?? "pendentes";
    if (status === "pendentes") q = q.in("status", ["previsto", "liberado"]);
    else if (status !== "todos") q = q.eq("status", status as "pago");
    if (p.get("comp")) q = q.eq("competencia", `${p.get("comp")}-01`);
    if (p.get("locador")) q = q.eq("locador_id", p.get("locador")!);
    if (p.get("cliente")) q = q.eq("cliente_nome", p.get("cliente")!);
    if (p.get("placa")) q = q.eq("placa", p.get("placa")!);
    // sem limite de 1000: busca página a página
    const repasses = (await buscarTudo(q.order("locador_nome").order("periodo_inicio").order("id"))) as Repasse[];

    // despesas "descontar do locador" ainda sem repasse para abater (ex.: placa sem fatura lançada)
    let qd = supabase.from("contas_pagar_v").select("id, placa, veiculo_id, descricao, fornecedor_nome, vencimento, valor, valor_locador, valor_abatido, empresa_apelido")
      .eq("descontar_locador", true);
    if (s.empresaId) qd = qd.eq("empresa_id", s.empresaId);
    if (p.get("placa")) qd = qd.eq("placa", p.get("placa")!);

    const ids = repasses.map((r) => r.id);
    const [abat, { data: locadores }, { data: placas }, { data: clientes }, descontos, { data: veicLocador }] = await Promise.all([
      ids.length
        ? buscarTudo(supabase.from("repasse_abatimentos").select("id, repasse_id, conta_pagar_id, ordem_servico_id, descricao, valor, contas_pagar(vencimento), ordens_servico(numero)").in("repasse_id", ids).order("id"))
        : Promise.resolve([]),
      supabase.from("locadores").select("id, nome, cpf_cnpj, telefone, chave_pix, tipo_chave_pix, banco, nome_titular_pix").order("nome"),
      // lista do filtro: só sublocados (os que têm repasse)
      supabase.from("veiculos").select("placa").eq("proprietario", "locador").order("placa"),
      supabase.from("clientes").select("razao_social, nome_fantasia").order("nome_fantasia"),
      buscarTudo(qd.order("vencimento").order("id")),
      supabase.from("veiculos").select("id, locador_id").eq("proprietario", "locador"),
    ]);
    // acréscimos do recibo (SQL 0083): saem no extrato; sem a tabela, vem vazio
    const { data: ajustes } = ids.length
      ? await supabase.from("repasse_ajustes" as never).select("repasse_id, descricao, valor, tipo").in("repasse_id", ids).eq("tipo", "acrescimo")
      : { data: [] };
    const locadorDoVeiculo = new Map((veicLocador ?? []).map((v) => [v.id, v.locador_id]));
    const veiculosDosRepasses = new Set(repasses.map((r) => r.veiculo_id));

    return {
      repasses,
      abatimentos: (abat ?? []).map((a) => ({
        id: a.id,
        repasse_id: a.repasse_id,
        conta_pagar_id: a.conta_pagar_id,
        ordem_servico_id: a.ordem_servico_id,
        descricao: a.descricao,
        valor: a.valor,
        vencimento: a.contas_pagar?.vencimento ?? null,
        os_numero: a.ordens_servico?.numero ?? null,
      })) as Abatimento[],
      locadores: (locadores ?? []) as Locador[],
      placas: (placas ?? []).map((v) => v.placa),
      clientes: [...new Set((clientes ?? []).map((c) => c.nome_fantasia ?? c.razao_social).filter((n): n is string => Boolean(n)))]
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
      descontosPendentes: (descontos ?? [])
        .map((d) => ({ ...d, saldo: Math.round(((d.valor_locador ?? d.valor ?? 0) - (d.valor_abatido ?? 0)) * 100) / 100, locador_id: locadorDoVeiculo.get(d.veiculo_id ?? "") ?? null }))
        .filter((d) => d.saldo > 0
          && (!p.get("locador") || d.locador_id === p.get("locador"))
          && (!p.get("cliente") || (!!d.veiculo_id && veiculosDosRepasses.has(d.veiculo_id)))) as DescontoPendente[],
      acrescimos: ((ajustes ?? []) as unknown as { repasse_id: string; descricao: string; valor: number }[]).map((a) => ({ ...a, valor: Number(a.valor) })),
      podeEditar: podeEscrever(s, "repasses"),
      // a janela da fatura (Ver fatura) edita só para quem pode mexer no Faturamento
      podeEditarFatura: podeEscrever(s, "medicoes"),
      // base de dias do proporcional, para o PDF da fatura (igual ao Faturamento)
      baseDias: Number((await getConfig()).base_dias_mes) || 30,
    };
  }, [searchParams, sessao?.empresaId]);

  if (loading || !data) return <CarregandoPagina />;
  return <RepassesCliente {...data} />;
}

import React from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth, exigirSessao } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";
import { podeEscrever } from "@/lib/permissoes";
import { lerParams } from "@/lib/consulta";
import { getConfig } from "@/lib/config";
import { addCompetencia, competenciaDe, hojeSP, placaLivreParaAvulsa } from "@/lib/calculos";
import { formatPlaca } from "@/lib/format";
import { CarregandoPagina } from "@/components/app/carregando";
import { Button } from "@/components/ui/button";
import { useAsyncPage } from "@/lib/use-async-page";
import type { PlacaFatura } from "@/lib/schemas/operacao";
import { MedicoesCliente, type LinhaMedicao } from "./client";

export default function MedicoesPage() {
  const { sessao } = useAuth();
  const [searchParams] = useSearchParams();

  const { data, loading, erro, recarregar } = useAsyncPage(async () => {
    const s = await exigirSessao("medicoes");
    const p = lerParams(searchParams, { tamanho: 200 });
    const supabase = createClient();
    const cfg = await getConfig();
    const padrao = addCompetencia(competenciaDe(hojeSP()), -1);
    const comp = p.get("comp") ?? padrao;

    let q = supabase.from("medicoes_v").select(`id, contrato_id, empresa_id, empresa_apelido, periodo_inicio, periodo_fim, competencia, dias, valor_mensal,
      valor_base, acrescimos, descontos, valor_final, numero_nf, data_emissao, data_vencimento, status, status_exibicao, observacoes, final,
      cliente_id, cliente_fantasia, obra_nome, placa, proprietario, prazo_pagamento_dias, dia_pagamento, dia_corte_inicio, valor_recebido, repasse_liquido, margem,
      contrato_numero, cliente_nome, veiculo_tipo, saldo, tipo_cobranca, forma_pagamento, acrescimos_itens, descontos_itens, descricao, unidade, itens, numero_os, numero_fatura`, { count: "exact" });
    if (s.empresaId) q = q.eq("empresa_id", s.empresaId);
    // "todas" = pendentes de qualquer mês; "historico" = tudo, de todos os meses e status (inclusive canceladas)
    const historico = comp === "historico";
    // intervalo de competências: de "comp" até "comp_ate" (inclusive)
    const compAte = p.get("comp_ate");
    const intervalo = comp !== "todas" && !historico && !!compAte && /^\d{4}-\d{2}$/.test(compAte);
    if (intervalo) {
      const [a, b] = compAte! < comp ? [compAte!, comp] : [comp, compAte!];
      q = q.gte("competencia", `${a}-01`).lte("competencia", `${b}-01`);
    } else if (comp !== "todas" && !historico) q = q.eq("competencia", `${comp}-01`);
    const status = p.get("status");
    if (status) q = q.eq("status_exibicao", status);
    else if (comp === "todas") q = q.in("status", ["a_faturar"]);
    else if (!historico) q = q.neq("status", "cancelado");
    if (p.get("cliente")) q = q.eq("cliente_id", p.get("cliente")!);
    // tipo: com contrato ou avulsa (sem contrato)
    if (p.get("tipo") === "contrato") q = q.not("contrato_id", "is", null);
    else if (p.get("tipo") === "avulsa") q = q.is("contrato_id", null);
    const placa = (p.get("placa") ?? p.q).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (placa) {
      // a placa pode ser uma das outras placas de um contrato com várias (sem a migration 0071, só a principal)
      const { data: outras } = await supabase.from("medicoes_v").select("id").ilike("placas_texto", `%${placa}%`).limit(500);
      const ids = (outras ?? []).map((x) => x.id).filter((x): x is string => !!x);
      q = ids.length ? q.or(`placa.ilike.%${placa}%,id.in.(${ids.join(",")})`) : q.ilike("placa", `%${placa}%`);
    }

    let qc = supabase.from("contratos").select("id, numero, clientes(razao_social, nome_fantasia), veiculos(placa)").in("status", ["ativo", "encerrado"]);
    if (s.empresaId) qc = qc.eq("empresa_id", s.empresaId);
    // placas de todos os contratos (inclusive antigos), para o filtro do histórico
    let qp = supabase.from("contratos").select("veiculos(placa)");
    if (s.empresaId) qp = qp.eq("empresa_id", s.empresaId);
    // placas para a fatura avulsa: as livres, e as locadas só por outra avulsa (contrato ativo ou manutenção não aluga de novo)
    let qv = supabase.from("veiculos").select("id, placa, tipo, proprietario, status, locado_avulsa_ate").in("status", ["disponivel", "parado", "locado"]).order("placa");
    if (s.empresaId) qv = qv.eq("empresa_id", s.empresaId);
    const [{ data: linhas, count, error: erroLinhas }, { data: clientes }, { data: contratos }, { data: placas }, { data: todosVeiculos }, { data: comContrato }] = await Promise.all([
      (historico ? q.order("periodo_inicio", { ascending: false }).order("placa") : q.order("empresa_apelido").order("cliente_fantasia").order("placa").order("periodo_inicio")).range(p.de, p.ate),
      supabase.from("clientes").select("id, razao_social, nome_fantasia, cnpj").eq("ativo", true).order("nome_fantasia"),
      qc,
      qp,
      qv,
      supabase.from("contratos").select("veiculo_id").eq("status", "ativo"),
    ]);
    const emContrato = new Set((comContrato ?? []).map((c) => c.veiculo_id));
    // outras placas de contratos ativos também não entram em avulsa
    const { data: extrasAtivas } = await supabase.from("contrato_placas").select("veiculo_id, contratos!inner(status)").eq("contratos.status", "ativo");
    for (const x of extrasAtivas ?? []) emContrato.add(x.veiculo_id);
    // placas de cada fatura (contrato com várias placas); consulta à parte: sem a migration 0071 a página abre igual
    const { data: comPlacas } = linhas?.length ? await supabase.from("medicoes").select("id, placas").in("id", linhas.map((l) => l.id).filter((x): x is string => !!x)) : { data: [] };
    const placasDe = new Map((comPlacas ?? []).map((x) => [x.id, x.placas]));
    const veiculos = (todosVeiculos ?? []).filter((v) => placaLivreParaAvulsa(v, emContrato.has(v.id)));
    // sem isso a falha (ex.: migration não aplicada) virava "nenhuma fatura" e parecia que as faturas sumiram
    if (erroLinhas) throw new Error(`Não foi possível carregar as faturas: ${erroLinhas.message}`);

    return {
      linhas: (linhas ?? []).map((l) => ({ ...l, placas: (placasDe.get(l.id ?? "") ?? null) as unknown as PlacaFatura[] | null })) as LinhaMedicao[],
      total: count ?? 0,
      pagina: p.pagina,
      tamanho: p.tamanho,
      competencia: comp,
      competenciaPadrao: padrao,
      clientes: (clientes ?? []).map((c) => ({ value: c.id, label: c.nome_fantasia ?? c.razao_social, cnpj: c.cnpj })),
      contratos: (contratos ?? []).map((c) => ({
        value: c.id,
        label: `${formatPlaca(c.veiculos?.placa ?? "")} · ${c.clientes?.nome_fantasia ?? c.clientes?.razao_social ?? ""}${c.numero ? ` · ${c.numero}` : ""}`,
      })).sort((a, b) => a.label.localeCompare(b.label)),
      placas: [...new Set((placas ?? []).map((c) => c.veiculos?.placa).filter((x): x is string => !!x))].sort()
        .map((pl) => ({ value: pl, label: formatPlaca(pl) })),
      veiculos: (veiculos ?? []).map((v) => ({ value: v.id, label: `${formatPlaca(v.placa)}${v.proprietario === "locador" ? " · sublocado" : ""}` })),
      // placas de locador: o item da fatura avulsa pode ter repasse
      sublocados: (veiculos ?? []).filter((v) => v.proprietario === "locador").map((v) => v.id),
      empresas: s.empresas.map((e) => ({ value: e.id, label: e.apelido })),
      empresaPadrao: s.empresaId,
      baseDias: Number(cfg.base_dias_mes) || 30,
      podeEditar: podeEscrever(s, "medicoes"),
    };
  }, [searchParams, sessao?.empresaId]);

  // sem isso um erro deixava o esqueleto de carregamento na tela para sempre
  if (erro && !data) return (
    <div className="mx-auto max-w-xl space-y-3 rounded-md border border-status-critico/40 p-6 text-sm">
      <p className="font-semibold">Não foi possível carregar o faturamento</p>
      <p className="break-words text-muted-foreground">{erro.message}</p>
      <Button size="sm" variant="outline" onClick={recarregar}>Tentar de novo</Button>
    </div>
  );
  if (loading || !data) return <CarregandoPagina />;
  return <MedicoesCliente {...data} />;
}

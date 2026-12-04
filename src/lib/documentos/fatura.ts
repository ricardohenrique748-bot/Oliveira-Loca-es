/**
 * Fatura de locação (antigo "boletim de medição") para enviar ao cliente.
 * Função pura: os dados chegam prontos e o PDF é desenhado por pdf.ts.
 */
import { formatBRL, formatCompetencia, formatData, formatPeriodo, formatPlaca, maskCpfCnpj } from "@/lib/format";
import { ROTULOS } from "@/lib/schemas/cadastros";
import { FORMAS_FATURA, formatQuantidadeAvulsa, type FormaFatura, type ItemAvulsoSalvo, type ItemFatura, type PlacaFatura } from "@/lib/schemas/operacao";
import { baseCobranca, calcularValorMedicao } from "@/lib/calculos";
import type { Bloco, Documento } from "./pdf";
import { enderecoCompleto, type ClienteDoc, type EmpresaDoc } from "./proposta";

export interface DadosFatura {
  /** avulsa = fatura sem contrato: sem placa, a descrição é a do serviço */
  contrato_numero: string | null; tipo_cobranca: "mensal" | "diaria" | "hora" | "avulsa"; base_dias: number;
  periodo_inicio: string; periodo_fim: string; dias: number;
  valor_mensal: number; valor_base: number; acrescimos: number; descontos: number; valor_final: number;
  numero_nf: string | null; data_emissao: string | null; data_vencimento: string | null;
  forma_pagamento: FormaFatura; acrescimos_itens: ItemFatura[]; descontos_itens: ItemFatura[]; observacoes: string | null;
  placa: string | null; veiculo_tipo: keyof typeof ROTULOS.tipoVeiculo | null; obra: string | null; descricao?: string | null;
  /** só na avulsa: OS do cliente, no lugar do contrato */
  numero_os?: string | null;
  /** nº sequencial da fatura com contrato: vai no cabeçalho */
  numero_fatura?: string | null;
  /** só na avulsa: mes | semana | dia | hora | km */
  unidade?: string | null;
  /** avulsa com vários itens: uma linha por item */
  itens?: ItemAvulsoSalvo[] | null;
  /** contrato com várias placas: uma linha por placa */
  placas?: PlacaFatura[] | null;
  empresa: EmpresaDoc; cliente: ClienteDoc & { cep?: string | null };
}

const cnpj = (v: string | null | undefined) => (v ? maskCpfCnpj(v) : "");
/** endereço do cliente com o CEP no fim: "Av. Wilson Rosado, 1 · Planalto — Mossoró/RN · CEP 59633-629" */
function enderecoComCep(c: DadosFatura["cliente"]): string {
  const cep = (c.cep ?? "").replace(/\D/g, "");
  return [enderecoCompleto(c), cep.length === 8 ? `CEP ${cep.slice(0, 5)}-${cep.slice(5)}` : ""].filter(Boolean).join(" · ");
}

/** "Locação de munck placa CVP-0414" */
export function descricaoPadrao(d: Pick<DadosFatura, "veiculo_tipo" | "placa" | "descricao"> & { tipo_cobranca?: DadosFatura["tipo_cobranca"] }): string {
  if (d.tipo_cobranca === "avulsa" || !d.placa) return `${d.descricao || "Serviço"}${d.placa ? ` – placa ${formatPlaca(d.placa)}` : ""}`;
  const tipo = d.veiculo_tipo ? ROTULOS.tipoVeiculo[d.veiculo_tipo]?.toLowerCase() : null;
  return `Locação ${tipo ? `de ${tipo} ` : ""}placa ${formatPlaca(d.placa)}`;
}

export function montarFatura(d: DadosFatura): Documento {
  const diaria = d.tipo_cobranca === "diaria";
  const competencia = formatCompetencia(d.periodo_fim.slice(0, 7), true);
  const hora = d.tipo_cobranca === "hora";
  const avulsa = d.tipo_cobranca === "avulsa";
  const qtd = avulsa ? formatQuantidadeAvulsa(d.dias, d.unidade) : hora ? `${d.dias} h` : `${d.dias} ${diaria ? (d.dias === 1 ? "diária" : "diárias") : d.dias === 1 ? "dia" : "dias"}`;

  const periodo = formatPeriodo(d.periodo_inicio, d.periodo_fim);
  const base = baseCobranca(d.tipo_cobranca, d.base_dias);
  const qtdPlaca = (dias: number) => hora ? `${dias} h` : `${dias} ${diaria ? (dias === 1 ? "diária" : "diárias") : dias === 1 ? "dia" : "dias"}`;
  const itens: string[][] = d.placas?.length
    ? d.placas.map((p) => [descricaoPadrao({ tipo_cobranca: d.tipo_cobranca, placa: p.placa, veiculo_tipo: p.tipo as DadosFatura["veiculo_tipo"] }),
        formatPeriodo(p.periodo_inicio, p.periodo_fim), qtdPlaca(p.dias), formatBRL(p.valor_mensal),
        formatBRL(calcularValorMedicao({ valorMensal: p.valor_mensal, dias: p.dias, baseDias: base }).valorFinal)])
    : d.itens?.length
    ? d.itens.map((i) => [descricaoPadrao({ tipo_cobranca: "avulsa", descricao: i.descricao, placa: i.placa, veiculo_tipo: null }),
        i.periodo_inicio && i.periodo_fim ? formatPeriodo(i.periodo_inicio, i.periodo_fim) : periodo,
        formatQuantidadeAvulsa(i.quantidade, i.unidade), formatBRL(i.valor_unitario), formatBRL(Math.round(i.quantidade * i.valor_unitario * 100) / 100)])
    : [[descricaoPadrao(d), periodo, qtd, formatBRL(d.valor_mensal), formatBRL(d.valor_base)]];
  // cada acréscimo discriminado; fatura antiga só com o total sai numa linha "Acréscimos"
  const acrescimos = d.acrescimos_itens.length ? d.acrescimos_itens : d.acrescimos > 0 ? [{ descricao: "Acréscimos", valor: d.acrescimos }] : [];
  for (const a of acrescimos) itens.push([a.descricao, "", "", "", formatBRL(a.valor)]);
  const descontos = d.descontos_itens.length ? d.descontos_itens : d.descontos > 0 ? [{ descricao: "Descontos", valor: d.descontos }] : [];
  for (const a of descontos) itens.push([a.descricao, "", "", "", `- ${formatBRL(a.valor)}`]);

  const blocos: Bloco[] = [
    { t: "titulo", texto: "FATURA DE LOCAÇÃO", sub: `Competência ${competencia}` },
    // emitente: quem fatura (como no modelo antigo: razão social, endereço, CNPJ e a operação)
    { t: "secao", texto: "Emitente" },
    { t: "campos", colunas: 2, pares: [
      ["Razão social", d.empresa.razao_social], ["CNPJ", cnpj(d.empresa.cnpj)],
      ["Endereço", enderecoCompleto(d.empresa)], ["Operação", "Locação"],
    ] },
    { t: "secao", texto: "Cliente" },
    { t: "campos", colunas: 2, pares: [
      ["Razão social", d.cliente.razao_social], ["CNPJ/CPF", cnpj(d.cliente.cnpj)],
      ["Endereço", enderecoComCep(d.cliente)], ["Obra", d.obra ?? ""],
    ] },
    { t: "secao", texto: "Dados da fatura" },
    { t: "campos", colunas: 2, pares: [
      avulsa && !d.contrato_numero ? ["OS", d.numero_os ?? ""] : ["Contrato", d.contrato_numero ?? ""], [d.placas?.length ? "Placas" : "Placa", d.placas?.length ? d.placas.map((p) => formatPlaca(p.placa)).join(", ") : d.placa ? formatPlaca(d.placa) : ""],
      ["Nota fiscal", d.numero_nf ?? ""], ["Pagamento", FORMAS_FATURA[d.forma_pagamento] ?? d.forma_pagamento],
      ["Emissão", formatData(d.data_emissao)], ["Vencimento", formatData(d.data_vencimento)],
    ] },
    { t: "secao", texto: "Discriminação" },
    { t: "tabela", cabecalho: ["Descrição", "Período", "Qtd.", diaria ? "Diária" : hora ? "Valor/hora" : avulsa ? ({ mes: "Valor/mês", semana: "Valor/semana", dia: "Diária", hora: "Valor/hora", km: "Valor/km" } as Record<string, string>)[d.unidade ?? ""] ?? "Valor unit." : "Valor mensal", "Valor"], linhas: itens,
      direita: [2, 3, 4], larguras: [0, 40, 22, 28, 28], total: ["Total da fatura", "", "", "", formatBRL(d.valor_final)] },
    { t: "espaco", mm: 2 },
    ...(d.observacoes ? [{ t: "paragrafo", rotulo: "Observações:", texto: d.observacoes } as Bloco] : []),
    // conta de quem fatura (cada empresa tem a sua)
    ...(d.empresa.dados_bancarios_fatura
      ? [{ t: "secao", texto: "Dados bancários" } as Bloco, { t: "paragrafo", texto: d.empresa.dados_bancarios_fatura } as Bloco]
      : []),
    { t: "espaco", mm: 6 },
    { t: "assinaturas", partes: [
      { titulo: d.empresa.razao_social, linhas: d.empresa.cnpj ? [`CNPJ ${cnpj(d.empresa.cnpj)}`] : [] },
      { titulo: "De acordo — cliente", linhas: [d.cliente.razao_social] },
    ] },
  ];

  return {
    // placa + mês da competência: "fatura_DWK9E10_outubro_2026"
    arquivo: `fatura_${d.placa ? formatPlaca(d.placa) : "avulsa"}_${competencia.replace(" de ", "_")}`,
    cabecalho: d.numero_fatura ? `Fatura nº ${d.numero_fatura}` : `Fatura${d.numero_nf ? ` · NF ${d.numero_nf}` : ""} · ${d.contrato_numero ?? (d.numero_os ? `OS ${d.numero_os}` : d.placa ? formatPlaca(d.placa) : d.cliente.razao_social)}`,
    rodape: [], // fatura sem rodapé de empresa/contato
    blocos,
  };
}

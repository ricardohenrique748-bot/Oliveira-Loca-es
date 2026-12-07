/**
 * Vercel: emite a NFS-e de uma fatura no Emissor Nacional (Sefin Nacional).
 * POST { medicaoId } com o token do usuário logado. As leituras e gravações usam o token dele (RLS do Supabase).
 * Certificado A1: secrets NFSE_CERT_PFX_BASE64 e NFSE_CERT_SENHA (só aqui, nunca no navegador).
 * Ambiente: homologação, a não ser que NFSE_AMBIENTE=producao.
 * Cada envio fica em nfse_tentativas (XML exato enviado + status/corpo bruto da resposta, ou erro de conexão),
 * para diagnóstico. Nunca registrar certificado, senha, chave privada nem token. Nada disto vai para log.
 */
import { request } from "node:https";
import { createClient } from "@supabase/supabase-js";
import { montarDPS, separarEndereco, type EnderecoTomador } from "../../src/lib/nfse/dps.js";
import { assinarDPS, lerCertificado } from "../../src/lib/nfse/assinar.js";
import { corpoEnvio, lerResposta, SEFIN, xmlParaEnvio } from "../../src/lib/nfse/envio.js";

/** tipo = "locacao" (padrão, como sempre foi) ou "mao_de_obra" (código de serviço próprio e ISS destacado); issRetido só vale na de mão de obra */
type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: { medicaoId?: string; descricao?: string; previa?: boolean; tipo?: string; issRetido?: boolean } };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

// mesma regra de src/lib/supabase/env.ts: sem variável ou apontando para o projeto legado, usa o projeto atual (onde o usuário loga)
const envUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const envAnon = process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const legado = !envUrl || !envAnon || envUrl.includes("yvloohupcjaczotbhxos");
const SUPABASE_URL = legado ? "https://hbhuofkpjcnmqnbuefrz.supabase.co" : envUrl;
const SUPABASE_ANON = legado ? "sb_publishable_BwcOrx8hekJrl8-pJ1HsrA_miohLgiP" : envAnon;

/** POST com o certificado na conexão (mTLS). Usa chave e certificado já abertos (PEM): o Node não lê .pfx com criptografia antiga ("Unsupported PKCS12 PFX data") */
function postComCertificado(url: string, corpo: unknown, cert: { chavePem: string; certPem: string }): Promise<{ status: number; texto: string; json: unknown }> {
  const dados = JSON.stringify(corpo);
  return new Promise((resolve, reject) => {
    const r = request(url, { method: "POST", key: cert.chavePem, cert: cert.certPem, timeout: 50_000,
      headers: { "Content-Type": "application/json", Accept: "application/json", "Content-Length": Buffer.byteLength(dados) } }, (res) => {
      let txt = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (txt += c));
      res.on("end", () => {
        let json: unknown = null;
        try { json = txt ? JSON.parse(txt) : null; } catch { json = null; }
        resolve({ status: res.statusCode ?? 0, texto: txt, json });
      });
    });
    r.on("timeout", () => r.destroy(new Error("A Sefin Nacional não respondeu a tempo")));
    r.on("error", reject);
    r.end(dados);
  });
}

const dataBR = (d: string) => d.split("-").reverse().join("/");
const moedaBR = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Fatura avulsa: a descrição digitada; com vários itens, um por um ("Frete (2 × R$ 500,00); Munck placa ABC1D23 (8 × R$ 150,00)") */
function descricaoAvulsa(descricao: string | null, placa: string | null | undefined, itens: unknown): string {
  const lista = (Array.isArray(itens) ? itens : []) as { descricao: string; placa: string | null; quantidade: number; valor_unitario: number; periodo_inicio?: string; periodo_fim?: string }[];
  if (!lista.length) return `${descricao ?? "Serviço"}${placa ? ` – placa ${placa}` : ""}`;
  return lista.map((i) => `${i.descricao}${i.placa ? ` placa ${i.placa}` : ""}${i.periodo_inicio && i.periodo_fim ? ` ${dataBR(i.periodo_inicio)}${i.periodo_fim !== i.periodo_inicio ? ` a ${dataBR(i.periodo_fim)}` : ""}` : ""} (${Number(i.quantidade).toLocaleString("pt-BR")} × ${moedaBR(Number(i.valor_unitario))})`).join("; ");
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST" });
  const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const medicaoId = req.body?.medicaoId;
  const previa = req.body?.previa === true;
  const tipo = req.body?.tipo ?? "locacao";
  if (!token) return res.status(401).json({ erro: "Faça login novamente" });
  if (!medicaoId) return res.status(400).json({ erro: "Informe a fatura" });
  if (tipo !== "locacao" && tipo !== "mao_de_obra") return res.status(400).json({ erro: "Tipo de nota inválido (locação ou mão de obra)" });
  const maoDeObra = tipo === "mao_de_obra";

  const pfx = process.env.NFSE_CERT_PFX_BASE64, senha = process.env.NFSE_CERT_SENHA;
  if (!pfx || !senha) return res.status(500).json({ erro: "Certificado não configurado na Vercel (NFSE_CERT_PFX_BASE64 / NFSE_CERT_SENHA)" });
  const ambiente = process.env.NFSE_AMBIENTE === "producao" ? "producao" : "homologacao";

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: usuario, error: errUser } = await sb.auth.getUser(token);
  if (!usuario.user) return res.status(401).json({ erro: `Login não reconhecido (${errUser?.message ?? "sem usuário"}): saia e entre de novo no sistema` });

  const { data: m, error } = await sb.from("medicoes")
    .select(`id, empresa_id, status, valor_final, periodo_inicio, periodo_fim, nfse_chave, nfse_ambiente, descricao, itens, cliente_id,
      clientes(razao_social, cnpj, endereco, cep), veiculos(placa),
      empresas(cnpj, regime_tributario, codigo_ibge, nfse_codigo_servico, nfse_aliquota_iss, nfse_aliquota_simples, nfse_texto_complementar),
      contratos(numero, cliente_id, clientes(razao_social, cnpj, endereco, cep), veiculos(placa, tipo))`)
    .eq("id", medicaoId).maybeSingle();
  if (error || !m) return res.status(404).json({ erro: "Fatura não encontrada ou sem permissão" });
  if (m.status === "cancelado") return res.status(400).json({ erro: "Fatura cancelada não emite nota" });
  if (m.nfse_chave && m.nfse_ambiente === ambiente) return res.status(409).json({ erro: "Esta fatura já tem nota emitida", chave: m.nfse_chave });

  const e = m.empresas as unknown as { cnpj: string | null; regime_tributario: "mei" | "simples_nacional" | "normal" | null;
    codigo_ibge: string | null; nfse_codigo_servico: string | null; nfse_aliquota_iss: number | null; nfse_aliquota_simples: number | null;
    nfse_texto_complementar: string | null } | null;
  const c = m.contratos as unknown as { numero: string | null; cliente_id?: string | null; clientes: Tomador | null; veiculos: { placa: string; tipo: string } | null } | null;
  if (!e?.cnpj || !e.codigo_ibge || !e.regime_tributario || !e.nfse_codigo_servico)
    return res.status(400).json({ erro: "Complete os dados fiscais da empresa em Cadastros → Empresas" });
  // alíquota do ISS só vai na nota no regime normal; ME/EPP do Simples informa o percentual de tributos do DAS
  if (e.regime_tributario === "normal" && e.nfse_aliquota_iss == null)
    return res.status(400).json({ erro: "Informe a alíquota do ISS da empresa em Cadastros → Empresas" });
  if (e.regime_tributario === "simples_nacional" && e.nfse_aliquota_simples == null)
    return res.status(400).json({ erro: "Informe os tributos do Simples na nota (%) da empresa em Cadastros → Empresas" });
  // fatura avulsa (sem contrato): cliente na própria fatura, descrição digitada no lançamento
  const tomadorCliente = c?.clientes ?? (m.clientes as unknown as Tomador | null);
  if (!tomadorCliente) return res.status(400).json({ erro: "Fatura sem cliente" });

  // nota de mão de obra: dados fiscais à parte (consulta separada: sem a migration 0099 a nota de locação segue funcionando)
  const { data: mo } = previa || maoDeObra
    ? await sb.from("empresas").select("nfse_codigo_servico_mao_obra, nfse_aliquota_iss_mao_obra, nfse_aliquota_simples_mao_obra").eq("id", m.empresa_id).maybeSingle()
    : { data: null };
  const fiscalMO = mo as { nfse_codigo_servico_mao_obra: string | null; nfse_aliquota_iss_mao_obra: number | null; nfse_aliquota_simples_mao_obra: number | null } | null;
  const aliquotaMO = Number(fiscalMO?.nfse_aliquota_iss_mao_obra ?? 5);
  // no Simples o ISS só sai na nota se for retido pelo tomador; o padrão é reter
  const issRetido = maoDeObra && (e.regime_tributario === "mei" ? false : req.body?.issRetido ?? e.regime_tributario !== "normal");
  if (maoDeObra && !previa) {
    if (!fiscalMO) return res.status(400).json({ erro: "Nota de mão de obra ainda não disponível: aplique a atualização do banco (migration 0099)" });
    if (!fiscalMO.nfse_codigo_servico_mao_obra)
      return res.status(400).json({ erro: "Informe o código do serviço de mão de obra (NFS-e) da empresa em Cadastros → Empresas" });
  }

  // contrato com várias placas: uma linha por placa (consulta à parte: sem a migration 0071 fica como antes)
  const { data: comPlacas } = c ? await sb.from("medicoes").select("placas").eq("id", medicaoId).maybeSingle() : { data: null };
  const placas = (Array.isArray(comPlacas?.placas) ? comPlacas.placas : []) as { placa: string; tipo: string | null; dias: number; periodo_inicio: string; periodo_fim: string }[];

  // descrição do serviço: quem emite escreve na hora (obra, CNO, endereço, vencimento, PIX...)
  const sugestao = [
    c && placas.length
      ? `Locação de ${placas.length} veículos – período ${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)}${c.numero ? ` – contrato ${c.numero}` : ""}: `
        + placas.map((p) => `${p.tipo ?? "veículo"} placa ${p.placa} (${p.dias} dias${p.periodo_inicio !== m.periodo_inicio || p.periodo_fim !== m.periodo_fim ? `, ${dataBR(p.periodo_inicio)} a ${dataBR(p.periodo_fim)}` : ""})`).join("; ")
    : c ? `Locação de ${c.veiculos?.tipo ?? "veículo"} placa ${c.veiculos?.placa ?? ""} – período ${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)}${c.numero ? ` – contrato ${c.numero}` : ""}`
      : `${descricaoAvulsa(m.descricao, (m.veiculos as unknown as { placa: string } | null)?.placa, m.itens)} – período ${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)}`,
    e.nfse_texto_complementar,
  ].filter(Boolean).join("\n");
  // mão de obra: com contrato, o texto de locação não serve; avulsa usa o que foi digitado no lançamento
  const sugestaoMaoObra = [
    c ? `Prestação de serviço de mão de obra – período ${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)}${c.numero ? ` – contrato ${c.numero}` : ""}`
      : `${descricaoAvulsa(m.descricao, (m.veiculos as unknown as { placa: string } | null)?.placa, m.itens)} – período ${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)}`,
    e.nfse_texto_complementar,
  ].filter(Boolean).join("\n");
  if (previa) {
    // a última descrição usada para o mesmo cliente (as notas dele costumam repetir obra, CNO, endereço...)
    const clienteId = (m as { cliente_id?: string | null }).cliente_id ?? c?.cliente_id ?? null;
    let ultima: string | null = null;
    if (clienteId) {
      const { data: ctts } = await sb.from("contratos").select("id").eq("cliente_id", clienteId);
      const ids = (ctts ?? []).map((x) => x.id as string);
      const { data: ult } = await sb.from("medicoes").select("nfse_descricao")
        .or(`cliente_id.eq.${clienteId}${ids.length ? `,contrato_id.in.(${ids.join(",")})` : ""}`)
        .not("nfse_descricao", "is", null).neq("id", m.id)
        .order("nfse_emitida_em", { ascending: false, nullsFirst: false }).limit(1);
      ultima = (ult?.[0] as { nfse_descricao?: string } | undefined)?.nfse_descricao ?? null;
    }
    const { data: propria } = await sb.from("medicoes").select("nfse_descricao").eq("id", m.id).maybeSingle();
    const desta = (propria as { nfse_descricao?: string | null } | null)?.nfse_descricao ?? null;
    return res.status(200).json({ ok: true, previa: true, sugestao, sugestaoMaoObra, descricao: desta ?? ultima ?? sugestao, origem: desta ? "fatura" : ultima ? "cliente" : "sugestao",
      // o que a tela precisa para a nota de mão de obra (null = banco sem a migration 0099)
      maoDeObra: fiscalMO ? { configurado: !!fiscalMO.nfse_codigo_servico_mao_obra, aliquota: aliquotaMO, regime: e.regime_tributario } : null });
  }
  const descricaoServico = req.body?.descricao === undefined ? (maoDeObra ? sugestaoMaoObra : sugestao) : String(req.body.descricao).trim();
  if (!descricaoServico) return res.status(400).json({ erro: "Escreva a descrição do serviço da nota" });
  if (descricaoServico.length > 2000) return res.status(400).json({ erro: `A descrição do serviço passou de 2000 caracteres (${descricaoServico.length})` });
  // guarda antes de enviar: se a Receita recusar, a descrição não se perde
  if (req.body?.descricao !== undefined) await sb.from("medicoes").update({ nfse_descricao: descricaoServico }).eq("id", m.id);

  let numero: number | null = null;
  let xmlEnviado: string | null = null;
  let registrada = false; // um envio = uma tentativa, mesmo se algo falhar depois de gravar
  /** grava a tentativa (só inclusão); devolve o id, ou null se o banco recusar — o envio já aconteceu, então não falha por isso */
  const registrar = async (resultado: { http_status: number; resposta_corpo: string } | { erro: string }) => {
    registrada = true;
    const { data, error: errReg } = await sb.from("nfse_tentativas")
      .insert({ medicao_id: m.id, ambiente, numero_dps: numero, xml_enviado: xmlEnviado, ...resultado }).select("id").single();
    return errReg ? null : (data as { id: string }).id;
  };
  const comRegistro = (corpo: Record<string, unknown>, tentativa: string | null) =>
    ({ ...corpo, tentativa, ...(tentativa ? {} : { aviso: "A tentativa não pôde ser registrada no histórico" }) });

  // mão de obra: ISS no local do tomador, a Sefin exige o endereço dele (E0234); cidade (IBGE) e bairro vêm do CEP
  let enderecoTomador: EnderecoTomador | null = null;
  if (maoDeObra) {
    enderecoTomador = await buscarEndereco(tomadorCliente);
    if (!enderecoTomador) return res.status(400).json({ erro: "Nota de mão de obra precisa do endereço do cliente: preencha CEP e endereço (rua, número - bairro) em Cadastros → Clientes" });
  }

  try {
    const { data: numeroReservado, error: errNum } = await sb.rpc("fn_nfse_reservar_dps", { p_empresa: m.empresa_id });
    numero = numeroReservado;
    if (errNum || !numero) throw new Error(errNum?.message ?? "Não foi possível reservar o número da nota");

    const xml = montarDPS({
      ambiente: ambiente === "producao" ? 1 : 2, serie: 1, numero,
      // E0008: dhEmi não pode passar do relógio da Sefin; folga de 2 min cobre a diferença entre os relógios
      emissao: new Date(Date.now() - 2 * 60_000),
      prestador: { cnpj: e.cnpj, codigoIbge: e.codigo_ibge, regime: e.regime_tributario,
        codigoServico: maoDeObra ? fiscalMO!.nfse_codigo_servico_mao_obra! : e.nfse_codigo_servico, aliquotaIss: Number(e.nfse_aliquota_iss ?? 0),
        // tributos do Simples da nota de mão de obra incluem o ISS; vazio = usa o da locação
        aliquotaSimples: maoDeObra && fiscalMO?.nfse_aliquota_simples_mao_obra != null ? Number(fiscalMO.nfse_aliquota_simples_mao_obra)
          : e.nfse_aliquota_simples == null ? null : Number(e.nfse_aliquota_simples) },
      tomador: { documento: tomadorCliente.cnpj, nome: tomadorCliente.razao_social, endereco: enderecoTomador },
      // vai exatamente o texto da tela (o complemento da empresa já entra na sugestão, editável)
      // competência = fim do período: com o início (ex. 21/10) a Sefin rejeita (E0084) se o CNPJ só tem cadastro no CNC depois dessa data
      servico: { descricao: descricaoServico, inicio: m.periodo_fim, complemento: null },
      valor: Number(m.valor_final),
      iss: maoDeObra ? { aliquota: aliquotaMO, retido: issRetido } : null,
    });
    xmlEnviado = xmlParaEnvio(assinarDPS(xml, pfx, senha));
    const r = await postComCertificado(SEFIN[ambiente], corpoEnvio(xmlEnviado), lerCertificado(pfx, senha));
    const tentativa = await registrar({ http_status: r.status, resposta_corpo: r.texto });
    const resp = lerResposta(r.status, r.json);

    await sb.from("medicoes").update(resp.ok
      ? { nfse_ambiente: ambiente, nfse_dps: numero, nfse_chave: resp.chave, nfse_erro: null, nfse_emitida_em: new Date().toISOString(),
          ...(ambiente === "producao" && resp.numero ? { numero_nf: resp.numero } : {}) }
      : { nfse_ambiente: ambiente, nfse_dps: numero, nfse_erro: resp.erro }).eq("id", m.id);
    // tipo da nota emitida: gravação à parte, para nunca perder a chave acima se o banco ainda não tiver as colunas (0099)
    if (resp.ok) await sb.from("medicoes").update({ nfse_tipo: tipo, nfse_iss_retido: maoDeObra ? issRetido : null }).eq("id", m.id);

    return resp.ok
      ? res.status(200).json(comRegistro({ ok: true, ambiente, chave: resp.chave, numero: resp.numero }, tentativa))
      : res.status(422).json(comRegistro({ erro: resp.erro, ambiente }, tentativa));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // só registra se o XML chegou a ser montado e assinado (houve tentativa de envio)
    const tentativa = xmlEnviado && !registrada ? await registrar({ erro: msg }) : null;
    return res.status(500).json(tentativa ? comRegistro({ erro: msg, ambiente }, tentativa) : { erro: msg, ambiente });
  }
}

type Tomador = { razao_social: string; cnpj: string | null; endereco?: string | null; cep?: string | null };

/** endereço do tomador para a DPS: código IBGE da cidade pelo CEP (ViaCEP); rua/número/bairro do cadastro, completados pelo CEP */
async function buscarEndereco(t: Tomador): Promise<EnderecoTomador | null> {
  const cep = (t.cep ?? "").replace(/\D/g, "");
  if (cep.length !== 8) return null;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(8000) });
    const v = (await r.json()) as { erro?: boolean; ibge?: string; logradouro?: string; bairro?: string };
    if (!r.ok || v.erro || !v.ibge) return null;
    const e = separarEndereco(t.endereco);
    const logradouro = e.logradouro || v.logradouro || "";
    if (!logradouro) return null;
    return { codigoIbge: v.ibge, cep, logradouro, numero: e.numero, bairro: e.bairro || v.bairro || "Centro" };
  } catch {
    return null;
  }
}

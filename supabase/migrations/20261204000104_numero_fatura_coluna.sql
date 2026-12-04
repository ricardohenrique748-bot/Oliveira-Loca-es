-- =====================================================================
-- 0104 Número da fatura em coluna própria (numero_fatura)
-- A 0101/0103 gravavam o nº automático em numero_nf: o campo NF aparecia
-- preenchido antes de a nota existir. Agora:
--   * numero_fatura = nº sequencial da fatura com contrato (mesmo contador);
--   * numero_nf     = só a nota fiscal, digitada ou devolvida pela NFS-e.
-- Faturas ainda a faturar, sem NFS-e: o nº que estava no campo NF era o
-- automático -> vai para numero_fatura e o NF fica vazio. As já faturadas
-- mantêm o NF (pode ser nota real) e ganham o mesmo valor como nº da fatura.
-- =====================================================================

alter table public.medicoes add column if not exists numero_fatura text;

update public.medicoes
set numero_fatura = numero_nf,
    numero_nf = case when status = 'a_faturar' and nfse_chave is null then null else numero_nf end
where contrato_id is not null and nullif(btrim(numero_nf), '') is not null and numero_fatura is null;

create or replace function public.fn_medicao_numero_automatico()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.contrato_id is null or nullif(btrim(new.numero_fatura), '') is not null then
    return new;
  end if;
  -- upsert trava a linha da empresa: duas faturas ao mesmo tempo não pegam o mesmo número
  insert into public.fatura_numeracao (empresa_id, ultimo) values (new.empresa_id, 1)
  on conflict (empresa_id) do update set ultimo = fatura_numeracao.ultimo + 1
  returning ultimo::text into new.numero_fatura;
  return new;
end;
$$;

-- medicoes_v: numero_fatura no fim (resto igual à 0071)
create or replace view public.medicoes_v with (security_invoker = true) as
select
  m.id, m.contrato_id, m.empresa_id, m.periodo_inicio, m.periodo_fim, m.dias, m.valor_base, m.acrescimos, m.descontos,
  m.valor_final, m.numero_nf, m.data_emissao, m.data_vencimento, m.status, m.final, m.observacoes, m.created_at,
  m.updated_at, m.created_by, m.valor_mensal,
  date_trunc('month', m.periodo_fim)::date as competencia,
  c.numero as contrato_numero,
  cl.id as cliente_id, cl.razao_social as cliente_nome, coalesce(cl.nome_fantasia, cl.razao_social) as cliente_fantasia,
  c.obra_id, o.nome as obra_nome,
  v.id as veiculo_id, v.placa, v.tipo as veiculo_tipo, v.proprietario,
  v.locador_id, c.prazo_pagamento_dias, c.dia_corte_inicio,
  e.apelido as empresa_apelido,
  coalesce(rc.total, 0)::numeric(14,2) as valor_recebido,
  greatest(m.valor_final - coalesce(rc.total, 0), 0)::numeric(14,2) as saldo,
  rc.ultima_data as data_ultimo_recebimento,
  case when m.status in ('faturado','recebido_parcial') and m.data_vencimento < app.hoje() then 'vencido'
       else m.status::text end as status_exibicao,
  case when m.data_vencimento is not null then greatest(app.hoje() - m.data_vencimento, 0) end as dias_atraso,
  rp.id as repasse_id, rp.status as repasse_status, rp.valor_bruto as repasse_bruto, rp.valor_liquido as repasse_liquido,
  (m.valor_final - coalesce(rp.valor_liquido, 0))::numeric(14,2) as margem,
  coalesce(c.tipo_cobranca, 'avulsa') as tipo_cobranca,
  m.forma_pagamento,
  m.descricao,
  m.acrescimos_itens,
  m.descontos_itens,
  m.unidade,
  m.itens,
  m.numero_os,
  c.dia_pagamento,
  m.placas,
  -- todas as placas da fatura, para a busca por placa
  (select string_agg(x->>'placa', ' ') from jsonb_array_elements(m.placas) x) as placas_texto,
  m.numero_fatura
from public.medicoes m
left join public.contratos c on c.id = m.contrato_id
join public.clientes cl on cl.id = coalesce(c.cliente_id, m.cliente_id)
left join public.obras o on o.id = c.obra_id
left join public.veiculos v on v.id = coalesce(c.veiculo_id, m.veiculo_id)
join public.empresas e on e.id = m.empresa_id
left join lateral (select sum(r.valor) as total, max(r.data) as ultima_data from public.recebimentos r where r.medicao_id = m.id) rc on true
left join lateral (
  select (array_agg(r.id order by r.created_at))[1] as id,
         (array_agg(r.status order by r.created_at))[1] as status,
         sum(r.valor_bruto)::numeric(14,2) as valor_bruto,
         sum(r.valor_liquido)::numeric(14,2) as valor_liquido
    from public.repasses r
   where r.medicao_id = m.id and r.status <> 'cancelado'
) rp on true;

notify pgrst, 'reload schema';

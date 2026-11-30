-- =====================================================================
-- 0098 Repasse: desfazer o pagamento (pagou errado → volta a pendente e paga de novo)
-- * o repasse volta a "liberado" (cliente já pagou a fatura) ou "previsto";
-- * limpa data de pagamento, adiantado e aprovado_por (o comprovante fica, para reaproveitar);
-- * as contas "descontar do locador" que apontavam para ele como descontadas voltam a ficar em aberto;
-- * os descontos são recalculados: a escolha de despesas feita ao pagar continua gravada.
-- Só admin/financeiro. A auditoria da tabela registra quem desfez.
-- =====================================================================

create or replace function public.fn_desfazer_pagamento_repasse(p_repasse uuid)
returns public.repasses language plpgsql security definer set search_path = public as $$
declare
  rp public.repasses;
  st public.status_medicao;
begin
  perform app.exigir_perfil('admin','financeiro');
  select * into rp from public.repasses where id = p_repasse for update;
  if not found then raise exception 'Repasse não encontrado'; end if;
  perform app.exigir_empresa(rp.empresa_id);
  if rp.status <> 'pago' then raise exception 'Só um repasse pago pode ter o pagamento desfeito'; end if;

  select status into st from public.medicoes where id = rp.medicao_id;

  update public.repasses set
    status = case when st = 'recebido' then 'liberado' else 'previsto' end::public.status_repasse,
    data_pagamento = null, adiantado = false, aprovado_por = null
  where id = p_repasse returning * into rp;

  -- despesas marcadas como descontadas por este pagamento voltam a ficar a descontar
  update public.contas_pagar set repasse_id = null where repasse_id = p_repasse;

  perform app.recalcular_abatimentos_veiculo(rp.veiculo_id);
  select * into rp from public.repasses where id = p_repasse;
  return rp;
end $$;

revoke execute on function public.fn_desfazer_pagamento_repasse(uuid) from public, anon;
grant execute on function public.fn_desfazer_pagamento_repasse(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

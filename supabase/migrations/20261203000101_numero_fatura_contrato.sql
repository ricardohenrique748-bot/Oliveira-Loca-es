-- =====================================================================
-- 0101 Número automático da fatura com contrato
-- Fatura com contrato criada sem número (numero_nf vazio) recebe o próximo
-- da sequência da empresa: 1, 2, 3... Vale para qualquer caminho de criação
-- (geração do mês, lançamento manual, diária).
--   * fatura avulsa (sem contrato) continua com número manual;
--   * número digitado à mão é respeitado;
--   * a NFS-e emitida em produção continua trocando o número pelo da
--     prefeitura; o contador fica à parte, então a sequência não pula.
-- O contador começa do maior número só com dígitos já usado nas faturas com
-- contrato de cada empresa.
-- =====================================================================

create table public.fatura_numeracao (
  empresa_id uuid primary key references public.empresas(id),
  ultimo bigint not null default 0
);
-- só o gatilho mexe (security definer): o app não lê nem grava direto
alter table public.fatura_numeracao enable row level security;

insert into public.fatura_numeracao (empresa_id, ultimo)
select e.id, coalesce(max(m.numero_nf::bigint) filter (where m.numero_nf ~ '^\d{1,15}$'), 0)
from public.empresas e
left join public.medicoes m on m.empresa_id = e.id and m.contrato_id is not null
group by e.id;

create or replace function public.fn_medicao_numero_automatico()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.contrato_id is null or nullif(btrim(new.numero_nf), '') is not null then
    return new;
  end if;
  -- upsert trava a linha da empresa: duas faturas ao mesmo tempo não pegam o mesmo número
  insert into public.fatura_numeracao (empresa_id, ultimo) values (new.empresa_id, 1)
  on conflict (empresa_id) do update set ultimo = fatura_numeracao.ultimo + 1
  returning ultimo::text into new.numero_nf;
  return new;
end;
$$;

create trigger trg_medicoes_numero_automatico before insert on public.medicoes
  for each row execute function public.fn_medicao_numero_automatico();

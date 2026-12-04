-- =====================================================================
-- 0105 Nº da fatura para as faturas com contrato a faturar que ficaram sem
-- (ex.: NF apagada à mão antes da 0104). Próximo da sequência da empresa,
-- na ordem do período.
-- =====================================================================

with sem_numero as (
  select m.id, m.empresa_id,
         row_number() over (partition by m.empresa_id order by m.periodo_inicio, m.id) as ordem
  from public.medicoes m
  where m.contrato_id is not null and m.status = 'a_faturar' and nullif(btrim(m.numero_fatura), '') is null
),
numerado as (
  update public.medicoes m
  set numero_fatura = (f.ultimo + s.ordem)::text
  from sem_numero s
  join public.fatura_numeracao f on f.empresa_id = s.empresa_id
  where m.id = s.id
  returning m.empresa_id
)
update public.fatura_numeracao f
set ultimo = f.ultimo + n.qtd
from (select empresa_id, count(*) as qtd from numerado group by empresa_id) n
where f.empresa_id = n.empresa_id;

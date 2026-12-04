-- =====================================================================
-- 0103 Número para as faturas com contrato criadas antes da 0101
-- Faturas com contrato ainda sem número (numero_nf vazio, não canceladas)
-- recebem o próximo da sequência da empresa, na ordem do período.
-- =====================================================================

with sem_numero as (
  select m.id, m.empresa_id,
         row_number() over (partition by m.empresa_id order by m.periodo_inicio, m.id) as ordem
  from public.medicoes m
  where m.contrato_id is not null and m.status <> 'cancelado' and nullif(btrim(m.numero_nf), '') is null
),
numerado as (
  update public.medicoes m
  set numero_nf = (f.ultimo + s.ordem)::text
  from sem_numero s
  join public.fatura_numeracao f on f.empresa_id = s.empresa_id
  where m.id = s.id
  returning m.empresa_id
)
update public.fatura_numeracao f
set ultimo = f.ultimo + n.qtd
from (select empresa_id, count(*) as qtd from numerado group by empresa_id) n
where f.empresa_id = n.empresa_id;

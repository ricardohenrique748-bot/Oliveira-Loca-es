-- =====================================================================
-- 0099 NFS-e de mão de obra (com ISS) além da de locação
-- A nota de locação continua como era (código do serviço e tributos do Simples da empresa, ISS isento).
-- A de mão de obra usa código de serviço próprio e ISS de 5%. No Simples (ME/EPP) a Receita só aceita a
-- alíquota na nota quando o ISS é retido pelo tomador (E0625); sem retenção o ISS vai no DAS.
-- Na fatura fica gravado o tipo da nota emitida e se o ISS foi retido.
-- =====================================================================

alter table public.empresas
  add column if not exists nfse_codigo_servico_mao_obra text,
  add column if not exists nfse_aliquota_iss_mao_obra numeric(5,2) not null default 5
    check (nfse_aliquota_iss_mao_obra between 0 and 100),
  -- percentual de tributos do Simples na nota de mão de obra (com o ISS); vazio = usa o da locação
  add column if not exists nfse_aliquota_simples_mao_obra numeric(5,2)
    check (nfse_aliquota_simples_mao_obra between 0 and 100);

alter table public.medicoes
  add column if not exists nfse_tipo text check (nfse_tipo in ('locacao', 'mao_de_obra')),
  add column if not exists nfse_iss_retido boolean;

notify pgrst, 'reload schema';

-- =====================================================================
-- 0102 Dados bancários da fatura por empresa
-- Antes a fatura imprimia sempre a conta da TDTS (fixa no código), mesmo
-- quando quem fatura é a Oliveira & Oliveira. Agora cada empresa tem o seu
-- texto em Cadastros → Empresas; vazio = a fatura sai sem a seção.
-- =====================================================================

alter table public.empresas add column if not exists dados_bancarios_fatura text;

update public.empresas set dados_bancarios_fatura = 'PIX: 32.511.022/0001-02    Banco Bradesco · Agência 0023-0 · C/C 0390538-1'
where regexp_replace(coalesce(cnpj, ''), '\D', '', 'g') = '32511022000102' and dados_bancarios_fatura is null;

update public.empresas set dados_bancarios_fatura = 'PIX: 44.889.430/0001-81    Banco Sicredi · Agência 3003 · C/C 00043433-7'
where regexp_replace(coalesce(cnpj, ''), '\D', '', 'g') = '44889430000181' and dados_bancarios_fatura is null;

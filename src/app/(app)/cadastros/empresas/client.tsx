"use client";
import type { ColumnDef } from "@tanstack/react-table";
import { CrudSimples } from "@/components/app/crud";
import { StatusBadge } from "@/components/app/comuns";
import type { Campo } from "@/components/app/formulario";
import { empresaSchema, type EmpresaForm } from "@/lib/schemas/cadastros";
import { cnpjParaEmpresa } from "@/lib/cnpj";
import { salvarEmpresa, excluirEmpresa } from "../actions";

type Linha = {
  id: string; apelido: string; razao_social: string; cnpj: string | null; ativo: boolean;
  endereco: string | null; cidade: string | null; uf: string | null; contato_nome: string | null; telefone: string | null; email: string | null;
  inscricao_municipal: string | null; regime_tributario: string | null; codigo_ibge: string | null;
  nfse_codigo_servico: string | null; nfse_aliquota_iss: number | null; nfse_aliquota_simples: number | null; nfse_texto_complementar: string | null;
  dados_bancarios_fatura: string | null;
  nfse_codigo_servico_mao_obra: string | null; nfse_aliquota_iss_mao_obra: number | null; nfse_aliquota_simples_mao_obra: number | null;
};

const colunas: ColumnDef<Linha, unknown>[] = [
  { accessorKey: "apelido", header: "Apelido", cell: ({ row }) => <span className="font-display font-semibold tracking-tight">{row.original.apelido}</span>, meta: { tituloMobile: true } },
  { accessorKey: "razao_social", header: "Razão social" },
  { accessorKey: "cnpj", header: "CNPJ", cell: ({ getValue }) => <span className="num">{(getValue() as string) ?? "—"}</span> },
  { accessorKey: "ativo", header: "Situação", cell: ({ getValue }) => <StatusBadge status={getValue() ? "ativo" : "encerrado"} /> },
];

const campos: Campo<EmpresaForm>[] = [
  { nome: "apelido", rotulo: "Apelido", obrigatorio: true, col: 2, ajuda: "Ex.: OLIVEIRA, TDTS" },
  { nome: "razao_social", rotulo: "Razão social", obrigatorio: true, col: 4 },
  { nome: "cnpj", rotulo: "CNPJ", tipo: "cpf_cnpj", col: 3, autoCnpj: cnpjParaEmpresa },
  { nome: "ativo", rotulo: "Ativa", tipo: "checkbox", col: 3 },
  { nome: "endereco", rotulo: "Endereço", col: 4, ajuda: "Sai no contrato e na proposta", placeholder: "Rua, número, bairro" },
  { nome: "cidade", rotulo: "Cidade", col: 1, ajuda: "Também é o foro" },
  { nome: "uf", rotulo: "UF", col: 1 },
  { nome: "contato_nome", rotulo: "Contato comercial", col: 2, ajuda: "Rodapé da proposta" },
  { nome: "telefone", rotulo: "Telefone", tipo: "telefone", col: 2 },
  { nome: "email", rotulo: "E-mail", tipo: "email", col: 2 },
  { nome: "dados_bancarios_fatura", rotulo: "Dados bancários na fatura", tipo: "textarea", col: 6, placeholder: "PIX: 00.000.000/0001-00    Banco · Agência 0000 · C/C 00000-0", ajuda: "Sai na seção \"Dados bancários\" das faturas desta empresa. Vazio = a fatura sai sem a seção" },
  // nota fiscal de serviço (NFS-e padrão nacional)
  { nome: "inscricao_municipal", rotulo: "Inscrição municipal", col: 2 },
  { nome: "regime_tributario", rotulo: "Regime tributário", tipo: "select", vazio: "—", col: 2, opcoes: [
    { value: "simples_nacional", label: "Simples Nacional" }, { value: "mei", label: "MEI" }, { value: "normal", label: "Lucro presumido / real" }] },
  { nome: "codigo_ibge", rotulo: "Código IBGE do município", col: 2, placeholder: "3549805", ajuda: "Rio Preto: 3549805" },
  { nome: "nfse_codigo_servico", rotulo: "Código do serviço (NFS-e)", col: 3, placeholder: "16.02.01.000", ajuda: "Como na nota da prefeitura: 16.02.01.000 (nacional + municipal)" },
  { nome: "nfse_aliquota_iss", rotulo: "Alíquota do ISS (%)", tipo: "decimal", col: 3, ajuda: "Só vai na nota no regime normal" },
  { nome: "nfse_aliquota_simples", rotulo: "Tributos do Simples na nota (%)", tipo: "decimal", col: 3, ajuda: "Alíquota efetiva do DAS informada pelo contador (sem o ISS, se isento). Atualize quando mudar a faixa" },
  { nome: "nfse_texto_complementar", rotulo: "Texto fixo da nota", tipo: "textarea", col: 6, ajuda: "Sai no fim da discriminação de toda nota (ex.: dados bancários / PIX)" },
  // nota de mão de obra: escolhida na hora de emitir (Emitir NF → Mão de obra)
  { nome: "nfse_codigo_servico_mao_obra", rotulo: "Código do serviço de mão de obra (NFS-e)", col: 2, placeholder: "17.05.01.000", ajuda: "Confirme com o contador. Usado na nota de mão de obra" },
  { nome: "nfse_aliquota_iss_mao_obra", rotulo: "ISS da mão de obra (%)", tipo: "decimal", col: 2, ajuda: "Sai destacado na nota de mão de obra (padrão 5%)" },
  { nome: "nfse_aliquota_simples_mao_obra", rotulo: "Tributos do Simples na nota de mão de obra (%)", tipo: "decimal", col: 2, ajuda: "Alíquota efetiva do DAS com o ISS. Vazio = usa a da locação" },
];

export function EmpresasCliente({ linhas, podeEditar }: { linhas: Linha[]; podeEditar: boolean }) {
  return (
    <CrudSimples<Linha, EmpresaForm>
      titulo="Empresas" descricao="Empresas emissoras de medições, contas e OS." entidade="empresa"
      linhas={linhas} colunas={colunas} campos={campos} schema={empresaSchema} busca={false}
      novo={{ apelido: "", razao_social: "", cnpj: null, ativo: true, endereco: null, cidade: null, uf: null, contato_nome: null, telefone: null, email: null,
        inscricao_municipal: null, regime_tributario: null, codigo_ibge: null, nfse_codigo_servico: null, nfse_aliquota_iss: null, nfse_aliquota_simples: null, nfse_texto_complementar: null, dados_bancarios_fatura: null,
        nfse_codigo_servico_mao_obra: null, nfse_aliquota_iss_mao_obra: 5, nfse_aliquota_simples_mao_obra: null }}
      paraForm={(r) => ({ apelido: r.apelido, razao_social: r.razao_social, cnpj: r.cnpj, ativo: r.ativo, endereco: r.endereco, cidade: r.cidade, uf: r.uf, contato_nome: r.contato_nome, telefone: r.telefone, email: r.email,
        inscricao_municipal: r.inscricao_municipal, regime_tributario: r.regime_tributario as EmpresaForm["regime_tributario"], codigo_ibge: r.codigo_ibge, nfse_codigo_servico: r.nfse_codigo_servico, nfse_aliquota_iss: r.nfse_aliquota_iss, nfse_aliquota_simples: r.nfse_aliquota_simples, nfse_texto_complementar: r.nfse_texto_complementar, dados_bancarios_fatura: r.dados_bancarios_fatura ?? null,
        nfse_codigo_servico_mao_obra: r.nfse_codigo_servico_mao_obra ?? null, nfse_aliquota_iss_mao_obra: r.nfse_aliquota_iss_mao_obra ?? 5, nfse_aliquota_simples_mao_obra: r.nfse_aliquota_simples_mao_obra ?? null })}
      salvar={salvarEmpresa} excluir={excluirEmpresa} podeEditar={podeEditar}
      exportar={{ nome: "empresas", colunas: [
        { titulo: "Apelido", valor: (r) => r.apelido }, { titulo: "Razão social", valor: (r) => r.razao_social, largura: 40 }, { titulo: "CNPJ", valor: (r) => r.cnpj },
      ] }}
    />
  );
}

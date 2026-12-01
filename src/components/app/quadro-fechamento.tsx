"use client";
import * as React from "react";
import { cn } from "@/lib/utils";
import { InputMoeda, InputNumero } from "@/components/app/campos";
import { Plus, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/basicos";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBRL } from "@/lib/calculos/dinheiro";
import { DESCONTOS_FECHAMENTO, HORAS_DIARIA_PADRAO, HORAS_FRANQUIA_PADRAO, MAX_AVARIAS, calcularFechamento, formatHorasRelogio, type AvariaEspelho, type FechamentoEspelho } from "@/lib/calculos/espelho";

type Chave = Exclude<keyof FechamentoEspelho, "por_hora" | "modo" | "avarias" | "hora_extra">;

const fmtDias = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** linha da planilha: rótulo com pontilhado, "R$" e valor à direita (fora do componente: os campos não perdem o foco) */
function Linha({ rotulo, valor, destaque, forte, rs = true }: { rotulo: React.ReactNode; valor: React.ReactNode; destaque?: boolean; forte?: boolean; rs?: boolean }) {
  return (
    <div className={cn("grid grid-cols-[1fr_auto_9.5rem] items-center gap-2 border-b px-3 py-1 text-xs uppercase last:border-0", forte && "text-sm font-bold")}>
      <span className={cn("flex min-w-0 items-baseline gap-1", destaque && "font-semibold text-status-critico")}>
        <span className="shrink-0">{rotulo}</span>
        <span className="mb-1 min-w-4 flex-1 border-b border-dotted border-muted-foreground/50" />
      </span>
      <span className={cn("w-6 italic", destaque && "text-status-critico")}>{rs ? "R$" : ""}</span>
      <span className="flex justify-end text-right">{valor}</span>
    </div>
  );
}

/**
 * Fechamento do espelho no formato da planilha: valor mensal / valor hora, descontos, horas excedentes,
 * mobilização, dias em reparo, totais. Editável na tela interna; só leitura na página do cliente.
 */
export function QuadroFechamento({ totalHoras, diasLancados = 0, horasDosDias = [], valorMensal, franquia, fechamento, editavel, onValorMensal, onFranquia, onFechamento }: {
  totalHoras: number;
  /** dias com horas lançadas (na diária, são as diárias cobradas se os dias não forem digitados) */
  diasLancados?: number;
  /** horas de cada dia do espelho (hora extra da diária) */
  horasDosDias?: readonly (number | null)[];
  valorMensal: number | null;
  franquia: number | null;
  fechamento: FechamentoEspelho;
  editavel?: boolean;
  onValorMensal?: (v: number | null) => void;
  onFranquia?: (v: number | null) => void;
  onFechamento?: (f: FechamentoEspelho) => void;
}) {
  const r = calcularFechamento(totalHoras, valorMensal, franquia, fechamento, diasLancados, horasDosDias);
  const mudar = (k: Chave, v: number | null) => onFechamento?.({ ...fechamento, [k]: v });
  const diaria = fechamento.modo === "diaria";
  /** troca mensal / diária: as horas de referência acompanham (220 h no mês, 10 h no dia) e os dias digitados zeram */
  const trocarModo = (modo: "mensal" | "diaria") => {
    if (modo === (diaria ? "diaria" : "mensal")) return;
    const resto: FechamentoEspelho = { ...fechamento };
    delete resto.dias_trabalhados; delete resto.horas_dia; delete resto.por_hora; delete resto.dias_reparo; delete resto.modo; delete resto.hora_extra;
    onFechamento?.(modo === "diaria" ? { ...resto, modo: "diaria" } : resto);
    onFranquia?.(modo === "diaria" ? HORAS_DIARIA_PADRAO : HORAS_FRANQUIA_PADRAO);
  };
  const avarias = fechamento.avarias ?? [];
  const mudarAvarias = (lista: AvariaEspelho[]) => {
    const f: FechamentoEspelho = { ...fechamento, avarias: lista };
    if (!lista.length) delete f.avarias;
    onFechamento?.(f);
  };

  /** valor digitado (editável) ou mostrado */
  const campoValor = (k: Chave) => editavel
    ? <InputMoeda aria-label={k} className="h-7 w-36 text-sm" value={fechamento[k] ?? null} onChange={(v) => mudar(k, v)} />
    : <span className="num">{fechamento[k] ? formatBRL(fechamento[k]).replace("R$", "").trim() : "-"}</span>;
  const calculado = (v: number | null | undefined) => <span className="num">{v ? formatBRL(v).replace("R$", "").trim() : "-"}</span>;

  return (
    <div className="overflow-hidden rounded-md border text-sm">
      {/* cabeçalho: total de horas, valor mensal e valor hora */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b-2 bg-muted/40 px-3 py-2">
        <span className="text-xs font-bold uppercase tracking-widest">Total:</span>
        <span className="num rounded bg-yellow-300 px-2 py-0.5 font-bold text-black">{formatHorasRelogio(totalHoras).toUpperCase()}</span>
        {/* cobrança por mês (padrão) ou por diária */}
        {editavel ? (
          <div className="ml-auto flex rounded-md border bg-background p-0.5 text-xs" role="group" aria-label="Forma de cobrança">
            {(["mensal", "diaria"] as const).map((m) => (
              <button key={m} type="button" onClick={() => trocarModo(m)} aria-pressed={(m === "diaria") === diaria}
                className={cn("rounded px-3 py-1 font-semibold uppercase", (m === "diaria") === diaria ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {m === "mensal" ? "Mensal" : "Diária"}
              </button>
            ))}
          </div>
        ) : <span className="ml-auto" />}
        <span className="text-xs font-bold uppercase tracking-[0.3em]">{diaria ? "Valor da diária" : "Valor mensal"}</span>
        {editavel
          ? <InputMoeda aria-label={diaria ? "Valor da diária" : "Valor mensal"} className="h-8 w-40" value={valorMensal} onChange={(v) => onValorMensal?.(v)} placeholder="0,00" />
          : <span className="num font-semibold">{formatBRL(valorMensal)}</span>}
        <span className="flex items-center gap-1 text-xs uppercase text-muted-foreground">
          por
          {editavel
            ? <InputNumero aria-label={diaria ? "Horas do dia" : "Horas do mês"} casas={2} className="num h-8 w-20 text-right" value={franquia} onChange={(v) => onFranquia?.(v)} />
            : <span className="num">{franquia ?? "-"}</span>}
          {diaria ? "h/dia" : "h"}
        </span>
        <span className="text-xs uppercase">valor hora</span>
        <span className="num rounded bg-yellow-300 px-2 py-0.5 font-bold text-black">{r ? formatBRL(r.valorHora).replace("R$", "").trim() : "-"}</span>
      </div>

      {!r && editavel && <p className="border-b px-3 py-2 text-xs text-muted-foreground">Informe o {diaria ? "valor da diária" : "valor mensal"} para calcular o fechamento.</p>}

      {diaria ? (<>
        {r && <p className="border-b px-3 py-2 text-xs">Cobrado por diária: {fmtDias(r.diasTrabalhados)} diária(s) × {formatBRL(valorMensal)}
          {!r.diasDigitados && <span className="text-muted-foreground"> · dias com horas lançadas no espelho (dá para digitar as diárias abaixo)</span>}</p>}
        {editavel ? (
          <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-xs">
            <Checkbox checked={!!fechamento.hora_extra} onCheckedChange={(v) => onFechamento?.({ ...fechamento, hora_extra: v === true })} />
            <span>Cobrar hora excedente: em cada dia, o que passar de {franquia ?? HORAS_DIARIA_PADRAO} h × valor hora
              {r && fechamento.hora_extra && <strong className="ml-1">· {formatHorasRelogio(r.horasExcedentes)} × {formatBRL(r.valorHora)}</strong>}</span>
          </label>
        ) : fechamento.hora_extra && r && r.horasExcedentes > 0 && (
          <p className="border-b px-3 py-2 text-xs">Hora excedente (acima de {fmtDias(r.horasDia)} h/dia): {formatHorasRelogio(r.horasExcedentes)} × {formatBRL(r.valorHora)}</p>
        )}
      </>) : editavel ? (
        <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-xs">
          <Checkbox checked={!!fechamento.por_hora} onCheckedChange={(v) => onFechamento?.({ ...fechamento, por_hora: v === true })} />
          <span>Abaixo de {franquia ?? "-"} h no mês, cobrar só as horas trabalhadas (horas × valor hora)
            {r?.porHora && <strong className="ml-1">· {formatHorasRelogio(totalHoras)} × {formatBRL(r.valorHora)}</strong>}</span>
        </label>
      ) : r?.porHora && (
        <p className="border-b px-3 py-2 text-xs">Cobrado pelas horas trabalhadas: {formatHorasRelogio(totalHoras)} × {formatBRL(r.valorHora)}</p>
      )}

      <div>
        {DESCONTOS_FECHAMENTO.map(([k, rotulo]) => <Linha key={k} rotulo={rotulo} valor={campoValor(k)} />)}
        {(!diaria || fechamento.hora_extra) && <Linha destaque rotulo={<>Pagamento horas excedente{r && r.horasExcedentes > 0 ? ` ${formatHorasRelogio(r.horasExcedentes).toUpperCase()}` : ""}</>}
          valor={calculado(r?.valorExcedente)} />}
        <Linha rotulo="Mobilização" valor={campoValor("mobilizacao")} />
        <Linha rotulo="Desmobilização" valor={campoValor("desmobilizacao")} />
        {/* avarias cobradas do cliente: cada uma com o que é e o valor (somam no total) */}
        {avarias.map((a, i) => editavel ? (
          <div key={i} className="grid grid-cols-[1fr_auto_9.5rem] items-center gap-2 border-b px-3 py-1 text-xs">
            <span className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 font-semibold uppercase text-status-critico">Avaria</span>
              <Input aria-label={`Descrição da avaria ${i + 1}`} className="h-7 min-w-0 flex-1 text-xs" maxLength={200} placeholder="O que é (ex.: para-brisa trincado)"
                value={a.descricao} onChange={(e) => mudarAvarias(avarias.map((x, j) => (j === i ? { ...x, descricao: e.target.value } : x)))} />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remover avaria ${i + 1}`} onClick={() => mudarAvarias(avarias.filter((_, j) => j !== i))}><Trash2 /></Button>
            </span>
            <span className="w-6 italic">R$</span>
            <span className="flex justify-end">
              <InputMoeda aria-label={`Valor da avaria ${i + 1}`} className="h-7 w-36 text-sm" value={a.valor || null}
                onChange={(v) => mudarAvarias(avarias.map((x, j) => (j === i ? { ...x, valor: v ?? 0 } : x)))} />
            </span>
          </div>
        ) : (
          <Linha key={i} rotulo={<>Avaria · <span className="normal-case">{a.descricao}</span></>} valor={calculado(a.valor)} />
        ))}
        {editavel && avarias.length < MAX_AVARIAS && (
          <div className="border-b px-3 py-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => mudarAvarias([...avarias, { descricao: "", valor: 0 }])}><Plus /> Adicionar avaria</Button>
          </div>
        )}
        {avarias.length > 1 && <Linha rotulo="Valor total das avarias" valor={calculado(r?.totalAvarias)} />}
        {!diaria && <Linha rs={false} rotulo="Dias em reparo mecânico" valor={
          <span className="flex items-center gap-2">
            {editavel
              ? <InputNumero aria-label="Dias em reparo mecânico" casas={1} className="num h-7 w-20 text-right" value={fechamento.dias_reparo ?? null} onChange={(v) => mudar("dias_reparo", v)} />
              : <span className="num">{fechamento.dias_reparo ? fmtDias(fechamento.dias_reparo) : ""}</span>}
            <span className="font-bold italic">DIAS</span>
          </span>} />}
        <Linha rs={false} rotulo={diaria ? "Diárias (dias trabalhados)" : "Dias trabalhados"} valor={diaria
          ? <span className="flex items-center gap-2">
            {editavel
              ? <InputNumero aria-label="Diárias" casas={1} className="num h-7 w-20 text-right" placeholder={fmtDias(diasLancados)}
                  value={fechamento.dias_trabalhados ?? null} onChange={(v) => mudar("dias_trabalhados", v)} />
              : <span className="num">{r ? fmtDias(r.diasTrabalhados) : "-"}</span>}
            <span className="font-bold italic">DIAS</span>
          </span>
          : r?.porHora
          ? <span className="flex items-center gap-2"><span className="num">{formatHorasRelogio(totalHoras).replace(" h", "")}</span><span className="font-bold italic">HORAS</span></span>
          : <span className="flex items-center gap-2">
            {editavel
              ? <InputNumero aria-label="Dias trabalhados" casas={1} className="num h-7 w-20 text-right" placeholder={r ? fmtDias(r.diasBase - r.diasReparo) : ""}
                  value={fechamento.dias_trabalhados ?? null} onChange={(v) => mudar("dias_trabalhados", v)} />
              : <span className="num">{r ? fmtDias(r.diasTrabalhados) : "-"}</span>}
            <span className="font-bold italic">DIAS</span>
            {/* dias digitados: cada dia vale as horas do dia × valor hora */}
            {r?.diasDigitados && (editavel
              ? <span className="flex items-center gap-1 normal-case">×
                  <InputNumero aria-label="Horas por dia" casas={1} className="num h-7 w-14 text-right" placeholder="10"
                    value={fechamento.horas_dia ?? null} onChange={(v) => mudar("horas_dia", v)} />h</span>
              : <span className="normal-case">× {fmtDias(r.horasDia)} h</span>)}
          </span>} />
        {!diaria && <Linha forte rotulo="Valor dias em reparo mecânico" valor={calculado(r?.valorDiasReparo)} />}
        <Linha rotulo={diaria ? "Valor total das diárias" : "Valor total dos dias trabalhados"} valor={calculado(r?.valorDiasTrabalhados)} />
        <Linha destaque rotulo="Valor total dos descontos" valor={calculado(r?.totalDescontos)} />
        <Linha forte rotulo="Total líquido" valor={<span className="font-bold">{calculado(r?.totalLiquido)}</span>} />
        <Linha rotulo="Total bruto" valor={calculado(r?.totalBruto)} />
      </div>
    </div>
  );
}

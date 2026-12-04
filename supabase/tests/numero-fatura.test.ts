/**
 * Número automático da fatura com contrato (migration 0101): sequência por empresa, só com contrato,
 * número digitado respeitado. Migrations + seed em PGlite.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { criarBanco } from "../../scripts/db/pglite";

let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

type Contrato = { id: string; empresa_id: string; cliente_id: string };
let contratos: Contrato[];
let dia = 0;
// cada fatura num período próprio (contrato + início é único)
const faturaContrato = async (c: Contrato, numero: string | null = null) => {
  const ini = `2030-01-${String(++dia).padStart(2, "0")}`;
  const [r] = await q<{ numero_nf: string | null }>(
    `insert into public.medicoes (contrato_id, empresa_id, periodo_inicio, periodo_fim, dias, numero_nf)
     values ($1, $2, $3, $3, 1, $4) returning numero_nf`, [c.id, c.empresa_id, ini, numero]);
  return r.numero_nf;
};
const ultimo = async (empresa: string) =>
  Number((await q<{ ultimo: string }>("select ultimo from public.fatura_numeracao where empresa_id = $1", [empresa]))[0].ultimo);

beforeAll(async () => {
  db = await criarBanco({ seed: true });
  contratos = await q<Contrato>("select distinct on (empresa_id) id, empresa_id, cliente_id from public.contratos order by empresa_id, id");
});
afterAll(async () => {
  await db?.close();
});

describe("número automático da fatura com contrato", () => {
  it("sem número: recebe o próximo da empresa, em sequência", async () => {
    const c = contratos[0];
    const antes = await ultimo(c.empresa_id);
    expect(await faturaContrato(c)).toBe(String(antes + 1));
    expect(await faturaContrato(c)).toBe(String(antes + 2));
  });

  it("número digitado é respeitado e não consome a sequência", async () => {
    const c = contratos[0];
    const antes = await ultimo(c.empresa_id);
    expect(await faturaContrato(c, "ABC-7")).toBe("ABC-7");
    expect(await ultimo(c.empresa_id)).toBe(antes);
  });

  it("cada empresa tem a sua sequência", async () => {
    expect(contratos.length).toBeGreaterThan(1);
    const [a, b] = contratos;
    const antesB = await ultimo(b.empresa_id);
    await faturaContrato(a);
    expect(await faturaContrato(b)).toBe(String(antesB + 1));
  });

  it("migration 0103 numera as faturas antigas sem número, em sequência", async () => {
    const c = contratos[0];
    await db.exec("alter table public.medicoes disable trigger trg_medicoes_numero_automatico");
    const a = await faturaContrato(c), b = await faturaContrato(c);
    await db.exec("alter table public.medicoes enable trigger trg_medicoes_numero_automatico");
    expect([a, b]).toEqual([null, null]);
    const antes = await ultimo(c.empresa_id);
    const { readFileSync } = await import("node:fs");
    await db.exec(readFileSync("supabase/migrations/20261204000103_numero_fatura_antigas.sql", "utf8"));
    const nums = (await q<{ numero_nf: string }>(
      "select numero_nf from public.medicoes where contrato_id = $1 and periodo_inicio >= '2030-01-01' order by periodo_inicio desc limit 2", [c.id]))
      .map((r) => r.numero_nf).reverse();
    expect(nums).toEqual([String(antes + 1), String(antes + 2)]);
    expect(await ultimo(c.empresa_id)).toBe(antes + 2);
  });

  it("fatura avulsa (sem contrato) continua sem número automático", async () => {
    const c = contratos[0];
    const antes = await ultimo(c.empresa_id);
    const [r] = await q<{ numero_nf: string | null }>(
      `insert into public.medicoes (contrato_id, empresa_id, cliente_id, periodo_inicio, periodo_fim, dias)
       values (null, $1, $2, '2030-02-01', '2030-02-01', 1) returning numero_nf`, [c.empresa_id, c.cliente_id]);
    expect(r.numero_nf).toBeNull();
    expect(await ultimo(c.empresa_id)).toBe(antes);
  });
});

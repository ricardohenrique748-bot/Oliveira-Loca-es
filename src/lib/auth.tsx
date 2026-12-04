import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { podeEscrever, podeLer, type Modulo, type Perfil } from "@/lib/permissoes";

export interface Empresa {
  id: string;
  apelido: string;
  razao_social: string;
}

export interface Sessao {
  userId: string;
  email: string;
  nome: string;
  perfil: Perfil;
  /** só vê faturas avulsas (sem contrato); o banco também bloqueia via RLS */
  soFaturasAvulsas: boolean;
  /** contas a pagar escondidas deste usuário (menu, tela e RLS) */
  ocultaContasPagar: boolean;
  /** outros setores além do principal (migration 0080); as permissões somam */
  perfisExtras: Perfil[];
  empresas: Empresa[];
  /** empresa selecionada no topo (null = todas) */
  empresaId: string | null;
}

export const COOKIE_EMPRESA = "ol_empresa";

let cachedSessao: Sessao | null = null;
let buscando: Promise<Sessao | null> | null = null;

export function getSessao(forceRefresh = false): Promise<Sessao | null> {
  if (cachedSessao && !forceRefresh) return Promise.resolve(cachedSessao);
  // layout e tela pedem a sessão juntos ao abrir: uma busca só
  if (!buscando) buscando = buscarSessao().finally(() => { buscando = null; });
  return buscando;
}

async function buscarSessao(): Promise<Sessao | null> {
  const supabase = createClient();
  // sessão local (sem ida ao servidor de auth a cada refresh); o banco valida o token via RLS
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    cachedSessao = null;
    return null;
  }
  const [{ data: perfil }, { data: empresas }] = await Promise.all([
    supabase.from("usuarios_perfil").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("empresas").select("id, apelido, razao_social").eq("ativo", true).order("apelido"),
  ]);
  if (!perfil || !perfil.ativo) {
    cachedSessao = null;
    return null;
  }
  const lista = empresas ?? [];
  const escolhida = typeof window !== "undefined" ? localStorage.getItem(COOKIE_EMPRESA) : null;
  cachedSessao = {
    userId: user.id,
    email: user.email ?? "",
    nome: perfil.nome,
    perfil: perfil.perfil,
    soFaturasAvulsas: !!perfil.so_faturas_avulsas,
    ocultaContasPagar: !!perfil.oculta_contas_pagar,
    perfisExtras: (perfil as { perfis_extras?: Perfil[] | null }).perfis_extras ?? [],
    empresas: lista,
    empresaId: lista.some((e) => e.id === escolhida) ? escolhida : null,
  };
  return cachedSessao;
}

/** Troca a empresa selecionada: grava a escolha, atualiza a sessão em memória e avisa as telas para recarregar. */
export function selecionarEmpresa(empresaId: string | null) {
  if (typeof window === "undefined") return;
  if (empresaId) localStorage.setItem(COOKIE_EMPRESA, empresaId);
  else localStorage.removeItem(COOKIE_EMPRESA);
  // antes do evento: quem recarrega ao ouvi-lo já lê a empresa nova via getSessao()
  if (cachedSessao) cachedSessao.empresaId = empresaId;
  window.dispatchEvent(new CustomEvent("oliveira:empresa", { detail: empresaId }));
}

export class ErroPermissao extends Error {}

/** Para checagem de permissão de escrita antes de salvar/excluir. */
export async function exigirEscrita(modulo: Modulo): Promise<Sessao> {
  const s = await getSessao();
  if (!s) throw new ErroPermissao("Sessão expirada. Entre novamente.");
  if (!podeEscrever(s, modulo) || moduloOculto(s, modulo)) throw new ErroPermissao("Seu perfil não permite esta operação.");
  return s;
}

/** Módulo escondido deste usuário por marcação individual (além do perfil). */
export function moduloOculto(s: Pick<Sessao, "ocultaContasPagar"> | null | undefined, modulo: Modulo): boolean {
  return modulo === "pagar" && !!s?.ocultaContasPagar;
}

export async function exigirSessao(modulo?: Modulo): Promise<Sessao> {
  const s = await getSessao();
  if (!s) throw new ErroPermissao("Sessão expirada.");
  if (modulo && (!podeLer(s, modulo) || moduloOculto(s, modulo))) throw new ErroPermissao("Sem permissão.");
  return s;
}

interface AuthContextType {
  sessao: Sessao | null;
  loading: boolean;
  trocarEmpresa: (empresaId: string | null) => void;
  sair: () => Promise<void>;
  recarregar: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  sessao: null,
  loading: true,
  trocarEmpresa: () => {},
  sair: async () => {},
  recarregar: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [loading, setLoading] = useState(true);

  const carregar = useCallback(async (force = false) => {
    try {
      const s = await getSessao(force);
      setSessao(s);
    } catch {
      setSessao(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregar();
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // SIGNED_IN também chega ao abrir e a cada volta para a aba: só recarrega se o usuário mudou.
      // TOKEN_REFRESHED não muda perfil nem empresas. setTimeout: chamar o supabase dentro do callback trava o auth.
      if ((event === "SIGNED_IN" && session?.user.id !== cachedSessao?.userId) || event === "USER_UPDATED") {
        setTimeout(() => carregar(true), 0);
      } else if (event === "SIGNED_OUT") {
        cachedSessao = null;
        setSessao(null);
        setLoading(false);
      }
    });
    // troca de empresa feita em qualquer lugar (cabeçalho, filtros): o estado do contexto acompanha
    const aoTrocarEmpresa = (e: Event) => {
      const empresaId = (e as CustomEvent<string | null>).detail ?? null;
      setSessao((ant) => (ant && ant.empresaId !== empresaId ? { ...ant, empresaId } : ant));
    };
    window.addEventListener("oliveira:empresa", aoTrocarEmpresa);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener("oliveira:empresa", aoTrocarEmpresa);
    };
  }, [carregar]);

  const trocarEmpresa = useCallback((empresaId: string | null) => selecionarEmpresa(empresaId), []);

  const sair = useCallback(async () => {
    cachedSessao = null;
    const supabase = createClient();
    await supabase.auth.signOut();
    setSessao(null);
  }, []);

  return (
    <AuthContext.Provider value={{ sessao, loading, trocarEmpresa, sair, recarregar: () => carregar(true) }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

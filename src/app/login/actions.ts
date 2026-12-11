"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { clienteServidor } from "@/lib/supabase/server";

export type EstadoAuth = { erro?: string; aviso?: string };

export async function entrar(_estado: EstadoAuth, dados: FormData): Promise<EstadoAuth> {
  const email = String(dados.get("email") || "").trim();
  const senha = String(dados.get("senha") || "");
  if (!email || !senha) return { erro: "Informe e-mail e senha." };

  const supabase = await clienteServidor();
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha });

  if (error) {
    return {
      erro:
        error.message === "Invalid login credentials"
          ? "E-mail ou senha incorretos."
          : "Não foi possível entrar: " + error.message,
    };
  }

  revalidatePath("/", "layout");
  redirect("/");
}

export async function cadastrar(_estado: EstadoAuth, dados: FormData): Promise<EstadoAuth> {
  const nome = String(dados.get("nome") || "").trim();
  const email = String(dados.get("email") || "").trim();
  const senha = String(dados.get("senha") || "");
  if (!email || senha.length < 8) {
    return { erro: "Informe o e-mail e uma senha de pelo menos 8 caracteres." };
  }

  const supabase = await clienteServidor();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: senha,
    options: { data: { nome } },
  });

  if (error) return { erro: "Não foi possível criar a conta: " + error.message };

  if (!data.session) {
    return { aviso: "Conta criada. Confirme o e-mail que enviamos e depois faça login." };
  }

  revalidatePath("/", "layout");
  redirect("/");
}

export async function recuperar(_estado: EstadoAuth, dados: FormData): Promise<EstadoAuth> {
  const email = String(dados.get("email") || "").trim();
  if (!email) return { erro: "Informe o e-mail da sua conta." };

  // o link do e-mail volta para este mesmo endereço do app
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || "https";
  const origem = h.get("origin") || `${proto}://${host}`;

  const supabase = await clienteServidor();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origem}/auth/confirmar?next=/trocar-senha`,
  });

  if (error && (error.status === 429 || /rate limit/i.test(error.message))) {
    return { erro: "Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo." };
  }

  // mesma resposta exista ou não a conta, para não revelar quem tem cadastro
  return {
    aviso:
      "Se houver uma conta com esse e-mail, enviamos um link para criar uma senha nova. " +
      "Confira também a caixa de spam.",
  };
}

export async function sair() {
  const supabase = await clienteServidor();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

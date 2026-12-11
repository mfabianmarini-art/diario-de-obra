"use server";

import { redirect } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { clienteServidor } from "@/lib/supabase/server";

const TIPOS: EmailOtpType[] = ["recovery", "email", "signup", "invite", "magiclink", "email_change"];

// Só roda no clique em "Continuar". Os filtros de e-mail (antivírus, Safe Links)
// abrem o link sozinhos para inspecionar a página; se o login acontecesse já na
// abertura, eles gastariam o link de uso único antes da pessoa.
export async function confirmar(dados: FormData) {
  const tokenHash = String(dados.get("token_hash") || "");
  const tipo = String(dados.get("type") || "") as EmailOtpType;
  const code = String(dados.get("code") || "");
  const next = String(dados.get("next") || "/");
  // só caminhos internos, para o link não virar um redirecionamento aberto
  // ("//site" e "/\site" o navegador lê como outro domínio)
  const interno = next.startsWith("/") && next[1] !== "/" && next[1] !== "\\";
  const destino = interno ? next : "/";

  const supabase = await clienteServidor();
  let ok = false;

  if (tokenHash && TIPOS.includes(tipo)) {
    const { error } = await supabase.auth.verifyOtp({ type: tipo, token_hash: tokenHash });
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  }

  redirect(ok ? destino : "/login?modo=recuperar&erro=link");
}

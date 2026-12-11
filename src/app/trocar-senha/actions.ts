"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { clienteServidor } from "@/lib/supabase/server";

export type EstadoTroca = { erro?: string };

export async function trocarSenha(_estado: EstadoTroca, dados: FormData): Promise<EstadoTroca> {
  const senha = String(dados.get("senha") || "");
  const confirma = String(dados.get("confirma") || "");

  if (senha.length < 8) return { erro: "A nova senha precisa de pelo menos 8 caracteres." };
  if (senha !== confirma) return { erro: "As duas senhas não conferem." };

  const supabase = await clienteServidor();
  const { error } = await supabase.auth.updateUser({ password: senha });

  if (error) {
    const igual = error.code === "same_password" || /different from the old/i.test(error.message);
    return {
      erro: igual
        ? "A nova senha precisa ser diferente da senha atual."
        : "Não foi possível trocar a senha: " + error.message,
    };
  }

  // derruba as sessões abertas em outros aparelhos: se alguém tinha entrado na
  // conta, perde o acesso junto com a senha antiga
  await supabase.auth.signOut({ scope: "others" });

  // o banco tira a marca de troca obrigatória quando a senha muda; renova o
  // token para que a sessão já não a carregue
  await supabase.auth.refreshSession();

  revalidatePath("/", "layout");
  redirect("/");
}

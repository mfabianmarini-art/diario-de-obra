import { usuarioAtual } from "@/lib/supabase/server";
import FormTroca from "./FormTroca";

export default async function PaginaTrocarSenha() {
  const usuario = await usuarioAtual();
  return <FormTroca provisoria={usuario?.app_metadata?.trocar_senha === true} />;
}

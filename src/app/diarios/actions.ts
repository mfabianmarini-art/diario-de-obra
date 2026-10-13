"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { clienteServidor, usuarioAtual } from "@/lib/supabase/server";
import { caminhosDoDiario, type Diario } from "@/lib/tipos";
import { limparOrfaos, pastasDoDiario, removerPasta } from "@/lib/supabase/anexos";

export type Payload = Omit<Diario, "autor_id" | "criado_em"> & { novo?: boolean };

export async function salvarDiario(payload: Payload) {
  const usuario = await usuarioAtual();
  if (!usuario) redirect("/login");

  const supabase = await clienteServidor();
  const registro = {
    obra_id: payload.obra_id,
    data: payload.data,
    folha: payload.folha,
    clima: payload.clima,
    efetivo: payload.efetivo,
    servicos: payload.servicos,
    materiais: payload.materiais,
    ocorrencias: payload.ocorrencias,
    fotos_assunto: payload.fotos_assunto,
    fotos: payload.fotos,
    ass_rt: payload.ass_rt,
    ass_enc: payload.ass_enc,
    ass_cont: payload.ass_cont,
    ass_rt_img: payload.ass_rt_img,
    ass_enc_img: payload.ass_enc_img,
    ass_cont_img: payload.ass_cont_img,
  };

  if (!payload.novo) {
    const { data, error } = await supabase
      .from("diarios")
      .update(registro)
      .eq("id", payload.id)
      .select("id")
      .maybeSingle();
    if (error) return { erro: traduz(error.message) };
    if (!data) return { erro: "Não foi possível salvar — você não tem permissão nesta obra." };

    await descartarNaoUsados(supabase, payload);
    revalidatePath("/");
    revalidatePath(`/diarios/${payload.id}`);
    return { id: payload.id };
  }

  const { data, error } = await supabase
    .from("diarios")
    .insert({ id: payload.id, ...registro, autor_id: usuario.id })
    .select("id")
    .single();

  if (error) return { erro: traduz(error.message) };

  await descartarNaoUsados(supabase, payload);
  revalidatePath("/");
  return { id: data.id as string };
}

/**
 * Devolve ao bucket o espaço das fotos que o vistoriador subiu e depois
 * trocou ou removeu. O upload acontece no instante em que ele escolhe a
 * imagem, antes de salvar — sem esta varredura cada troca de foto deixava um
 * arquivo pago e invisível no Storage.
 */
async function descartarNaoUsados(
  supabase: Awaited<ReturnType<typeof clienteServidor>>,
  payload: Payload
) {
  try {
    const manter = [
      ...payload.fotos.flatMap((f) => [f.path, f.thumb]),
      payload.ass_rt_img,
      payload.ass_enc_img,
      payload.ass_cont_img,
    ];
    await limparOrfaos(supabase, payload.obra_id, payload.id, manter);
  } catch {
    // limpeza é manutenção: nunca deve derrubar um salvamento já concluído
  }
}

export async function excluirDiario(dados: FormData) {
  const id = String(dados.get("id") || "");
  const supabase = await clienteServidor();

  // os caminhos vêm antes da exclusão: depois não há mais linha para consultar
  const { data: antes } = await supabase
    .from("diarios")
    .select("obra_id, fotos, ass_rt_img, ass_enc_img, ass_cont_img")
    .eq("id", id)
    .maybeSingle();

  const { error } = await supabase.from("diarios").delete().eq("id", id);
  if (error) throw new Error("Não foi possível excluir: " + error.message);

  // apagar a linha não apagava as fotos: elas ficavam no bucket para sempre
  if (antes?.obra_id) {
    try {
      const pastas = pastasDoDiario(
        antes.obra_id,
        id,
        caminhosDoDiario(antes as unknown as Diario)
      );
      await Promise.all(pastas.map((pasta) => removerPasta(supabase, pasta)));
    } catch {
      // a linha já foi: não vale falhar a exclusão por causa do anexo
    }
  }

  revalidatePath("/");
  redirect("/");
}

function traduz(mensagem: string) {
  if (mensagem.includes("duplicate key") || mensagem.includes("diarios_obra_id_data_key")) {
    return "Já existe um diário lançado para esta obra nesta data. Abra o dia no histórico e edite.";
  }
  if (mensagem.includes("row-level security")) {
    return "Você não tem permissão para lançar nesta obra.";
  }
  return "Não foi possível salvar: " + mensagem;
}

import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/TopBar";
import Folha from "@/components/Folha";
import BotaoImprimir from "@/components/BotaoImprimir";
import { clienteServidor, usuarioAtual } from "@/lib/supabase/server";
import { assinarLote } from "@/lib/supabase/anexos";
import { excluirDiario } from "../actions";
import type { Diario, FotoParaFolha, Obra } from "@/lib/tipos";

export const dynamic = "force-dynamic";

export default async function PaginaFolha({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const usuario = await usuarioAtual();
  const supabase = await clienteServidor();

  const { data } = await supabase
    .from("diarios")
    .select("*, obras(*)")
    .eq("id", id)
    .maybeSingle();

  if (!data) notFound();

  const { obras, ...diario } = data as Diario & { obras: Obra };

  // uma requisição resolve a folha inteira. Antes era uma por foto mais uma
  // por assinatura: onze idas ao Supabase para abrir um dia com oito fotos.
  const fotosDoDia = diario.fotos || [];
  const urls = await assinarLote(supabase, [
    ...fotosDoDia.map((f) => f.path),
    diario.ass_rt_img,
    diario.ass_enc_img,
    diario.ass_cont_img,
  ]);

  // flatMap em vez de map+filter: a foto sem URL assinada simplesmente não
  // entra na folha, sem deixar um quadro vazio no lugar
  const fotos: FotoParaFolha[] = fotosDoDia.flatMap((f) => {
    const url = urls[f.path];
    return url ? [{ url, w: f.w, h: f.h }] : [];
  });

  return (
    <>
      <TopBar email={usuario?.email} voltar="/" />
      <div className="wrap">
        <div className="pgactions noprint">
          <BotaoImprimir />
          <Link className="btn" href={`/diarios/${id}/editar`}>
            Editar
          </Link>
          <Link className="btn" href={`/diarios/novo?obra=${diario.obra_id}`}>
            Novo dia nesta obra
          </Link>
          <form action={excluirDiario}>
            <input type="hidden" name="id" value={id} />
            <button className="btn danger" type="submit">
              Excluir
            </button>
          </form>
        </div>

        <Folha
          diario={diario as Diario}
          obra={obras}
          fotos={fotos}
          assinaturasUrls={{
            rt: urls[diario.ass_rt_img || ""] || null,
            enc: urls[diario.ass_enc_img || ""] || null,
            cont: urls[diario.ass_cont_img || ""] || null,
          }}
        />
      </div>
    </>
  );
}

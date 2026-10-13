/**
 * Acesso ao bucket de anexos.
 *
 * Duas coisas moram aqui porque eram feitas de forma cara espalhada pelo app:
 *
 * 1. Assinar URL em lote. Um diário com oito fotos pedia oito requisições
 *    ao Supabase, cada uma com ida e volta de rede. `createSignedUrls`
 *    resolve a lista inteira em uma requisição só.
 *
 * 2. Apagar de verdade. Excluir um diário ou uma obra só removia a linha do
 *    Postgres; as fotos ficavam no bucket para sempre, consumindo espaço que
 *    ninguém mais conseguia enxergar pelo app.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET = "diario-anexos";

/** validade da URL assinada: cobre uma jornada de campo sem refazer a conta */
export const TTL_ANEXO = 60 * 60 * 8;

/**
 * Nome de arquivo é UUID, então o conteúdo nunca muda: vale cachear por um
 * ano na borda. Sem isso o Supabase manda `max-age=3600` e a folha rebaixa
 * todas as fotos a cada hora.
 */
export const CACHE_IMUTAVEL = "31536000";
/** assinatura usa upsert no mesmo nome, então o cache tem de ser curto */
export const CACHE_ASSINATURA = "60";

export function pastaDaObra(obraId: string) {
  return obraId;
}

export function pastaDoDiario(obraId: string, diarioId: string) {
  return `${obraId}/${diarioId}`;
}

/**
 * Resolve uma lista de caminhos em uma requisição. Devolve mapa
 * caminho → URL assinada, pulando o que falhar em vez de derrubar a página.
 */
export async function assinarLote(
  supabase: SupabaseClient,
  caminhos: (string | null | undefined)[],
  ttl: number = TTL_ANEXO
): Promise<Record<string, string>> {
  const unicos = Array.from(new Set(caminhos.filter((c): c is string => !!c)));
  if (!unicos.length) return {};

  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(unicos, ttl);
  if (error || !data) return {};

  const mapa: Record<string, string> = {};
  for (const item of data) {
    if (item.path && item.signedUrl) mapa[item.path] = item.signedUrl;
  }
  return mapa;
}

/** Remove em blocos: a API aceita muitos caminhos, mas não uma lista infinita. */
export async function removerArquivos(
  supabase: SupabaseClient,
  caminhos: string[]
): Promise<number> {
  const lista = Array.from(new Set(caminhos.filter(Boolean)));
  let apagados = 0;
  for (let i = 0; i < lista.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(lista.slice(i, i + 100));
    if (!error) apagados += Math.min(100, lista.length - i);
  }
  return apagados;
}

/**
 * Lista tudo abaixo de um prefixo. `list` não é recursivo e pagina de 100 em
 * 100, então desce nível por nível — pasta da obra, pasta do diário, arquivos.
 */
export async function listarArquivos(
  supabase: SupabaseClient,
  prefixo: string
): Promise<string[]> {
  const arquivos: string[] = [];
  const porVisitar = [prefixo];

  while (porVisitar.length) {
    const atual = porVisitar.pop()!;
    let offset = 0;

    for (;;) {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .list(atual, { limit: 100, offset });
      if (error || !data?.length) break;

      for (const item of data) {
        const caminho = `${atual}/${item.name}`;
        // no Storage do Supabase, entrada sem id é pasta
        if (item.id) arquivos.push(caminho);
        else porVisitar.push(caminho);
      }

      if (data.length < 100) break;
      offset += data.length;
    }
  }

  return arquivos;
}

/** Apaga a pasta inteira. Usado ao excluir um diário ou uma obra. */
export async function removerPasta(
  supabase: SupabaseClient,
  prefixo: string
): Promise<number> {
  const arquivos = await listarArquivos(supabase, prefixo);
  if (!arquivos.length) return 0;
  return removerArquivos(supabase, arquivos);
}

/**
 * Toda pasta que pertence a este diário.
 *
 * Normalmente é só uma, `<obra>/<diario>`. Mas o caminho é fixado no momento
 * do upload: se o vistoriador sobe as fotos e só depois troca a obra do dia no
 * seletor, os arquivos ficam sob a obra anterior. O segundo segmento do
 * caminho tem de ser o id deste diário — é o que impede a varredura de
 * alcançar a pasta de outro dia.
 */
export function pastasDoDiario(
  obraId: string,
  diarioId: string,
  caminhos: (string | null | undefined)[]
): string[] {
  const pastas = new Set<string>([pastaDoDiario(obraId, diarioId)]);
  for (const caminho of caminhos) {
    if (!caminho) continue;
    const partes = caminho.split("/");
    if (partes.length >= 3 && partes[1] === diarioId) {
      pastas.add(`${partes[0]}/${partes[1]}`);
    }
  }
  return [...pastas];
}

/**
 * Apaga o que sobrou nas pastas do diário e não está mais referenciado.
 *
 * O upload acontece no instante em que o vistoriador escolhe a foto, antes de
 * salvar. Se ele troca a foto, remove uma ou abandona o diário sem salvar, o
 * arquivo fica órfão. Esta limpeza roda junto do salvamento, quando já se sabe
 * qual é a lista final.
 */
export async function limparOrfaos(
  supabase: SupabaseClient,
  obraId: string,
  diarioId: string,
  manter: (string | null | undefined)[]
): Promise<number> {
  const guardar = new Set(manter.filter((c): c is string => !!c));
  const pastas = pastasDoDiario(obraId, diarioId, [...guardar]);

  const listas = await Promise.all(pastas.map((pasta) => listarArquivos(supabase, pasta)));
  const sobrando = listas.flat().filter((c) => !guardar.has(c));

  if (!sobrando.length) return 0;
  return removerArquivos(supabase, sobrando);
}

export type Papel = "gestor" | "campo";

export type Obra = {
  id: string;
  nome: string;
  endereco: string | null;
  contratante: string | null;
  executante: string | null;
  rt: string | null;
  crea: string | null;
  art: string | null;
  inicio: string | null;
  prazo: string | null;
};

export type Clima = { manha: string; tarde: string; horasParadas: string; obs: string };
export type ItemEfetivo = { funcao: string; qtd: number };
export type ItemServico = { local: string; desc: string; qtd: string };
export type ItemMaterial = { item: string; nf: string; qtd: string };
/**
 * `thumb` é a miniatura usada na grade do formulário; `w`/`h` são as medidas
 * da foto cheia, para o navegador reservar o espaço antes de baixar a imagem.
 * Os três são opcionais porque diários lançados antes da compressão não têm.
 */
export type ItemFoto = {
  path: string;
  thumb?: string | null;
  w?: number | null;
  h?: number | null;
};

/** A miniatura quando existir; senão a foto cheia, para o diário antigo. */
export function caminhoMiniatura(f: ItemFoto): string {
  return f.thumb || f.path;
}

export type Diario = {
  id: string;
  obra_id: string;
  data: string;
  folha: string;
  clima: Clima;
  efetivo: ItemEfetivo[];
  servicos: ItemServico[];
  materiais: ItemMaterial[];
  ocorrencias: string;
  fotos_assunto: string;
  fotos: ItemFoto[];
  ass_rt: string;
  ass_enc: string;
  ass_cont: string;
  ass_rt_img: string | null;
  ass_enc_img: string | null;
  ass_cont_img: string | null;
  autor_id: string;
  criado_em: string;
};

export type FotoParaFolha = { url: string; w?: number | null; h?: number | null };

/** Todo caminho que um diário ocupa no bucket: fotos, miniaturas, assinaturas. */
export function caminhosDoDiario(
  diario: Pick<Diario, "fotos" | "ass_rt_img" | "ass_enc_img" | "ass_cont_img">
): string[] {
  const fotos = diario.fotos || [];
  return [
    ...fotos.map((f) => f.path),
    ...fotos.map(caminhoMiniatura),
    diario.ass_rt_img,
    diario.ass_enc_img,
    diario.ass_cont_img,
  ].filter((c): c is string => !!c);
}

export const MAX_FOTOS_POR_PAGINA = 8;

export function emGrupos<T>(lista: T[], tamanho: number): T[][] {
  const grupos: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) grupos.push(lista.slice(i, i + tamanho));
  return grupos;
}

export const FUNCOES = [
  "Encarregado", "Pedreiro", "Servente", "Carpinteiro", "Armador",
  "Eletricista", "Encanador", "Pintor", "Azulejista", "Gesseiro",
];

export const CLIMA_OPCOES = ["Bom", "Nublado", "Chuva", "Impraticável"];

const DIAS = [
  "Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira",
  "Quinta-feira", "Sexta-feira", "Sábado",
];

export function hoje(): string {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

export function amanha(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

export function dataBr(iso: string | null | undefined): string {
  if (!iso) return "";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function diaDaSemana(iso: string | null | undefined): string {
  if (!iso) return "";
  const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
  return DIAS[new Date(a, m - 1, d).getDay()];
}

export function totalEfetivo(efetivo: ItemEfetivo[] | null | undefined): number {
  return (efetivo || []).reduce((t, e) => t + (Number(e.qtd) || 0), 0);
}

export function praticabilidade(c: Clima | null | undefined): string {
  if (!c) return "Praticável";
  const impM = c.manha === "Impraticável";
  const impT = c.tarde === "Impraticável";
  if (impM && impT) return "Dia impraticável";
  if (impM || impT) return "Parcialmente impraticável";
  if (Number(c.horasParadas) > 0) return "Parcialmente praticável";
  return "Praticável";
}

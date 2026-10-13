/**
 * Preparo das fotos no próprio aparelho, antes de subir.
 *
 * Um celular de hoje entrega JPEG de 4 a 12 MB por foto. A folha imprime a
 * foto em um quadro de ~45 mm, e a tela mostra em miniatura — nada disso
 * precisa dos 12 MP originais. Aqui a foto é reduzida e recodificada em WebP
 * antes de sair do aparelho, o que derruba o tamanho de 10 a 30 vezes sem
 * perder o detalhe que interessa à perícia (fissura, infiltração, recalque).
 *
 * Cada foto gera dois arquivos:
 *   - a cheia, que vai para a folha impressa e para o PDF;
 *   - a miniatura, que é o que a grade do formulário carrega.
 */

/** lado maior da foto guardada — 1920 px dá ~300 dpi no quadro impresso */
export const LADO_MAX = 1920;
/** lado maior da miniatura — a grade nunca passa de 200 px na tela */
export const LADO_MINIATURA = 400;

const QUALIDADE = 0.82;
const QUALIDADE_MINIATURA = 0.7;

export type Codificada = { blob: Blob; ext: string; tipo: string };

export type FotoPreparada = {
  cheia: Codificada;
  miniatura: Codificada;
  largura: number;
  altura: number;
};

type Fonte = HTMLImageElement | HTMLCanvasElement;

// ---------------------------------------------------------------- formato

let formatoCache: Promise<{ tipo: string; ext: string }> | null = null;

/**
 * WebP ganha de JPEG em ~30% no mesmo nível de detalhe, mas o Safari antigo
 * não codifica WebP no canvas — ele devolve PNG sem avisar. Por isso o teste
 * confere o tipo do blob em vez de confiar no navegador.
 */
function melhorFormato(): Promise<{ tipo: string; ext: string }> {
  if (!formatoCache) {
    formatoCache = (async () => {
      try {
        const teste = document.createElement("canvas");
        teste.width = 1;
        teste.height = 1;
        const blob = await new Promise<Blob | null>((resolve) =>
          teste.toBlob(resolve, "image/webp", 0.8)
        );
        if (blob?.type === "image/webp") return { tipo: "image/webp", ext: "webp" };
      } catch {
        // cai no JPEG
      }
      return { tipo: "image/jpeg", ext: "jpg" };
    })();
  }
  return formatoCache;
}

export function formatoDaAssinatura() {
  return melhorFormato();
}

// ---------------------------------------------------------------- desenho

function contexto(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d indisponível");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

function ladoW(f: Fonte) {
  return f instanceof HTMLCanvasElement ? f.width : f.naturalWidth;
}

function ladoH(f: Fonte) {
  return f instanceof HTMLCanvasElement ? f.height : f.naturalHeight;
}

/**
 * Teto de área por canvas. O Safari do iPhone recusa canvas acima de uns
 * 16,7 milhões de pixels e devolve uma imagem em branco sem lançar erro —
 * e é justamente no iPhone que o vistoriador tira a foto. Com margem, 12 MP.
 */
const ORCAMENTO_PIXELS = 12_000_000;

/** Devolve a memória do canvas intermediário; o iOS agradece. */
function descartar(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}

/**
 * Monta a escada de reduções, do maior para o alvo.
 *
 * Reduzir de 4000 px para 400 px em um único drawImage amostra pouco e serra
 * as bordas. A escada desce de dobro em dobro, e cada degrau respeita o teto
 * de área — por isso uma foto de 48 MP nunca chega inteira a um canvas.
 */
function escada(w0: number, h0: number, wAlvo: number, hAlvo: number) {
  const degraus: Array<[number, number]> = [];
  for (let fator = 2; ; fator *= 2) {
    const w = wAlvo * fator;
    const h = hAlvo * fator;
    if (w >= w0 || h >= h0) break;
    if (w * h > ORCAMENTO_PIXELS) break;
    degraus.unshift([w, h]);
  }
  degraus.push([wAlvo, hAlvo]);
  return degraus;
}

function reduzir(origem: Fonte, ladoMax: number, opaco: boolean): HTMLCanvasElement {
  const w0 = ladoW(origem);
  const h0 = ladoH(origem);
  if (!w0 || !h0) throw new Error("imagem sem dimensão");

  const fator = Math.min(1, ladoMax / Math.max(w0, h0));
  const wAlvo = Math.max(1, Math.round(w0 * fator));
  const hAlvo = Math.max(1, Math.round(h0 * fator));

  const degraus = escada(w0, h0, wAlvo, hAlvo);
  let atual: Fonte = origem;

  degraus.forEach(([w, h], indice) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = contexto(canvas);
    // JPEG não tem canal alfa: sem o fundo branco o transparente viraria preto
    if (opaco && indice === degraus.length - 1) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(atual, 0, 0, canvas.width, canvas.height);
    if (atual !== origem && atual instanceof HTMLCanvasElement) descartar(atual);
    atual = canvas;
  });

  return atual as HTMLCanvasElement;
}

export function codificar(
  canvas: HTMLCanvasElement,
  tipo: string,
  qualidade: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("falha ao codificar a imagem"))),
      tipo,
      qualidade
    );
  });
}

// ---------------------------------------------------------------- carga

/**
 * Carrega por <img> em vez de createImageBitmap porque o <img> aplica a
 * orientação do EXIF sozinho — é o que impede a foto de retrato subir
 * deitada, problema clássico de foto tirada no celular.
 */
function carregar(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("não foi possível ler a imagem"));
    img.src = url;
  });
}

function extensaoDe(tipo: string): string | null {
  if (tipo === "image/jpeg") return "jpg";
  if (tipo === "image/webp") return "webp";
  return null;
}

// ---------------------------------------------------------------- público

export async function prepararFoto(arquivo: File): Promise<FotoPreparada> {
  const { tipo, ext } = await melhorFormato();
  const opaco = tipo === "image/jpeg";
  const url = URL.createObjectURL(arquivo);

  try {
    const img = await carregar(url);

    const canvasCheia = reduzir(img, LADO_MAX, opaco);
    // a miniatura sai da cheia, não do original: muito mais rápido no celular
    const canvasMini = reduzir(canvasCheia, LADO_MINIATURA, opaco);

    // as medidas são lidas antes de devolver a memória dos canvas
    const largura = canvasCheia.width;
    const altura = canvasCheia.height;

    const [blobCheia, blobMini] = await Promise.all([
      codificar(canvasCheia, tipo, QUALIDADE),
      codificar(canvasMini, tipo, QUALIDADE_MINIATURA),
    ]);

    // o bitmap já virou blob: segurar os canvas faria o iOS matar a aba na
    // terceira ou quarta foto da sequência
    descartar(canvasCheia);
    descartar(canvasMini);

    // se o arquivo original já era pequeno e dentro do limite, recodificar
    // só perderia qualidade de graça
    const extOriginal = extensaoDe(arquivo.type);
    const original =
      extOriginal &&
      arquivo.size <= blobCheia.size &&
      Math.max(img.naturalWidth, img.naturalHeight) <= LADO_MAX;

    return {
      cheia: original
        ? { blob: arquivo, ext: extOriginal, tipo: arquivo.type }
        : { blob: blobCheia, ext, tipo },
      miniatura: { blob: blobMini, ext, tipo },
      largura,
      altura,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** quanto a preparação economizou, para mostrar ao vistoriador */
export function economia(originalBytes: number, finalBytes: number): string {
  if (!originalBytes || finalBytes >= originalBytes) return "";
  const vezes = originalBytes / finalBytes;
  return vezes >= 2 ? `${Math.round(vezes)}× menor` : "";
}

export function emMb(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

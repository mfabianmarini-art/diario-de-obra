"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { salvarDiario, type Payload } from "@/app/diarios/actions";
import { clienteNavegador } from "@/lib/supabase/client";
import {
  BUCKET,
  CACHE_ASSINATURA,
  CACHE_IMUTAVEL,
  pastaDoDiario,
  removerArquivos,
} from "@/lib/supabase/anexos";
import { emMb, formatoDaAssinatura, prepararFoto } from "@/lib/imagem";
import AssinaturaPad, { type AssinaturaPadHandle } from "@/components/AssinaturaPad";
import {
  CLIMA_OPCOES,
  FUNCOES,
  caminhoMiniatura,
  diaDaSemana,
  totalEfetivo,
  type Clima,
  type Diario,
  type ItemEfetivo,
  type ItemMaterial,
  type ItemServico,
} from "@/lib/tipos";

type EstadoFoto = "preparando" | "enviando" | "pronta" | "erro";

type FotoUI = {
  tempId: string;
  /** caminho da foto cheia no bucket; vazio enquanto sobe */
  path: string;
  /** caminho da miniatura */
  thumb: string;
  w: number | null;
  h: number | null;
  /** o que a grade exibe: URL local recém-criada ou URL assinada do bucket */
  url: string;
  /** url é um objectURL e precisa ser revogada */
  local: boolean;
  estado: EstadoFoto;
  antes: number;
  depois: number;
};

/**
 * Processa poucas fotos por vez. Preparar oito imagens de 12 MP ao mesmo
 * tempo estoura a memória do navegador no celular e o aparelho mata a aba.
 */
async function emFila<T>(itens: T[], largura: number, tarefa: (item: T) => Promise<void>) {
  let proximo = 0;
  const trabalhadores = Array.from({ length: Math.min(largura, itens.length) }, async () => {
    while (proximo < itens.length) {
      await tarefa(itens[proximo++]);
    }
  });
  await Promise.all(trabalhadores);
}

type Props = {
  obras: { id: string; nome: string }[];
  inicial: Payload;
  novo?: boolean;
  fotosUrls: Record<string, string>;
  assinaturasUrls: { rt?: string | null; enc?: string | null; cont?: string | null };
};

export default function DiarioForm({ obras, inicial, novo, fotosUrls, assinaturasUrls }: Props) {
  const router = useRouter();
  const [d, setD] = useState<Payload>(inicial);
  const [fotos, setFotos] = useState<FotoUI[]>(
    inicial.fotos.map((f) => ({
      tempId: f.path,
      path: f.path,
      thumb: f.thumb || "",
      w: f.w ?? null,
      h: f.h ?? null,
      url: fotosUrls[caminhoMiniatura(f)] || "",
      local: false,
      estado: "pronta",
      antes: 0,
      depois: 0,
    }))
  );
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  // toda URL local criada nesta sessão, para devolver a memória ao sair
  const urlsLocais = useRef<string[]>([]);
  useEffect(
    () => () => {
      urlsLocais.current.forEach((u) => URL.revokeObjectURL(u));
      urlsLocais.current = [];
    },
    []
  );

  const ocupadas = fotos.filter((f) => f.estado === "preparando" || f.estado === "enviando");
  const falhadas = fotos.filter((f) => f.estado === "erro");
  const bytesAntes = fotos.reduce((t, f) => t + f.antes, 0);
  const bytesDepois = fotos.reduce((t, f) => t + f.depois, 0);

  const padRT = useRef<AssinaturaPadHandle>(null);
  const padEnc = useRef<AssinaturaPadHandle>(null);
  const padCont = useRef<AssinaturaPadHandle>(null);

  const set = <K extends keyof Payload>(campo: K, valor: Payload[K]) =>
    setD((v) => ({ ...v, [campo]: valor }));

  const setClima = (campo: keyof Clima, valor: string) =>
    setD((v) => ({ ...v, clima: { ...v.clima, [campo]: valor } }));

  const atualizarFoto = (tempId: string, mudanca: Partial<FotoUI>) =>
    setFotos((atual) => atual.map((f) => (f.tempId === tempId ? { ...f, ...mudanca } : f)));

  /**
   * A foto é reduzida e recodificada aqui, no aparelho, antes de subir. O que
   * sai do celular tem de 10 a 30 vezes menos bytes que o arquivo da câmera,
   * o que encurta o envio no 4G do canteiro e é o que mantém o bucket pequeno.
   * Sobem dois arquivos por foto: a cheia, que vai para a folha, e a
   * miniatura, que é o que esta grade carrega.
   */
  async function adicionarFotos(lista: FileList | null) {
    if (!lista || !lista.length) return;
    const arquivos = Array.from(lista).filter((f) => f.type.startsWith("image/"));
    if (!arquivos.length) return;

    const entradas = arquivos.map((file) => ({ file, tempId: crypto.randomUUID() }));

    setFotos((atual) => [
      ...atual,
      ...entradas.map(({ file, tempId }) => {
        const url = URL.createObjectURL(file);
        urlsLocais.current.push(url);
        return {
          tempId,
          path: "",
          thumb: "",
          w: null,
          h: null,
          url,
          local: true,
          estado: "preparando" as EstadoFoto,
          antes: file.size,
          depois: 0,
        };
      }),
    ]);

    const supabase = clienteNavegador();

    await emFila(entradas, 2, async ({ file, tempId }) => {
      try {
        const pronta = await prepararFoto(file);
        atualizarFoto(tempId, {
          estado: "enviando",
          depois: pronta.cheia.blob.size + pronta.miniatura.blob.size,
        });

        const base = `${pastaDoDiario(d.obra_id, d.id)}/foto-${crypto.randomUUID()}`;
        const caminhoCheia = `${base}.${pronta.cheia.ext}`;
        const caminhoMini = `${base}-mini.${pronta.miniatura.ext}`;

        const [cheia, mini] = await Promise.all([
          supabase.storage.from(BUCKET).upload(caminhoCheia, pronta.cheia.blob, {
            contentType: pronta.cheia.tipo,
            cacheControl: CACHE_IMUTAVEL,
          }),
          supabase.storage.from(BUCKET).upload(caminhoMini, pronta.miniatura.blob, {
            contentType: pronta.miniatura.tipo,
            cacheControl: CACHE_IMUTAVEL,
          }),
        ]);

        if (cheia.error) throw cheia.error;

        atualizarFoto(tempId, {
          path: caminhoCheia,
          // sem miniatura a grade cai na foto cheia; não é motivo para falhar
          thumb: mini.error ? "" : caminhoMini,
          w: pronta.largura,
          h: pronta.altura,
          estado: "pronta",
        });
      } catch {
        atualizarFoto(tempId, { estado: "erro" });
      }
    });
  }

  async function removerFoto(tempId: string) {
    const alvo = fotos.find((f) => f.tempId === tempId);
    if (!alvo) return;
    setFotos((atual) => atual.filter((f) => f.tempId !== tempId));
    if (alvo.local) URL.revokeObjectURL(alvo.url);

    const caminhos = [alvo.path, alvo.thumb].filter(Boolean);
    if (caminhos.length) await removerArquivos(clienteNavegador(), caminhos);
  }

  async function assinaturaPara(
    pad: React.RefObject<AssinaturaPadHandle | null>,
    atual: string | null,
    nomeArquivo: string
  ): Promise<string | null> {
    const handle = pad.current;
    if (!handle) return atual;
    if (handle.foiLimpo()) return null;
    if (!handle.foiAlterado()) return atual;

    // WebP guarda o mesmo traço em um quarto dos bytes do PNG
    const { tipo, ext } = await formatoDaAssinatura();
    const blob = await handle.paraBlob(tipo);
    if (!blob) return atual;

    const path = `${pastaDoDiario(d.obra_id, d.id)}/${nomeArquivo}.${ext}`;
    const { error } = await clienteNavegador()
      .storage.from(BUCKET)
      .upload(path, blob, { contentType: tipo, cacheControl: CACHE_ASSINATURA, upsert: true });
    return error ? atual : path;
  }

  const salvar = () =>
    iniciar(async () => {
      setErro(null);

      const [ass_rt_img, ass_enc_img, ass_cont_img] = await Promise.all([
        assinaturaPara(padRT, d.ass_rt_img, "assinatura-rt"),
        assinaturaPara(padEnc, d.ass_enc_img, "assinatura-enc"),
        assinaturaPara(padCont, d.ass_cont_img, "assinatura-cont"),
      ]);

      const r = await salvarDiario({
        ...d,
        novo,
        fotos: fotos
          .filter((f) => f.estado === "pronta" && f.path)
          .map((f) => ({ path: f.path, thumb: f.thumb || null, w: f.w, h: f.h })),
        ass_rt_img,
        ass_enc_img,
        ass_cont_img,
      });
      if (r?.erro) setErro(r.erro);
      else if (r?.id) router.push(`/diarios/${r.id}`);
    });

  return (
    <>
      {/* 1 — identificação */}
      <Bloco n="1" titulo="Identificação">
        <div className="fields">
          <div className="f f-6">
            <label htmlFor="obra">Obra</label>
            <select
              id="obra"
              value={d.obra_id}
              onChange={(e) => set("obra_id", e.target.value)}
            >
              {obras.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="f f-3">
            <label htmlFor="data">Data</label>
            <input
              id="data"
              type="date"
              value={d.data}
              onChange={(e) => set("data", e.target.value)}
            />
          </div>
          <div className="f f-3">
            <label htmlFor="folha">Folha nº</label>
            <input
              id="folha"
              type="text"
              inputMode="numeric"
              value={d.folha}
              onChange={(e) => set("folha", e.target.value)}
            />
          </div>
          <div className="f">
            <span className="lbl">Dia da semana</span>
            <span className="msg">{diaDaSemana(d.data)}</span>
          </div>
        </div>
      </Bloco>

      {/* 2 — clima */}
      <Bloco n="2" titulo="Condições climáticas" hint="registro do dia">
        <div className="fields">
          <div className="f f-6">
            <span className="lbl">Manhã</span>
            <Segmento valor={d.clima.manha} aoEscolher={(v) => setClima("manha", v)} />
          </div>
          <div className="f f-6">
            <span className="lbl">Tarde</span>
            <Segmento valor={d.clima.tarde} aoEscolher={(v) => setClima("tarde", v)} />
          </div>
          <div className="f f-4">
            <label htmlFor="hp">Horas paradas por chuva</label>
            <input
              id="hp"
              type="number"
              min="0"
              step="0.5"
              inputMode="decimal"
              value={d.clima.horasParadas}
              onChange={(e) => setClima("horasParadas", e.target.value)}
            />
          </div>
          <div className="f f-8">
            <label htmlFor="cobs">Observação sobre a praticabilidade</label>
            <input
              id="cobs"
              type="text"
              value={d.clima.obs}
              onChange={(e) => setClima("obs", e.target.value)}
            />
          </div>
        </div>
      </Bloco>

      {/* 3 — efetivo */}
      <Bloco n="3" titulo="Efetivo em obra">
        <div className="rep">
          {d.efetivo.map((e, i) => (
            <div className="rep-i eq" key={i}>
              <div>
                <input
                  type="text"
                  placeholder="Função"
                  value={e.funcao}
                  onChange={(ev) =>
                    set("efetivo", troca(d.efetivo, i, { ...e, funcao: ev.target.value }))
                  }
                />
                <button
                  className="rmv"
                  type="button"
                  onClick={() => set("efetivo", remove(d.efetivo, i))}
                >
                  remover
                </button>
              </div>
              <div className="step">
                <button
                  type="button"
                  aria-label="menos um"
                  onClick={() =>
                    set("efetivo", troca(d.efetivo, i, { ...e, qtd: Math.max(0, e.qtd - 1) }))
                  }
                >
                  −
                </button>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={e.qtd}
                  onChange={(ev) =>
                    set("efetivo", troca(d.efetivo, i, { ...e, qtd: Number(ev.target.value) || 0 }))
                  }
                />
                <button
                  type="button"
                  aria-label="mais um"
                  onClick={() => set("efetivo", troca(d.efetivo, i, { ...e, qtd: e.qtd + 1 }))}
                >
                  +
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="addbar">
          {FUNCOES.map((f) => (
            <button
              key={f}
              className="btn sm"
              type="button"
              onClick={() => set("efetivo", [...d.efetivo, { funcao: f, qtd: 1 }])}
            >
              + {f}
            </button>
          ))}
          <button
            className="btn sm"
            type="button"
            onClick={() => set("efetivo", [...d.efetivo, { funcao: "", qtd: 1 }])}
          >
            + Outra função
          </button>
        </div>
        <div className="total">
          <span>Total de pessoas no dia</span>
          <b>{totalEfetivo(d.efetivo)}</b>
        </div>
      </Bloco>

      {/* 4 — serviços */}
      <Bloco n="4" titulo="Serviços executados no dia">
        <div className="rep">
          {d.servicos.map((s, i) => (
            <div className="rep-i" key={i}>
              <input
                type="text"
                placeholder="Serviço executado"
                value={s.desc}
                onChange={(e) =>
                  set("servicos", troca(d.servicos, i, { ...s, desc: e.target.value }))
                }
              />
              <div className="rep-sub">
                <input
                  type="text"
                  placeholder="Local / pavimento"
                  value={s.local}
                  onChange={(e) =>
                    set("servicos", troca(d.servicos, i, { ...s, local: e.target.value }))
                  }
                />
                <input
                  type="text"
                  placeholder="Quantidade ou %"
                  value={s.qtd}
                  onChange={(e) =>
                    set("servicos", troca(d.servicos, i, { ...s, qtd: e.target.value }))
                  }
                />
              </div>
              <button
                className="rmv"
                type="button"
                onClick={() => set("servicos", remove(d.servicos, i))}
              >
                remover
              </button>
            </div>
          ))}
        </div>
        <div className="addbar">
          <button
            className="btn sm"
            type="button"
            onClick={() =>
              set("servicos", [...d.servicos, { local: "", desc: "", qtd: "" } as ItemServico])
            }
          >
            + Serviço
          </button>
        </div>
      </Bloco>

      {/* 5 — materiais */}
      <Bloco n="5" titulo="Materiais e equipamentos recebidos">
        <div className="rep">
          {d.materiais.map((m, i) => (
            <div className="rep-i" key={i}>
              <input
                type="text"
                placeholder="Material / equipamento"
                value={m.item}
                onChange={(e) =>
                  set("materiais", troca(d.materiais, i, { ...m, item: e.target.value }))
                }
              />
              <div className="rep-sub">
                <input
                  type="text"
                  placeholder="Nota fiscal nº"
                  value={m.nf}
                  onChange={(e) =>
                    set("materiais", troca(d.materiais, i, { ...m, nf: e.target.value }))
                  }
                />
                <input
                  type="text"
                  placeholder="Quantidade"
                  value={m.qtd}
                  onChange={(e) =>
                    set("materiais", troca(d.materiais, i, { ...m, qtd: e.target.value }))
                  }
                />
              </div>
              <button
                className="rmv"
                type="button"
                onClick={() => set("materiais", remove(d.materiais, i))}
              >
                remover
              </button>
            </div>
          ))}
          {!d.materiais.length ? (
            <p className="msg" style={{ margin: 0 }}>
              Nenhum recebimento hoje.
            </p>
          ) : null}
        </div>
        <div className="addbar">
          <button
            className="btn sm"
            type="button"
            onClick={() =>
              set("materiais", [...d.materiais, { item: "", nf: "", qtd: "" } as ItemMaterial])
            }
          >
            + Recebimento
          </button>
        </div>
      </Bloco>

      {/* 6 — ocorrências */}
      <Bloco n="6" titulo="Ocorrências, orientações e pendências">
        <label className="lbl" htmlFor="oc">
          Determinações do RT, acidentes, danos, paralisações, visitas e pendências
        </label>
        <textarea
          id="oc"
          value={d.ocorrencias}
          onChange={(e) => set("ocorrencias", e.target.value)}
        />
      </Bloco>

      {/* 7 — fotos */}
      <Bloco n="7" titulo="Registro fotográfico" hint="anexo">
        {fotos.length ? (
          <div className="fotos-grid">
            {fotos.map((f) => (
              <div className="foto-item" key={f.tempId} data-estado={f.estado}>
                {/* a grade carrega a miniatura, não a foto cheia */}
                <img src={f.url} alt="" loading="lazy" decoding="async" />
                {f.estado === "preparando" ? (
                  <span className="foto-carregando">reduzindo…</span>
                ) : null}
                {f.estado === "enviando" ? (
                  <span className="foto-carregando">enviando…</span>
                ) : null}
                {f.estado === "erro" ? (
                  <span className="foto-carregando err">falhou</span>
                ) : null}
                <button
                  type="button"
                  className="foto-rmv"
                  aria-label="remover foto"
                  onClick={() => removerFoto(f.tempId)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {bytesDepois > 0 && bytesAntes > bytesDepois ? (
          <p className="msg" style={{ marginTop: 0, marginBottom: 11 }}>
            {emMb(bytesAntes)} de câmera reduzidos a {emMb(bytesDepois)} no envio
          </p>
        ) : null}
        <div className="foto-pickers">
          <label className="btn sm">
            Tirar foto
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                adicionarFotos(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <label className="btn sm">
            Enviar fotos
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                adicionarFotos(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <div className="fields" style={{ marginTop: 12 }}>
          <div className="f">
            <label htmlFor="fa">Assunto das fotos</label>
            <input
              id="fa"
              type="text"
              value={d.fotos_assunto}
              onChange={(e) => set("fotos_assunto", e.target.value)}
            />
          </div>
        </div>
      </Bloco>

      {/* 8 — assinaturas */}
      <Bloco n="8" titulo="Assinaturas" hint="desenhe com o dedo ou o mouse">
        <div className="fields">
          <div className="f f-4">
            <label>Responsável técnico</label>
            <AssinaturaPad ref={padRT} imagemInicial={assinaturasUrls.rt} />
            <div className="sig-bar">
              <input
                type="text"
                placeholder="nome impresso"
                value={d.ass_rt}
                onChange={(e) => set("ass_rt", e.target.value)}
              />
              <button type="button" className="rmv" onClick={() => padRT.current?.limpar()}>
                limpar
              </button>
            </div>
          </div>
          <div className="f f-4">
            <label>Encarregado / preposto</label>
            <AssinaturaPad ref={padEnc} imagemInicial={assinaturasUrls.enc} />
            <div className="sig-bar">
              <input
                type="text"
                placeholder="nome impresso"
                value={d.ass_enc}
                onChange={(e) => set("ass_enc", e.target.value)}
              />
              <button type="button" className="rmv" onClick={() => padEnc.current?.limpar()}>
                limpar
              </button>
            </div>
          </div>
          <div className="f f-4">
            <label>Contratante ou fiscal</label>
            <AssinaturaPad ref={padCont} imagemInicial={assinaturasUrls.cont} />
            <div className="sig-bar">
              <input
                type="text"
                placeholder="nome impresso"
                value={d.ass_cont}
                onChange={(e) => set("ass_cont", e.target.value)}
              />
              <button type="button" className="rmv" onClick={() => padCont.current?.limpar()}>
                limpar
              </button>
            </div>
          </div>
        </div>
      </Bloco>

      <div className="savebar noprint">
        <div className="savebar-in">
          {/* travado enquanto há foto subindo: salvar agora perderia a foto */}
          <button
            className="btn primary"
            type="button"
            onClick={salvar}
            disabled={pendente || ocupadas.length > 0}
          >
            {pendente
              ? "Salvando…"
              : ocupadas.length
                ? `Aguarde ${ocupadas.length} foto${ocupadas.length > 1 ? "s" : ""}…`
                : novo
                  ? "Salvar diário"
                  : "Salvar alterações"}
          </button>
          <span className="grow" />
          {erro ? (
            <span className="msg err">{erro}</span>
          ) : falhadas.length ? (
            <span className="msg err">
              {falhadas.length} foto{falhadas.length > 1 ? "s" : ""} não subiu — remova e tente de novo
            </span>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Bloco({
  n,
  titulo,
  hint,
  children,
}: {
  n: string;
  titulo: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="blk">
      <div className="blk-h">
        <span className="blk-n">{n}</span>
        <h3>{titulo}</h3>
        {hint ? <span className="hint">{hint}</span> : null}
      </div>
      <div className="blk-b">{children}</div>
    </div>
  );
}

function Segmento({ valor, aoEscolher }: { valor: string; aoEscolher: (v: string) => void }) {
  return (
    <div className="seg">
      {CLIMA_OPCOES.map((c) => (
        <button
          key={c}
          type="button"
          data-v={c}
          aria-pressed={valor === c}
          onClick={() => aoEscolher(c)}
        >
          {c}
        </button>
      ))}
    </div>
  );
}

function troca<T>(lista: T[], i: number, item: T): T[] {
  const nova = lista.slice();
  nova[i] = item;
  return nova;
}

function remove<T>(lista: T[], i: number): T[] {
  return lista.filter((_, j) => j !== i);
}

export type { Diario, ItemEfetivo };

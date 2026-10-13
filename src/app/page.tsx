import Link from "next/link";
import TopBar from "@/components/TopBar";
import { clienteServidor, usuarioAtual } from "@/lib/supabase/server";
import { totalEfetivo, type Clima, type ItemEfetivo, type ItemServico } from "@/lib/tipos";

export const dynamic = "force-dynamic";

type Linha = {
  id: string;
  data: string;
  folha: string;
  clima: Clima;
  pessoas: number;
  servicos: number;
  fotos: number;
  obraNome: string;
};

/**
 * As colunas calculadas trazem os dois números já prontos. A versão antiga
 * baixava `efetivo` e `servicos` inteiros de até 200 dias só para somar e
 * contar — centenas de kB de JSON por abertura da tela mais visitada do app.
 */
const COLUNAS = "id, data, folha, clima, efetivo_total, servicos_qtd, fotos_num, obras(nome)";
const COLUNAS_LEGADO = "id, data, folha, clima, efetivo, servicos, obras(nome)";

type BrutaNova = {
  id: string;
  data: string;
  folha: string;
  clima: Clima;
  efetivo_total: number | null;
  servicos_qtd: number | null;
  fotos_num: number | null;
  obras: { nome: string } | null;
};

type BrutaLegado = {
  id: string;
  data: string;
  folha: string;
  clima: Clima;
  efetivo: ItemEfetivo[] | null;
  servicos: ItemServico[] | null;
  obras: { nome: string } | null;
};

export default async function Historico({
  searchParams,
}: {
  searchParams: Promise<{ obra?: string }>;
}) {
  const { obra } = await searchParams;
  const usuario = await usuarioAtual();
  const supabase = await clienteServidor();

  const { data: obras } = await supabase.from("obras").select("id, nome").order("nome");

  const consultar = (colunas: string) => {
    const q = supabase
      .from("diarios")
      .select(colunas)
      .order("data", { ascending: false })
      .limit(200);
    return obra ? q.eq("obra_id", obra) : q;
  };

  // se o schema ainda não foi atualizado no Supabase, a tela continua de pé
  // calculando em memória como antes
  const r = await consultar(COLUNAS);
  const resposta = r.error ? await consultar(COLUNAS_LEGADO) : r;

  const linhas: Linha[] = r.error
    ? ((resposta.data || []) as unknown as BrutaLegado[]).map((d) => ({
        id: d.id,
        data: d.data,
        folha: d.folha,
        clima: d.clima,
        pessoas: totalEfetivo(d.efetivo),
        servicos: (d.servicos || []).filter((s) => s.desc).length,
        fotos: 0,
        obraNome: d.obras?.nome || "Obra",
      }))
    : ((resposta.data || []) as unknown as BrutaNova[]).map((d) => ({
        id: d.id,
        data: d.data,
        folha: d.folha,
        clima: d.clima,
        pessoas: d.efetivo_total || 0,
        servicos: d.servicos_qtd || 0,
        fotos: d.fotos_num || 0,
        obraNome: d.obras?.nome || "Obra",
      }));

  return (
    <>
      <TopBar email={usuario?.email} />
      <div className="wrap">
        <div className="listhead">
          <h2>Histórico</h2>
          <span className="grow" />
          <Link className="btn sm" href="/obras">
            Obras
          </Link>
          <Link className="btn primary" href={obra ? `/diarios/novo?obra=${obra}` : "/diarios/novo"}>
            + Novo diário
          </Link>
        </div>

        {obras && obras.length > 1 ? (
          <div className="chips">
            <Link className="chip" data-ativo={obra ? "0" : "1"} href="/">
              Todas
            </Link>
            {obras.map((o) => (
              <Link
                key={o.id}
                className="chip"
                data-ativo={obra === o.id ? "1" : "0"}
                href={`/?obra=${o.id}`}
              >
                {o.nome}
              </Link>
            ))}
          </div>
        ) : null}

        {!obras?.length ? (
          <div className="empty">
            <b>Cadastre a primeira obra</b>
            <p>Os dados do cabeçalho ficam salvos na obra e saem impressos em toda folha.</p>
            <Link className="btn primary" href="/obras">
              Ir para obras
            </Link>
          </div>
        ) : !linhas.length ? (
          <div className="empty">
            <b>Nenhum diário ainda</b>
            <p>Comece o registro do dia. Leva menos de cinco minutos no celular.</p>
            <Link className="btn primary" href="/diarios/novo">
              + Novo diário
            </Link>
          </div>
        ) : (
          <div className="rows">
            {linhas.map((d) => {
              const [ano, mes, dia] = d.data.slice(0, 10).split("-");
              const horas = Number(d.clima?.horasParadas) || 0;
              const impraticavel =
                d.clima?.manha === "Impraticável" || d.clima?.tarde === "Impraticável";
              return (
                <Link className="row" key={d.id} href={`/diarios/${d.id}`}>
                  <span className="rdate">
                    <b>{dia}</b>
                    <span>
                      {mes}/{ano}
                    </span>
                  </span>
                  <span className="rmain">
                    <b>{d.obraNome}</b>
                    <span className="rmeta">
                      <span>Folha {d.folha || "—"}</span>
                      <span>{d.pessoas} na obra</span>
                      <span>{d.servicos} serviços</span>
                      {d.fotos ? <span>{d.fotos} fotos</span> : null}
                      {horas || impraticavel ? (
                        <span className="w">
                          {impraticavel ? "Impraticável" : ""}
                          {horas ? `${impraticavel ? " · " : ""}${horas}h paradas` : ""}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="chevron">›</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
